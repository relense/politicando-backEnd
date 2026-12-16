import { and, desc, eq, inArray, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { articles, editorialPosts, linkArchives } from "../db/schema.js";
import type { PoliteClient } from "../ingestion/politeClient.js";
import type { Archives, Lookup } from "./archives.js";
import { healthOf, nextCheckAt } from "./health.js";
import { linksOfPost, normalizeUrl } from "./links.js";

/*
 * The archive job, one small step of each kind per run (docs/archive.md):
 * 1. collect the links the site shows that aren't recorded yet, newest first (this is also the
 *    backfill: a few thousand a run, until every old news item has its record);
 * 2. find or make a Wayback Machine copy;
 * 3. find an Arquivo.pt copy;
 * 4. check that links still work.
 * Each queue goes newest first, and an archive that answers 429 or 5xx isn't asked again this run.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** When to look again for a copy that wasn't there, by attempts so far; past the list, we stop. */
const LOOK_AGAIN_MS = [HOUR_MS, DAY_MS, 3 * DAY_MS, 7 * DAY_MS, 30 * DAY_MS, 90 * DAY_MS];
const lookAgain = (attempts: number, now: Date) =>
  attempts < LOOK_AGAIN_MS.length ? new Date(now.getTime() + LOOK_AGAIN_MS[attempts]!) : null;
/** A Save Page Now job usually takes a minute or two. */
const POLL_MS = 3 * MINUTE_MS;
/** A job not done by then is given up, and asked for again later. */
const JOB_GIVE_UP_MS = 45 * MINUTE_MS;

export interface ArchiveLimits {
  collect: number;
  wayback: number;
  arquivo: number;
  checks: number;
  /** Stop starting new work after this long. */
  budgetMs: number;
}
export const DEFAULT_LIMITS: ArchiveLimits = { collect: 5_000, wayback: 60, arquivo: 60, checks: 300, budgetMs: 20 * MINUTE_MS };

/** Records the links, once each; returns each one's id. */
const record = async (db: Db, links: { url: string; seenAt: Date }[]) => {
  const ids = new Map<string, number>();
  for (let i = 0; i < links.length; i += 500) {
    const batch = links.slice(i, i + 500);
    await db
      .insert(linkArchives)
      // Due at once: from when it was first seen (the database's clock can differ from ours by a little).
      .values(batch.map((l) => ({ url: l.url, firstSeenAt: l.seenAt, waybackNextAt: l.seenAt, arquivoPtNextAt: l.seenAt, nextCheckAt: l.seenAt })))
      .onConflictDoNothing();
    const rows = await db
      .select({ id: linkArchives.id, url: linkArchives.url })
      .from(linkArchives)
      .where(inArray(linkArchives.url, [...new Set(batch.map((l) => l.url))]));
    for (const r of rows) ids.set(r.url, r.id);
  }
  return ids;
};

/** 1. The links not recorded yet: news items newest first (up to `limit`), and all our published articles'. */
export const collectLinks = async (db: Db, limit: number) => {
  let collected = 0;
  let before: number | null = null;
  while (collected < limit) {
    const page: { id: number; url: string; createdAt: Date }[] = await db
      .select({ id: articles.id, url: articles.url, createdAt: articles.createdAt })
      .from(articles)
      .where(and(isNull(articles.linkId), isNull(articles.hiddenAt), before === null ? undefined : lt(articles.id, before)))
      .orderBy(desc(articles.id))
      .limit(1_000);
    if (page.length === 0) break;
    before = page.at(-1)!.id;
    // A link we don't archive (not a web address, or our own) is passed over, and stays unlinked.
    const links = page.flatMap((a) => {
      const url = normalizeUrl(a.url);
      return url ? [{ article: a.id, url, seenAt: a.createdAt }] : [];
    });
    const ids = await record(db, links);
    for (const l of links) await db.update(articles).set({ linkId: ids.get(l.url)! }).where(eq(articles.id, l.article));
    collected += links.length;
  }

  // Our own articles: few, read whole every run (they can be edited).
  const posts = await db
    .select({ body: editorialPosts.body, sources: editorialPosts.sources, publishedAt: editorialPosts.publishedAt })
    .from(editorialPosts)
    .where(and(eq(editorialPosts.status, "published"), isNotNull(editorialPosts.publishedAt)));
  const postLinks = posts.flatMap((p) =>
    linksOfPost(p).flatMap((raw) => {
      const url = normalizeUrl(raw);
      return url ? [{ url, seenAt: p.publishedAt! }] : [];
    }),
  );
  await record(db, postLinks);
  return { newsLinks: collected, postLinks: postLinks.length };
};

type Row = typeof linkArchives.$inferSelect;
type Step = { done: number; found: number; busy: string | null };

/** Runs `each` on the rows one at a time, until the archive is busy or the time is up. */
const throughQueue = async (rows: Row[], deadline: number, each: (row: Row) => Promise<"found" | "other" | { busy: string }>) => {
  const step: Step = { done: 0, found: 0, busy: null };
  for (const row of rows) {
    if (Date.now() > deadline) break;
    const outcome = await each(row);
    if (typeof outcome === "object") {
      step.busy = outcome.busy;
      break;
    }
    step.done++;
    if (outcome === "found") step.found++;
  }
  return step;
};

/** 2. The Wayback Machine: a copy near when we first showed the link, or a new one when we can make it. */
const wayback = async (db: Db, archives: Archives, limit: number, deadline: number, now: () => Date) => {
  const rows = await db
    .select()
    .from(linkArchives)
    .where(and(isNull(linkArchives.waybackUrl), lte(linkArchives.waybackNextAt, now())))
    .orderBy(desc(linkArchives.firstSeenAt))
    .limit(limit);
  return throughQueue(rows, deadline, async (row) => {
    const save = (capture: { url: string; at: Date }) =>
      db.update(linkArchives).set({ waybackUrl: capture.url, waybackAt: capture.at, waybackJobId: null, waybackJobAt: null, waybackNextAt: null }).where(eq(linkArchives.id, row.id));
    const later = (error: string, attempts = row.waybackAttempts + 1) =>
      db.update(linkArchives).set({ waybackJobId: null, waybackJobAt: null, waybackAttempts: attempts, waybackNextAt: lookAgain(attempts - 1, now()), lastError: `wayback: ${error}` }).where(eq(linkArchives.id, row.id));

    // A capture we asked for: done yet?
    if (row.waybackJobId) {
      const job = await archives.waybackJob(row.waybackJobId, row.url);
      if (job.kind === "busy") return { busy: job.reason };
      if (job.kind === "found") return save(job.capture).then(() => "found" as const);
      if (job.kind === "pending") {
        if (now().getTime() - (row.waybackJobAt ?? now()).getTime() > JOB_GIVE_UP_MS) await later("capture never finished");
        else await db.update(linkArchives).set({ waybackNextAt: new Date(now().getTime() + POLL_MS) }).where(eq(linkArchives.id, row.id));
        return "other";
      }
      await later(job.kind === "error" ? job.reason : "no capture");
      return "other";
    }

    const found: Lookup = await archives.waybackLookup(row.url, row.firstSeenAt);
    if (found.kind === "busy") return { busy: found.reason };
    if (found.kind === "found") return save(found.capture).then(() => "found" as const);
    if (!archives.canSave) {
      await later(found.kind === "error" ? found.reason : "no copy yet");
      return "other";
    }
    const job = await archives.waybackSave(row.url);
    if (job.kind === "busy") return { busy: job.reason };
    if (job.kind === "job") {
      await db.update(linkArchives).set({ waybackJobId: job.id, waybackJobAt: now(), waybackNextAt: new Date(now().getTime() + POLL_MS) }).where(eq(linkArchives.id, row.id));
      return "other";
    }
    // The site refuses archivers, or the URL is bad: noted, tried again much later.
    await later(job.reason);
    return "other";
  });
};

/** 3. Arquivo.pt: looked up only, again later while there's none (it crawls on its own, with some lag). */
const arquivo = async (db: Db, archives: Archives, limit: number, deadline: number, now: () => Date) => {
  const rows = await db
    .select()
    .from(linkArchives)
    .where(and(isNull(linkArchives.arquivoPtUrl), lte(linkArchives.arquivoPtNextAt, now())))
    .orderBy(desc(linkArchives.firstSeenAt))
    .limit(limit);
  return throughQueue(rows, deadline, async (row) => {
    const found = await archives.arquivoLookup(row.url, row.firstSeenAt);
    if (found.kind === "busy") return { busy: found.reason };
    if (found.kind === "found") {
      await db.update(linkArchives).set({ arquivoPtUrl: found.capture.url, arquivoPtAt: found.capture.at, arquivoPtNextAt: null }).where(eq(linkArchives.id, row.id));
      return "found";
    }
    const attempts = row.arquivoPtAttempts + 1;
    await db
      .update(linkArchives)
      .set({ arquivoPtAttempts: attempts, arquivoPtNextAt: lookAgain(attempts - 1, now()), ...(found.kind === "error" && { lastError: `arquivo.pt: ${found.reason}` }) })
      .where(eq(linkArchives.id, row.id));
    return "other";
  });
};

/** 4. Whether links still work: a few at a time (each site one request at a time, via the polite client). */
const checkLinks = async (db: Db, client: Pick<PoliteClient, "check">, limit: number, deadline: number, now: () => Date) => {
  const rows = await db.select().from(linkArchives).where(lte(linkArchives.nextCheckAt, now())).orderBy(linkArchives.nextCheckAt).limit(limit);
  const counts = { checked: 0, ok: 0, broken: 0, redirected: 0, unknown: 0 };
  let next = 0;
  const worker = async () => {
    while (next < rows.length && Date.now() <= deadline) {
      const row = rows[next++]!;
      const health = healthOf(row.url, await client.check(row.url));
      const at = now();
      // Can't tell (a timeout, bot blocking): what we knew stands.
      const status = health.status === "unknown" && row.lastCheckedAt ? row.status : health.status;
      await db
        .update(linkArchives)
        .set({
          status,
          finalUrl: health.status === "unknown" ? row.finalUrl : health.finalUrl,
          lastCheckedAt: at,
          nextCheckAt: nextCheckAt(row.firstSeenAt, at),
          ...(health.error && { lastError: `check: ${health.error}` }),
        })
        .where(eq(linkArchives.id, row.id));
      counts.checked++;
      counts[health.status]++;
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return counts;
};

/** One run of every step. */
export const runArchive = async (
  db: Db,
  { archives, client, limits = DEFAULT_LIMITS, now = () => new Date() }: { archives: Archives; client: Pick<PoliteClient, "check">; limits?: ArchiveLimits; now?: () => Date },
) => {
  const deadline = Date.now() + limits.budgetMs;
  const collected = await collectLinks(db, limits.collect);
  const waybackStep = await wayback(db, archives, limits.wayback, deadline, now);
  const arquivoStep = await arquivo(db, archives, limits.arquivo, deadline, now);
  const checks = await checkLinks(db, client, limits.checks, deadline, now);
  return { collected, wayback: waybackStep, arquivo: arquivoStep, checks };
};

/** How far along: for the job's log (and the backfill's progress). */
export const archiveProgress = async (db: Db) => {
  const [row] = (
    await db.execute<{ links: number; wayback: number; arquivo: number; checked: number; broken: number; unlinked: number }>(sql`
      select count(*)::int as links,
        (count(*) filter (where wayback_url is not null))::int as wayback,
        (count(*) filter (where arquivo_pt_url is not null))::int as arquivo,
        (count(*) filter (where last_checked_at is not null))::int as checked,
        (count(*) filter (where status = 'broken'))::int as broken,
        (select count(*)::int from articles where link_id is null and hidden_at is null) as unlinked
      from link_archives`)
  ).rows;
  return row!;
};
