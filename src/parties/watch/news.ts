import { and, eq, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { feedbackMessages, leadershipArticleChecks, leadershipClaims, partyLeadershipChecks, parties } from "../../db/schema.js";
import { extractArticle } from "../../ingestion/extractArticle.js";
import type { PoliteClient } from "../../ingestion/politeClient.js";
import { PARTY_DEFINITIONS } from "../../matching/parties.js";
import { PARTY_LEADERS_LIST } from "../leaders.js";
import { describeLeader, holdersOf, leaderBySlug, nameKey, sameName } from "./names.js";
import type { Claim, LeadershipReader, PartyBrief } from "./reader.js";

/*
 * Leadership news (docs/leadership-watch.md). New articles tagged with a party we list a leader
 * for, whose headline or summary reads like a leadership change, go to a model once each. What
 * it reports is compared with src/parties/leaders.ts:
 * - someone else elected (or interim), the leader leaving, an annulled election: a message in
 *   the admin feedback inbox, once per claim, with the articles;
 * - the listed leader re-elected: the list counts as confirmed that day;
 * - a congress with a date: a reminder in the inbox two days after it, unless the news has
 *   already confirmed the result by then;
 * - candidacies and speculation: kept, nothing raised.
 * Nothing here changes the list itself: a person does, after checking.
 */

/** Words of a change: someone elected, leaving, a congress. Both these and POST_WORDS must match. */
const CHANGE_WORDS =
  "(eleit|reeleit|elege|sucede|sucessor|sucess[aã]o|demit|demiss|renunci|interin|congresso|conven[cç][aã]o|diretas|candidat|anula|invalid|impugn|nov[oa] (l[ií]der|porta-voz|president|secret[aá]ri|coordenador))";
const POST_WORDS = "(l[ií]der|lideran[cç]a|porta-voz|porta-vozes|president|secret[aá]ri[oa]-geral|coordenador|dire[cç][aã]o nacional|congresso|conven[cç][aã]o|diretas)";

/** Articles read per run: each costs a page fetch and a model call. */
const PER_RUN = 20;
/** A congress's result is asked for this many days after it. */
const REMIND_AFTER_DAYS = 2;

type Source = (typeof leadershipClaims.$inferSelect)["sources"][number];

export interface Decision {
  party: string;
  status: Claim["status"];
  person: string;
  action: "raise" | "verify" | "remind" | "keep";
  why: string;
  url: string;
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, n: number) => day(new Date(Date.parse(date) + n * 86_400_000));

const STATUS_WORDS: Record<Claim["status"], string> = {
  elected: "eleito(a)",
  interim: "líder interino(a)",
  resigned: "de saída",
  annulled: "eleição anulada",
  candidacy: "candidato(a)",
  congress: "congresso",
  rumor: "rumor",
};

/** What a claim means for our list, before anything is written. */
export const decide = (claim: Claim, publishedAt: Date): Omit<Decision, "url"> => {
  const base = { party: claim.party, status: claim.status, person: claim.person };
  const leader = leaderBySlug(claim.party);
  if (!leader) return { ...base, action: "keep", why: "no leader listed for this party" };
  const isHolder = holdersOf(leader).some((name) => sameName(name, claim.person));
  switch (claim.status) {
    case "elected":
    case "interim": {
      if (isHolder) return { ...base, action: claim.status === "elected" ? "verify" : "keep", why: "matches our list" };
      // An article recalling an older election (before the listed leader's) isn't news.
      const when = claim.date || day(publishedAt);
      if (leader.since && when <= leader.since) return { ...base, action: "keep", why: `before ${leader.since}, when the listed leader took over` };
      return { ...base, action: "raise", why: `our list says ${holdersOf(leader).join(" and ")}` };
    }
    case "resigned":
      return isHolder ? { ...base, action: "raise", why: "the listed leader is leaving" } : { ...base, action: "keep", why: "not the listed leader" };
    case "annulled":
      return leader.disputed ? { ...base, action: "keep", why: "already marked as disputed" } : { ...base, action: "raise", why: "leadership election annulled" };
    case "congress":
      return claim.date ? { ...base, action: "remind", why: `congress on ${claim.date}` } : { ...base, action: "keep", why: "congress without a date" };
    default:
      return { ...base, action: "keep", why: claim.status };
  }
};

const partyBriefs = (): Map<string, PartyBrief> =>
  new Map(
    PARTY_LEADERS_LIST.flatMap((leader) => {
      const def = PARTY_DEFINITIONS.find((p) => p.slug === leader.party);
      return def ? [[leader.party, { slug: leader.party, acronym: def.acronym, name: def.name, current: describeLeader(leader) }] as const] : [];
    }),
  );

/** The inbox message: in Portuguese, like the rest of the admin. */
const messageFor = (claim: { party: string; status: Claim["status"]; person: string | null; title: string | null; eventDate: string | null }, sources: Source[], reminder = false) => {
  const leader = leaderBySlug(claim.party);
  const acronym = PARTY_DEFINITIONS.find((p) => p.slug === claim.party)?.acronym ?? claim.party;
  const ours = leader ? describeLeader(leader) : "ninguém";
  const head = reminder
    ? `${acronym}: o congresso foi a ${claim.eventDate}. Confirma quem ficou a liderar.`
    : claim.status === "annulled"
      ? `${acronym}: as notícias dizem que a eleição da liderança foi anulada.`
      : claim.status === "resigned"
        ? `${acronym}: as notícias dizem que ${claim.person} vai deixar a liderança.`
        : `${acronym}: as notícias dizem que ${claim.person} é ${claim.title || "líder"} (${STATUS_WORDS[claim.status]}${claim.eventDate ? `, ${claim.eventDate}` : ""}).`;
  return {
    message: `[Vigilância de lideranças] ${head} A nossa lista: ${ours}.`,
    sources: sources
      .slice(0, 8)
      .map((s) => `${s.source} (${s.publishedAt.slice(0, 10)}): ${s.title} ${s.url}`)
      .join("\n"),
  };
};

const NOTE =
  "Automático (src/parties/watch). Se for verdade, atualiza src/parties/leaders.ts e fecha. Se não for, fecha: esta notícia não volta a ser enviada.";

const raise = async (db: Db, claim: typeof leadershipClaims.$inferSelect, reminder = false) => {
  const { message, sources } = messageFor(claim, claim.sources, reminder);
  const [row] = await db
    .insert(feedbackMessages)
    .values({ kind: "error", message, page: `/partidos/${claim.party}`, url: claim.sources[0]?.url ?? null, source: sources, note: NOTE })
    .returning({ id: feedbackMessages.id });
  await db.update(leadershipClaims).set({ raisedAt: new Date(), feedbackId: row!.id }).where(eq(leadershipClaims.id, claim.id));
};

/** Records that something other than our list confirmed it (never moves the date back). */
export const markVerified = async (db: Db, party: string, at: Date, how: "site" | "news", source: string) => {
  await db
    .insert(partyLeadershipChecks)
    .values({ party, verifiedAt: at, verifiedHow: how, verifiedSource: source })
    .onConflictDoUpdate({
      target: partyLeadershipChecks.party,
      set: { verifiedAt: at, verifiedHow: how, verifiedSource: source },
      setWhere: sql`${partyLeadershipChecks.verifiedAt} is null or ${partyLeadershipChecks.verifiedAt} < ${at.toISOString()}::timestamptz`,
    });
};

/** Adds an article's claim to its row (the same person or congress joins the existing one). */
const store = async (db: Db, claim: Claim, source: Source, remindOn: string | null) => {
  const existing = await db.select().from(leadershipClaims).where(and(eq(leadershipClaims.party, claim.party), eq(leadershipClaims.status, claim.status)));
  const key =
    claim.status === "congress"
      ? `congress:${claim.date}`
      : claim.status === "annulled"
        ? `annulled:${(claim.date || source.publishedAt).slice(0, 7)}`
        : `${claim.status}:${existing.find((c) => c.person && sameName(c.person, claim.person))?.key.split(":")[1] ?? nameKey(claim.person)}`;
  const found = existing.find((c) => c.key === key);
  if (found) {
    const sources = found.sources.some((s) => s.articleId === source.articleId) ? found.sources : [...found.sources, source];
    const [row] = await db
      .update(leadershipClaims)
      .set({ sources, lastSeenAt: new Date(), eventDate: found.eventDate ?? (claim.date || null) })
      .where(eq(leadershipClaims.id, found.id))
      .returning();
    return row!;
  }
  const [row] = await db
    .insert(leadershipClaims)
    .values({
      party: claim.party,
      key,
      status: claim.status,
      person: claim.person || null,
      title: claim.title || null,
      eventDate: claim.date || null,
      sources: [source],
      remindOn,
    })
    .returning();
  return row!;
};

export interface ScanOptions {
  reader: LeadershipReader;
  client: PoliteClient;
  /** Articles published from then on (default: the last 3 days). */
  since?: Date;
  limit?: number;
  /** Reads and decides, but writes nothing (not even that an article was read). */
  dryRun?: boolean;
}

/** Reads new leadership news and raises what differs from our list. */
export const scanLeadershipNews = async (db: Db, { reader, client, since = new Date(Date.now() - 3 * 86_400_000), limit = PER_RUN, dryRun = false }: ScanOptions) => {
  const briefs = partyBriefs();
  const slugs = [...briefs.keys()];
  const candidates = await db.execute<{ id: number; title: string; excerpt: string; url: string; source: string; published_at: string; slugs: string[] }>(sql`
    select a.id, a.title, a.excerpt, a.url, a.source, a.published_at::text, array_agg(distinct p.slug) as slugs
    from articles a
    join article_parties ap on ap.article_id = a.id
    join parties p on p.id = ap.party_id
    left join leadership_article_checks c on c.article_id = a.id
    where c.article_id is null and a.hidden_at is null and a.kind = 'news'
      and a.published_at >= ${since.toISOString()}::timestamptz
      and p.slug in (${sql.join(slugs.map((s) => sql`${s}`), sql`, `)})
      and (a.title || ' ' || a.excerpt) ~* ${CHANGE_WORDS}
      and (a.title || ' ' || a.excerpt) ~* ${POST_WORDS}
    group by a.id
    order by a.published_at desc
    limit ${limit}`);

  const decisions: Decision[] = [];
  let read = 0;
  let unreadable = 0;
  for (const article of candidates.rows) {
    const page = await client.get(article.url);
    if (page.status === "unavailable") {
      unreadable++;
      continue; // Tried again on a later run.
    }
    const body = page.status === "ok" ? extractArticle(page.body).text : "";
    const publishedAt = new Date(article.published_at);
    const claims = await reader.claims(
      { source: article.source, publishedAt, title: article.title, text: body || article.excerpt },
      article.slugs.flatMap((s) => briefs.get(s) ?? []),
    );
    if (claims === null) {
      unreadable++;
      continue;
    }
    read++;
    if (!dryRun) await db.insert(leadershipArticleChecks).values({ articleId: article.id, claims }).onConflictDoNothing();
    const source: Source = { articleId: article.id, url: article.url, title: article.title, source: article.source, publishedAt: publishedAt.toISOString() };
    for (const claim of claims) {
      const decision = { ...decide(claim, publishedAt), url: article.url };
      decisions.push(decision);
      if (dryRun) continue;
      const row = await store(db, claim, source, decision.action === "remind" ? addDays(claim.date, REMIND_AFTER_DAYS) : null);
      if (decision.action === "raise" && !row.raisedAt) await raise(db, row);
      if (decision.action === "verify") await markVerified(db, claim.party, publishedAt, "news", article.url);
    }
  }
  const reminders = dryRun ? [] : await sendReminders(db);
  return { candidates: candidates.rows.length, read, unreadable, decisions, reminders };
};

/**
 * Congresses whose day has passed: asks for the result to be checked, unless news since then has
 * already confirmed our list, or raised the change.
 */
export const sendReminders = async (db: Db, today = day(new Date())) => {
  const due = await db
    .select()
    .from(leadershipClaims)
    .where(and(eq(leadershipClaims.status, "congress"), isNull(leadershipClaims.raisedAt), lte(leadershipClaims.remindOn, today)));
  const sent: string[] = [];
  for (const congress of due) {
    const held = congress.eventDate ?? today;
    const [check] = await db.select().from(partyLeadershipChecks).where(eq(partyLeadershipChecks.party, congress.party));
    const confirmed = check?.verifiedAt && day(check.verifiedAt) >= held;
    const [changeRaised] = await db
      .select({ id: leadershipClaims.id })
      .from(leadershipClaims)
      .where(
        and(
          eq(leadershipClaims.party, congress.party),
          sql`${leadershipClaims.status} in ('elected', 'interim')`,
          sql`${leadershipClaims.raisedAt} is not null`,
          sql`${leadershipClaims.lastSeenAt} >= ${held}::date`,
        ),
      )
      .limit(1);
    if (confirmed || changeRaised) {
      // Nothing to ask: marked as handled so it isn't looked at again.
      await db.update(leadershipClaims).set({ raisedAt: new Date() }).where(eq(leadershipClaims.id, congress.id));
      continue;
    }
    await raise(db, congress, true);
    sent.push(`${congress.party} ${held}`);
  }
  return sent;
};

/** The parties table's slugs, to check the curated list against (tests and the job's sanity check). */
export const listedPartiesMissing = async (db: Db) => {
  const known = new Set((await db.select({ slug: parties.slug }).from(parties)).map((p) => p.slug));
  return PARTY_LEADERS_LIST.map((l) => l.party).filter((slug) => !known.has(slug));
};
