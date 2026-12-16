import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { type Archives, type Lookup, createArchives, dateOf, timestampOf } from "../src/archive/archives.js";
import { healthOf, nextCheckAt } from "../src/archive/health.js";
import { linksInMarkdown, normalizeUrl } from "../src/archive/links.js";
import { DEFAULT_LIMITS, archiveProgress, runArchive } from "../src/archive/run.js";
import { articles, editorialPosts, linkArchives, stories } from "../src/db/schema.js";
import type { FetchResult } from "../src/ingestion/politeClient.js";
import { createTestDb, insertArticle, resetDb } from "./helpers.js";

const { db, pool } = createTestDb();
const app = await buildApp({ db, corsOrigins: [], verifyRecaptcha: async () => true });

beforeEach(async () => {
  await resetDb(db);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

const DAY = 24 * 60 * 60 * 1000;

describe("links", () => {
  it("normalises: no tracking parameters, no fragment, the rest as it was", () => {
    expect(normalizeUrl("https://www.publico.pt/2026/12/16/politica/noticia/x?utm_source=fb&utm_medium=social&fbclid=abc#comentarios")).toBe(
      "https://www.publico.pt/2026/12/16/politica/noticia/x",
    );
    expect(normalizeUrl("https://expresso.pt/a?id=3&gclid=z")).toBe("https://expresso.pt/a?id=3");
    // Untouched when nothing is dropped (even an odd encoding).
    expect(normalizeUrl("https://sapo.pt/a?q=a+b%20c")).toBe("https://sapo.pt/a?q=a+b%20c");
    expect(normalizeUrl(" https://dre.pt/x ")).toBe("https://dre.pt/x");
    // Not ours to archive.
    expect(normalizeUrl("https://www.politicando.pt/partidos/ps")).toBeNull();
    expect(normalizeUrl("https://cdn.politicando.pt/a.jpg")).toBeNull();
    expect(normalizeUrl("mailto:info@politicando.pt")).toBeNull();
    expect(normalizeUrl("not a url")).toBeNull();
  });

  it("finds the links in an article's Markdown", () => {
    const body = 'Segundo o [Público](https://www.publico.pt/a "título") e <https://dre.pt/b>, e [aqui](https://www.publico.pt/a).';
    expect(linksInMarkdown(body)).toEqual(["https://www.publico.pt/a", "https://dre.pt/b"]);
  });
});

describe("link health", () => {
  const ok = (url: string): FetchResult<{ status: "ok"; url: string }> => ({ status: "ok", url });
  const url = "https://www.publico.pt/2026/12/16/politica/noticia/x";

  it("tells working, moved, gone and unknown links apart", () => {
    expect(healthOf(url, ok(url)).status).toBe("ok");
    expect(healthOf("http://publico.pt/2026/12/16/politica/noticia/x/", ok(url)).status).toBe("ok");
    expect(healthOf(url, ok("https://www.publico.pt/2026/12/16/politica/noticia/y"))).toEqual({
      status: "redirected", finalUrl: "https://www.publico.pt/2026/12/16/politica/noticia/y", error: null,
    });
    // Sent to the home page or a section: taken down.
    expect(healthOf(url, ok("https://www.publico.pt/")).status).toBe("broken");
    expect(healthOf(url, ok("https://www.publico.pt/politica")).status).toBe("broken");
    expect(healthOf(url, { status: "blocked", reason: "HTTP 404" }).status).toBe("broken");
    expect(healthOf(url, { status: "blocked", reason: "HTTP 410" }).status).toBe("broken");
    expect(healthOf(url, { status: "unavailable", reason: "DNS: Error: getaddrinfo ENOTFOUND x.pt" }).status).toBe("broken");
    // Bot blocking, timeouts and outages say nothing about the link.
    for (const r of [{ status: "blocked", reason: "HTTP 403" }, { status: "blocked", reason: "robots.txt" }, { status: "unavailable", reason: "HTTP 503" }, { status: "unavailable", reason: "TimeoutError" }] as const) {
      expect(healthOf(url, r).status).toBe("unknown");
    }
  });

  it("checks recent links more often", () => {
    const now = new Date("2026-12-16T12:00:00Z");
    expect(nextCheckAt(new Date(now.getTime() - 2 * DAY), now)).toEqual(new Date(now.getTime() + 3 * DAY));
    expect(nextCheckAt(new Date(now.getTime() - 60 * DAY), now)).toEqual(new Date(now.getTime() + 7 * DAY));
    expect(nextCheckAt(new Date(now.getTime() - 400 * DAY), now)).toEqual(new Date(now.getTime() + 30 * DAY));
  });
});

describe("the archives' APIs", () => {
  const near = new Date("2026-12-01T00:00:00Z");
  const reply = (status: number, body: string) => async () => new Response(body, { status });

  it("reads the Wayback Machine's and Arquivo.pt's indexes, keeping a copy near when we cited it", async () => {
    const wayback = createArchives({
      fetch: reply(200, '[["timestamp","original"],["20261129195629","https://x.pt/a"],["20250101000000","https://x.pt/a"]]'),
    });
    expect(await wayback.waybackLookup("https://x.pt/a", near)).toEqual({
      kind: "found", capture: { url: "https://web.archive.org/web/20261129195629/https://x.pt/a", at: new Date("2026-11-29T19:56:29Z") },
    });
    // Only far from it: none.
    expect(await createArchives({ fetch: reply(200, '[["timestamp","original"],["20250101000000","https://x.pt/a"]]') }).waybackLookup("https://x.pt/a", near)).toEqual({ kind: "none" });
    expect(await createArchives({ fetch: reply(200, "[]") }).waybackLookup("https://x.pt/a", near)).toEqual({ kind: "none" });

    const arquivo = createArchives({ fetch: reply(200, '{"timestamp": "20261210230606", "status": "200"}\n{"timestamp": "20261009191553", "status": "200"}\n') });
    expect(await arquivo.arquivoLookup("https://x.pt/a", near)).toMatchObject({ kind: "found", capture: { url: "https://arquivo.pt/wayback/20261210230606/https://x.pt/a" } });
    expect(await createArchives({ fetch: reply(404, "") }).arquivoLookup("https://x.pt/a", near)).toEqual({ kind: "none" });
  });

  it("reads 429, 5xx and timeouts as busy, other refusals as errors", async () => {
    expect(await createArchives({ fetch: reply(429, "") }).waybackLookup("https://x.pt/a", near)).toEqual({ kind: "busy", reason: "HTTP 429" });
    expect(await createArchives({ fetch: reply(502, "") }).arquivoLookup("https://x.pt/a", near)).toEqual({ kind: "busy", reason: "HTTP 502" });
    const timeout = async () => {
      throw new DOMException("timed out", "TimeoutError");
    };
    expect((await createArchives({ fetch: timeout }).arquivoLookup("https://x.pt/a", near)).kind).toBe("busy");
    expect(await createArchives({ fetch: reply(400, "") }).waybackLookup("https://x.pt/a", near)).toEqual({ kind: "error", reason: "HTTP 400" });
  });

  it("asks Save Page Now for a copy with the keys, and reads the job", async () => {
    const sent: { url: string; init?: RequestInit }[] = [];
    const fetch = async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url), init });
      if (String(url) === "https://web.archive.org/save") return new Response('{"url":"https://x.pt/a","job_id":"spn2-abc"}');
      return new Response('{"status":"success","timestamp":"20261216100200","original_url":"https://x.pt/a"}');
    };
    const archives = createArchives({ fetch, keys: { access: "AK", secret: "SK" } });
    expect(archives.canSave).toBe(true);
    expect(await archives.waybackSave("https://x.pt/a")).toEqual({ kind: "job", id: "spn2-abc" });
    expect((sent[0]!.init!.headers as Record<string, string>).authorization).toBe("LOW AK:SK");
    expect(String(sent[0]!.init!.body)).toContain("if_not_archived_within=30d");
    expect(await archives.waybackJob("spn2-abc", "https://x.pt/a")).toEqual({
      kind: "found", capture: { url: "https://web.archive.org/web/20261216100200/https://x.pt/a", at: new Date("2026-12-16T10:02:00Z") },
    });
    expect(createArchives({ fetch }).canSave).toBe(false);
    expect(timestampOf(dateOf("20261216100200"))).toBe("20261216100200");
  });
});

/** Archives answering from a script, counting the calls. */
const fakeArchives = (script: {
  wayback?: (url: string) => Lookup;
  arquivo?: (url: string) => Lookup;
  save?: (url: string) => Awaited<ReturnType<Archives["waybackSave"]>>;
  job?: (id: string) => Lookup | { kind: "pending" };
  canSave?: boolean;
}) => {
  const calls = { wayback: 0, arquivo: 0, save: 0, job: 0 };
  const archives: Archives = {
    canSave: script.canSave ?? false,
    waybackLookup: async (url) => (calls.wayback++, script.wayback?.(url) ?? { kind: "none" }),
    arquivoLookup: async (url) => (calls.arquivo++, script.arquivo?.(url) ?? { kind: "none" }),
    waybackSave: async (url) => (calls.save++, script.save?.(url) ?? { kind: "error", reason: "no" }),
    waybackJob: async (id) => (calls.job++, script.job?.(id) ?? { kind: "pending" }),
  };
  return { archives, calls };
};
const working = { check: async (url: string): Promise<FetchResult<{ status: "ok"; url: string }>> => ({ status: "ok", url }) };
const capture = (url: string, at = "2026-12-16T10:00:00Z") => ({ kind: "found" as const, capture: { url: `https://web.archive.org/web/x/${url}`, at: new Date(at) } });
const linkOf = async (url: string) => (await db.select().from(linkArchives).where(eq(linkArchives.url, url)))[0]!;

describe("the archive job", () => {
  it("records each link once, archives and checks it, and shows it next to the news item", async () => {
    const a = await insertArticle(db, { sourceUri: "a", url: "https://www.publico.pt/a?utm_source=rss" });
    // Another feed's copy of the same page: one record.
    const b = await insertArticle(db, { sourceUri: "b", url: "https://www.publico.pt/a#top" });
    await insertArticle(db, { sourceUri: "hidden", url: "https://x.pt/hidden", hiddenAt: new Date() });
    await db.insert(editorialPosts).values({
      slug: "orcamento", title: "Orçamento", kind: "article", authorName: "Ana", status: "published", publishedAt: new Date(),
      body: "Como [disse o Governo](https://www.portugal.gov.pt/pt/gc25/comunicacao/x?fbclid=1) e [nós](https://www.politicando.pt/x).",
      sources: [{ outlet: "Expresso", title: "O Orçamento", url: "https://expresso.pt/o" }],
    });

    // Before any run: nothing to show.
    expect((await app.inject({ method: "GET", url: `/api/v2/articles/${a.id}` })).json().archive).toBeNull();

    const { archives } = fakeArchives({ wayback: (url) => capture(url), arquivo: () => ({ kind: "none" }) });
    const result = await runArchive(db, { archives, client: working });
    expect(result.collected).toEqual({ newsLinks: 2, postLinks: 2 });
    expect(result.wayback).toEqual({ done: 3, found: 3, busy: null });
    expect(result.checks).toMatchObject({ checked: 3, ok: 3 });

    const row = await linkOf("https://www.publico.pt/a");
    expect(row).toMatchObject({ waybackUrl: "https://web.archive.org/web/x/https://www.publico.pt/a", status: "ok", arquivoPtAttempts: 1 });
    const [aRow, bRow] = await Promise.all([a.id, b.id].map(async (id) => (await db.select().from(articles).where(eq(articles.id, id)))[0]!));
    expect(aRow!.linkId).toBe(row.id);
    expect(bRow!.linkId).toBe(row.id);
    expect(await linkOf("https://x.pt/hidden")).toBeUndefined();

    expect((await app.inject({ method: "GET", url: `/api/v2/articles/${a.id}` })).json().archive).toEqual({
      status: "ok", arquivoPt: null, wayback: "https://web.archive.org/web/x/https://www.publico.pt/a",
      archivedAt: "2026-12-16T10:00:00Z", checkedAt: expect.any(String),
    });
    // A story's sources carry it too (the feed's cards link to them).
    const [story] = await db.insert(stories).values({}).returning({ id: stories.id });
    await db.update(articles).set({ storyId: story!.id }).where(eq(articles.id, a.id));
    const card = (await app.inject({ method: "GET", url: `/api/v2/stories/${story!.id}` })).json();
    expect(card.sources[0]).toMatchObject({ articleId: a.id, archive: { status: "ok", wayback: "https://web.archive.org/web/x/https://www.publico.pt/a" } });
    const post = (await app.inject({ method: "GET", url: "/api/v2/editorial/orcamento" })).json();
    expect(Object.keys(post.links).sort()).toEqual(["https://expresso.pt/o", "https://www.portugal.gov.pt/pt/gc25/comunicacao/x?fbclid=1"]);
    expect(post.links["https://expresso.pt/o"]).toMatchObject({ wayback: "https://web.archive.org/web/x/https://expresso.pt/o" });

    expect(await archiveProgress(db)).toMatchObject({ links: 3, wayback: 3, arquivo: 0, checked: 3, unlinked: 0 });

    // The next run: nothing new to ask the Wayback Machine; Arquivo.pt looked up again an hour later.
    const second = fakeArchives({});
    await runArchive(db, { archives: second.archives, client: working, now: () => new Date(Date.now() + 2 * 60 * 60 * 1000) });
    expect(second.calls).toMatchObject({ wayback: 0, arquivo: 3 });
  });

  it("asks Save Page Now when there's no copy, and polls the job", async () => {
    await insertArticle(db, { sourceUri: "a", url: "https://x.pt/a" });
    let now = new Date();
    const at = () => now;
    const first = fakeArchives({ canSave: true, save: () => ({ kind: "job", id: "job-1" }) });
    await runArchive(db, { archives: first.archives, client: working, now: at });
    expect(first.calls).toMatchObject({ wayback: 1, save: 1 });
    expect(await linkOf("https://x.pt/a")).toMatchObject({ waybackJobId: "job-1", waybackUrl: null });

    // Still running, then done.
    now = new Date(now.getTime() + 5 * 60_000);
    const pending = fakeArchives({ job: () => ({ kind: "pending" }) });
    await runArchive(db, { archives: pending.archives, client: working, now: at });
    expect(pending.calls).toMatchObject({ job: 1, wayback: 0 });
    now = new Date(now.getTime() + 5 * 60_000);
    await runArchive(db, { archives: fakeArchives({ job: (id) => capture(`job/${id}`) }).archives, client: working, now: at });
    expect(await linkOf("https://x.pt/a")).toMatchObject({ waybackUrl: "https://web.archive.org/web/x/job/job-1", waybackJobId: null, waybackNextAt: null });
  });

  it("backs off: stops asking an archive that answers 429, and spaces failed attempts out", async () => {
    for (const n of [1, 2, 3]) await insertArticle(db, { sourceUri: `s${n}`, url: `https://x.pt/${n}` });
    const busy = fakeArchives({ wayback: () => ({ kind: "busy", reason: "HTTP 429" }), arquivo: () => ({ kind: "busy", reason: "HTTP 503" }) });
    const result = await runArchive(db, { archives: busy.archives, client: working });
    // One request each, then left alone for this run; the links stay queued as they were.
    expect(busy.calls).toMatchObject({ wayback: 1, arquivo: 1 });
    expect(result.wayback.busy).toBe("HTTP 429");
    expect(await linkOf("https://x.pt/3")).toMatchObject({ waybackAttempts: 0, arquivoPtAttempts: 0 });

    // A site that refuses archivers: noted, tried again after an hour, then a day…, never resubmitted at once.
    const now = new Date();
    const refused = fakeArchives({ canSave: true, save: () => ({ kind: "error", reason: "error:blocked-url" }) });
    await runArchive(db, { archives: refused.archives, client: working, now: () => now });
    const row = await linkOf("https://x.pt/3");
    expect(row).toMatchObject({ waybackAttempts: 1, lastError: expect.stringContaining("blocked-url") });
    expect(row.waybackNextAt).toEqual(new Date(now.getTime() + 60 * 60_000));
    const again = fakeArchives({ canSave: true });
    await runArchive(db, { archives: again.archives, client: working, now: () => now });
    expect(again.calls.save).toBe(0);
  });

  it("keeps what it knew when a check can't tell", async () => {
    await insertArticle(db, { sourceUri: "a", url: "https://x.pt/a" });
    const { archives } = fakeArchives({});
    await runArchive(db, { archives, client: { check: async () => ({ status: "blocked", reason: "HTTP 404" }) } });
    expect((await linkOf("https://x.pt/a")).status).toBe("broken");
    const later = new Date(Date.now() + 10 * DAY);
    await runArchive(db, { archives, client: { check: async () => ({ status: "unavailable", reason: "TimeoutError" }) }, now: () => later, limits: DEFAULT_LIMITS });
    expect(await linkOf("https://x.pt/a")).toMatchObject({ status: "broken", lastError: "check: TimeoutError" });
  });
});
