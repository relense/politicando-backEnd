import { eq, sql, type SQL } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { agendaEvents, editorialPosts, initiatives, podcastEpisodes, type VoteRecord } from "../src/db/schema.js";
import { createTestDb, resetDb } from "./helpers.js";

const { db, pool } = createTestDb();
const app = await buildApp({ db, corsOrigins: [], verifyRecaptcha: async () => true, forumSecret: "test-secret" });
const get = async (url: string) => {
  const response = await app.inject({ method: "GET", url: `/api/v2${url}` });
  return { status: response.statusCode, body: response.json() };
};

beforeEach(async () => {
  await resetDb(db);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("searching the blog", () => {
  it("finds posts by words in the title, subtitle or text, stemmed and without accents", async () => {
    const day = (d: number) => new Date(Date.UTC(2026, 11, d));
    await db.insert(editorialPosts).values([
      { slug: "o-que-aconteceu-9", title: "O que aconteceu a 9 de dezembro", kind: "article", body: "O Parlamento aprovou o Orçamento do Estado.", authorName: "Politicando", tags: [], status: "published", publishedAt: day(9) },
      { slug: "habitacao", title: "Casas mais caras", subtitle: "As habitações mais caras, em números", kind: "article", body: "Rendas.", authorName: "Ana", tags: [], status: "published", publishedAt: day(8) },
      { slug: "rascunho", title: "Orçamento: rascunho", kind: "article", body: "Orçamento.", authorName: "Ana", tags: [], status: "draft" },
    ]);
    const slugs = async (q: string) => (await get(`/editorial?q=${encodeURIComponent(q)}`)).body.items.map((p: { slug: string }) => p.slug);

    expect(await slugs("orcamento")).toEqual(["o-que-aconteceu-9"]);
    expect(await slugs("habitação")).toEqual(["habitacao"]);
    // Stemmed: "aprovar" finds "aprovou".
    expect(await slugs("parlamento aprovar")).toEqual(["o-que-aconteceu-9"]);
    expect(await slugs("nada disto")).toEqual([]);
    expect((await get("/editorial?q=orcamento")).body.total).toBe(1);
    expect((await get("/editorial?q=a")).status).toBe(400);
  });
});

describe("searching the agenda", () => {
  it("finds upcoming events by title or description", async () => {
    const event = (id: string, title: string, summary: string | null, days: number) => ({
      id, source: "editorial", kind: "parliament", title, summary, allDay: false,
      startsAt: new Date(Date.now() + days * 86_400_000), until: new Date(Date.now() + days * 86_400_000 + 3_600_000), startDay: "2030-01-01",
      attend: { open: false, how: null, url: null },
    }) as typeof agendaEvents.$inferInsert;
    await db.insert(agendaEvents).values([
      event("a", "Plenário", "Votação final global do Orçamento", 2),
      event("b", "Debate sobre habitação", null, 3),
      event("c", "Orçamento já votado", null, -2),
    ]);
    const ids = async (q: string) => (await get(`/agenda?q=${encodeURIComponent(q)}`)).body.items.map((e: { id: string }) => e.id);

    expect(await ids("orcamento")).toEqual(["a"]);
    expect(await ids("Habitação")).toEqual(["b"]);
    expect((await get("/agenda?q=orcamento")).body.total).toBe(1);
  });
});

describe("searching votes", () => {
  const vote = (id: string, date: string, phase: string, result = "Aprovado"): VoteRecord => ({
    id, date, phase, result, unanimous: false, favor: [{ party: "ps", count: null }], against: [], abstention: [], absent: [], named: [],
  });
  beforeEach(async () => {
    const base = { legislature: "XVII", status: "in_progress", phase: "x", phaseDate: "2026-11-01" } as const;
    await db.insert(initiatives).values([
      { ...base, id: 1, type: "Projeto de Lei", number: "377", title: "Regime de arrendamento acessível", votes: [vote("v1", "2026-10-01", "Votação na generalidade"), vote("v2", "2026-11-20", "Votação final global")] },
      { ...base, id: 2, type: "Projeto de Resolução", number: "12", title: "Recomenda medidas para o arrendamento jovem e o 377.º aniversário", votes: [vote("v3", "2026-11-25", "Votação Deliberação", "Rejeitado")] },
      { ...base, id: 3, type: "Proposta de Lei", number: "50", title: "Sem votos ainda", votes: [] },
    ]);
  });

  it("lists every vote newest first, one per vote, with its initiative", async () => {
    const { body } = await get("/votes?limit=2");
    expect(body.total).toBe(3);
    expect(body.items.map((v: { id: string }) => v.id)).toEqual(["v3", "v2"]);
    expect(body.items[0]).toMatchObject({
      date: "2026-11-25", phase: "Votação Deliberação", result: "Rejeitado", favor: [{ party: "ps", count: null }],
      initiative: { id: 2, type: "Projeto de Resolução", number: "12", title: "Recomenda medidas para o arrendamento jovem e o 377.º aniversário" },
    });
    const next = (await get(`/votes?limit=2&cursor=${body.nextCursor}`)).body;
    expect(next.items.map((v: { id: string }) => v.id)).toEqual(["v1"]);
    expect(next.nextCursor).toBeNull();
  });

  it("finds votes by the initiative's words, or its number first", async () => {
    const ids = async (q: string) => (await get(`/votes?q=${encodeURIComponent(q)}`)).body.items.map((v: { id: string }) => v.id);
    expect(await ids("arrendamento")).toEqual(["v3", "v2", "v1"]);
    expect(await ids("acessivel")).toEqual(["v2", "v1"]);
    // The number's own initiative before a title that merely contains it.
    expect(await ids("377")).toEqual(["v2", "v1", "v3"]);
    expect(await ids("377/XVII")).toEqual(["v2", "v1"]);
    expect(await ids("orçamento")).toEqual([]);
    expect(await ids("!!")).toEqual([]);
    expect((await get("/votes?cursor=nope")).status).toBe(400);
  });

  it("finds initiatives by stemmed words, parts of words without accents, or the number", async () => {
    const ids = async (q: string) => (await get(`/initiatives?q=${encodeURIComponent(q)}`)).body.items.map((i: { id: number }) => i.id);
    expect(await ids("arrendamentos")).toEqual([2, 1]);
    // Part of a word, typed without its accent.
    expect(await ids("acessív")).toEqual([1]);
    expect(await ids("ACESSIV")).toEqual([1]);
    expect(await ids("50")).toEqual([3]);
    expect(await ids("orçamento")).toEqual([]);
  });

  it("searches through the stored, indexed copies, never folding every row", async () => {
    // What Postgres keeps for the search: written by Postgres itself, also on update.
    await db.update(initiatives).set({ title: "Habitação Pública" }).where(eq(initiatives.id, 3));
    const [row] = (await db.execute<{ title_folded: string; title_words: string }>(sql`select title_folded, title_words::text from initiatives where id = 3`)).rows;
    expect(row).toEqual({ title_folded: "habitacao publica", title_words: "'habit':1 'públic':2" });
    // The plans use the indexes (sequential scans off, so a tiny table can't hide it).
    const plan = (query: SQL) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`set local enable_seqscan = off`);
        return (await tx.execute<{ "QUERY PLAN": string }>(sql`explain ${query}`)).rows.map((r) => r["QUERY PLAN"]).join("\n");
      });
    expect(await plan(sql`select 1 from initiatives where title_folded like '%habit%'`)).toContain("initiatives_title_search_idx");
    expect(await plan(sql`select 1 from initiatives where title_words @@ websearch_to_tsquery('portuguese', 'habitação')`)).toContain("initiatives_title_words_idx");
    expect(await plan(sql`select 1 from articles where search_text like '%habit%'`)).toContain("articles_search_idx");
  });
});

describe("searching podcast episodes", () => {
  it("filters the episodes by title, keeping the newest as latest", async () => {
    const episode = (id: string, title: string, day: number) => ({ id, title, publishedAt: new Date(Date.UTC(2026, 10, day)), durationSeconds: 300, imageUrl: null });
    await db.insert(podcastEpisodes).values([
      episode("a", "18 nov. · Orçamento chega às votações", 18),
      episode("b", "19 nov. · Habitação em debate", 19),
      episode("c", "20 nov. · Saúde e greves", 20),
    ]);
    const { body } = await get("/podcast?q=orcamento");
    expect(body.episodes.map((e: { id: string }) => e.id)).toEqual(["a"]);
    expect(body.latest.id).toBe("c");
    expect((await get("/podcast")).body.episodes.map((e: { id: string }) => e.id)).toEqual(["c", "b", "a"]);
  });
});
