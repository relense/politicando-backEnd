import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { articleParties } from "../src/db/schema.js";
import { isVerbatim } from "../src/budget/news.js";
import { outletLinks, parseMarkdownPost } from "../src/editorial/markdownFiles.js";
import { isRoundup } from "../src/ingestion/kind.js";
import { groupPosition } from "../src/parliament/deputyVotes.js";
import { pruneArticleLinks } from "../src/parliament/linkNews.js";
import { deputySteps, mandateStatus } from "../src/people/path.js";
import { createTestDb, insertArticle, resetDb } from "./helpers.js";

const { db, pool } = createTestDb();
beforeEach(async () => {
  await resetDb(db);
});
afterAll(async () => {
  await pool.end();
});

describe("roundups", () => {
  it("never links newsletters, news bulletins or hourly podcast roundups", () => {
    expect(isRoundup("https://x.pt/n", "newsletter")).toBe(true);
    expect(isRoundup("https://observador.pt/programas/noticiario/19h-orcamento/", "news")).toBe(true);
    expect(isRoundup("https://x.pt/p", "podcast", "19h. Orçamento já não segue hoje para Belém")).toBe(true);
    expect(isRoundup("https://x.pt/p", "podcast", "As notícias das 8h")).toBe(true);
    expect(isRoundup("https://x.pt/p", "podcast", "Entrevista a Pedro Nuno Santos")).toBe(false);
    expect(isRoundup("https://observador.pt/2026/12/01/ps-aprova/", "news")).toBe(false);
  });
});

describe("pruning article links", () => {
  it("keeps links named in the title or excerpt, drops the rest, and changes nothing on a dry run", async () => {
    const kept = await insertArticle(db, { sourceUri: "a", url: "https://x.pt/a", title: "PS aprova o Orçamento", excerpt: "Votação final." }, ["ps"]);
    const dropped = await insertArticle(db, { sourceUri: "b", url: "https://x.pt/b", title: "Tempo quente no fim de semana", excerpt: "Calor." }, ["ps"]);
    const roundup = await insertArticle(
      db,
      { sourceUri: "c", url: "https://observador.pt/programas/noticiario/9h/", title: "PS e PSD no noticiário", excerpt: "PS." },
      ["ps"],
    );

    const dry = await pruneArticleLinks(db, { dryRun: true });
    expect(dry.dropped.parties).toBe(2);
    expect(dry.kept.parties).toBe(1);
    expect(Object.values(dry.byTarget)).toEqual([
      { before: 3, dropped: 2, examples: [{ id: dropped.id, title: "Tempo quente no fim de semana" }, { id: roundup.id, title: "PS e PSD no noticiário" }] },
    ]);
    expect(await db.select().from(articleParties)).toHaveLength(3);

    await pruneArticleLinks(db);
    const left = await db.select().from(articleParties);
    expect(left.map((l) => [l.articleId, l.matchedOn])).toEqual([[kept.id, "title"]]);
    expect(await db.select().from(articleParties).where(eq(articleParties.articleId, dropped.id))).toEqual([]);
    expect(await db.select().from(articleParties).where(eq(articleParties.articleId, roundup.id))).toEqual([]);
    // Safe to run twice.
    expect((await pruneArticleLinks(db)).dropped.parties).toBe(0);
  });
});

describe("caucus position", () => {
  it("is the group's unqualified entry, or null when the record doesn't give one", () => {
    const empty = { favor: [], against: [], abstention: [] };
    expect(groupPosition({ ...empty, against: [{ party: "PS", count: null }] }, { party: "PS" })).toBe("against");
    expect(groupPosition({ ...empty, favor: [{ party: "PS", count: 3 }], against: [{ party: "PS", count: null }] }, { party: "PS" })).toBe("against");
    expect(groupPosition({ ...empty, favor: [{ party: "PS", count: null }], against: [{ party: "PS", count: null }] }, { party: "PS" })).toBeNull();
    expect(groupPosition(empty, { party: "PS" })).toBeNull();
  });
});

describe("mandate timeline", () => {
  const deputy = {
    id: 1, constituency: "Lisboa", sittingPeriods: [{ from: "2025-06-03", to: null }], pastLegislatures: [], positions: [], roles: [],
    gender: "F", legislature: "XVII",
  };

  it("types each situation the parliament lists, skipping substitutes", () => {
    expect(["Efetivo", "Efetivo Temporário", "Suspenso(Eleito)", "Renunciou", "Cessou", "Suplente"].map(mandateStatus)).toEqual([
      "sitting", "sitting", "suspended", "resigned", "ceased", null,
    ]);
    const steps = deputySteps({
      ...deputy,
      situationHistory: [
        { situation: "Efetivo", from: "2025-06-03", to: "2025-09-01" },
        { situation: "Suspenso(Eleito)", from: "2025-09-02", to: "2025-11-01" },
        { situation: "Suplente", from: "2025-09-02", to: null },
        { situation: "Efetivo", from: "2025-11-02", to: null },
      ],
    });
    expect(steps.map((s) => [s.status, s.title, s.from, s.current])).toEqual([
      ["sitting", "Deputada à Assembleia da República", "2025-06-03", false],
      ["suspended", "Mandato suspenso", "2025-09-02", false],
      ["sitting", "Deputada à Assembleia da República", "2025-11-02", true],
    ]);
  });

  it("falls back to the sitting periods before the history is synced", () => {
    expect(deputySteps(deputy).map((s) => [s.status, s.current])).toEqual([["sitting", true]]);
  });
});

describe("exact quotes", () => {
  it("matches word for word, whatever the quotation marks or spacing", () => {
    const text = "Disse: «O plano é  urgente para os estudantes.» E saiu.";
    expect(isVerbatim("\"O plano é urgente para os estudantes.\"", text)).toBe(true);
    expect(isVerbatim("O plano é urgente para os estudantes", text)).toBe(true);
    expect(isVerbatim("O plano é muito urgente para os estudantes", text)).toBe(false);
    expect(isVerbatim("Considera o plano urgente.", text)).toBe(false);
    expect(isVerbatim("\"\"", text)).toBe(false);
    // A few words could be anywhere: too short to count as a quote.
    expect(isVerbatim("E saiu.", text)).toBe(false);
  });
});

describe("blog post disclosure", () => {
  const file = (meta = "", body = "Texto.") => `---\nslug: um-post\ntitle: "Um post"\n${meta}---\n${body}\n`;

  it("is AI-generated and unreviewed unless the front matter says otherwise", () => {
    expect(parseMarkdownPost(file())).toMatchObject({ aiGenerated: true, humanReviewed: false, reviewedAt: null, sources: [] });
    expect(parseMarkdownPost(file("ai_generated: false\nhuman_reviewed: true\nreviewed_at: 2026-12-09\n"))).toMatchObject({
      aiGenerated: false, humanReviewed: true, reviewedAt: "2026-12-09",
    });
    expect(() => parseMarkdownPost(file("ai_generated: talvez\n"))).toThrow(/ai_generated/);
  });

  it("finds the outlet reports linked in the body, once each", () => {
    const body = "Segundo o [Público](https://www.publico.pt/2026/12/01/a), e a [Wikipédia](https://pt.wikipedia.org/x). ![img](https://expresso.pt/i.png) [Público](https://www.publico.pt/2026/12/01/a)";
    expect(outletLinks(body)).toEqual([{ outlet: "publico.pt", title: "Público", url: "https://www.publico.pt/2026/12/01/a" }]);
  });
});

describe("party leaders", () => {
  it("dates each leader only with a source, and lists Livre's two spokespeople", async () => {
    const { PARTY_LEADERS_LIST } = await import("../src/parties/leaders.js");
    for (const l of PARTY_LEADERS_LIST.flatMap((p) => [p, ...(p.coLeaders ?? [])])) {
      expect(l.since === null).toBe(l.sinceSource === null);
      if (l.since) expect(l.since).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (l.sinceSource) expect(l.sinceSource).toMatch(/^https:\/\//);
    }
    const livre = PARTY_LEADERS_LIST.find((p) => p.party === "livre")!;
    expect([livre.name, ...livre.coLeaders!.map((c) => c.name)]).toEqual(["Isabel Mendes Lopes", "Jorge Pinto"]);
  });
});
