import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app.js";
import { deputies, feedbackMessages, leadershipArticleChecks, leadershipClaims, partyLeadershipChecks } from "../src/db/schema.js";
import { createPoliteClient } from "../src/ingestion/politeClient.js";
import { reseatDeputies } from "../src/parliament/reseat.js";
import { sameName } from "../src/parties/watch/names.js";
import { decide, scanLeadershipNews, sendReminders } from "../src/parties/watch/news.js";
import { cleanClaims, type Claim, type LeadershipReader, type PageLeaders } from "../src/parties/watch/reader.js";
import { checkPartySites, compareLeaders } from "../src/parties/watch/sites.js";
import { createTestDb, insertArticle, resetDb } from "./helpers.js";

const { db, pool } = createTestDb();
beforeEach(() => resetDb(db));
afterAll(() => pool.end());

const client = () =>
  createPoliteClient({
    fetch: async (input) => (String(input).endsWith("robots.txt") ? new Response("", { status: 404 }) : new Response("<html><p>Texto da página.</p></html>")),
    sleep: async () => undefined,
  });

const fakeReader = (claims: (title: string) => Claim[], page: PageLeaders | null = null) => {
  const reader = {
    claims: vi.fn<LeadershipReader["claims"]>(async (article) => claims(article.title)),
    page: vi.fn<LeadershipReader["page"]>(async () => page),
  };
  return reader;
};

const recent = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000);
const elected = (party: string, person: string, date = ""): Claim => ({ party, status: "elected", person, title: "porta-voz", date });

describe("names", () => {
  it("matches a name written shorter or with particles moved, and nobody else", () => {
    expect(sameName("Isabel Mendes Lopes", "Isabel Lopes")).toBe(true);
    expect(sameName("Inês de Sousa Real", "Inês Sousa de Real")).toBe(true);
    expect(sameName("Élvio Sousa", "Élvio Duarte Martins Sousa")).toBe(true);
    expect(sameName("JOSÉ LUÍS CARNEIRO", "José Luís Carneiro")).toBe(true);
    expect(sameName("Isabel Mendes", "Rui Mendes")).toBe(false);
    expect(sameName("Rui Tavares", "Jorge Pinto")).toBe(false);
    expect(sameName("Pinto", "Jorge Pinto")).toBe(false);
  });

  it("compares a party page's leaders with ours: everyone, and nobody extra", () => {
    expect(compareLeaders(["Isabel Mendes Lopes", "Jorge Pinto"], { found: true, leaders: [{ name: "Jorge Pinto", title: "" }, { name: "Isabel Mendes Lopes", title: "" }] })).toBe(true);
    expect(compareLeaders(["Isabel Mendes Lopes", "Jorge Pinto"], { found: true, leaders: [{ name: "Isabel Mendes Lopes", title: "" }, { name: "Rui Tavares", title: "" }] })).toBe(false);
  });
});

describe("what a claim means", () => {
  const now = new Date("2026-12-12T10:00:00Z");
  it("raises someone else elected, and confirms the listed leader re-elected", () => {
    expect(decide(elected("livre", "Rui Tavares"), now).action).toBe("raise");
    expect(decide(elected("livre", "Jorge Pinto"), now).action).toBe("verify");
    // A report of an election older than the listed leader's isn't news.
    expect(decide(elected("ps", "Pedro Nuno Santos", "2024-01-07"), now).action).toBe("keep");
  });

  it("raises the leader leaving and an annulment, reminds of a dated congress, keeps the rest", () => {
    expect(decide({ party: "chega", status: "resigned", person: "André Ventura", title: "", date: "" }, now).action).toBe("raise");
    expect(decide({ party: "chega", status: "resigned", person: "Rita Matias", title: "", date: "" }, now).action).toBe("keep");
    expect(decide({ party: "il", status: "annulled", person: "", title: "", date: "" }, now).action).toBe("raise");
    // The PAN is already marked as disputed.
    expect(decide({ party: "pan", status: "annulled", person: "", title: "", date: "" }, now).action).toBe("keep");
    expect(decide({ party: "pan", status: "congress", person: "", title: "", date: "2027-01-20" }, now).action).toBe("remind");
    expect(decide({ party: "pan", status: "congress", person: "", title: "", date: "" }, now).action).toBe("keep");
    expect(decide({ party: "be", status: "candidacy", person: "Mariana Mortágua", title: "", date: "" }, now).action).toBe("keep");
  });

  it("drops answers about unknown parties, statuses and claims without a person", () => {
    expect(
      cleanClaims(
        {
          claims: [
            { party: "livre", status: "elected", person: "Jorge Pinto", title: "porta-voz", date: "2026-07-12" },
            { party: "xyz", status: "elected", person: "A B", title: "", date: "" },
            { party: "livre", status: "crowned", person: "A B", title: "", date: "" },
            { party: "livre", status: "elected", person: "", title: "", date: "" },
            { party: "livre", status: "congress", person: "", title: "", date: "12 de julho" },
          ],
        },
        new Set(["livre"]),
      ),
    ).toEqual([
      { party: "livre", status: "elected", person: "Jorge Pinto", title: "porta-voz", date: "2026-07-12" },
      { party: "livre", status: "congress", person: "", title: "", date: "" },
    ]);
    expect(cleanClaims({ nope: true }, new Set(["livre"]))).toBeNull();
  });
});

describe("leadership news", () => {
  it("reads only leadership-looking news once, raises a change once, and confirms the listed leader", async () => {
    await insertArticle(db, { sourceUri: "a1", url: "https://a.pt/1", title: "Rui Tavares eleito porta-voz do Livre", publishedAt: recent(1) }, ["livre"]);
    await insertArticle(db, { sourceUri: "a2", url: "https://a.pt/2", title: "Novo porta-voz do Livre é Rui Tavares", publishedAt: recent(1) }, ["livre"]);
    await insertArticle(db, { sourceUri: "a3", url: "https://a.pt/3", title: "Ventura critica o Governo", publishedAt: recent(1) }, ["chega"]);
    await insertArticle(db, { sourceUri: "a4", url: "https://a.pt/4", title: "Jorge Pinto reeleito porta-voz do Livre", publishedAt: recent(2) }, ["livre"]);
    await insertArticle(db, { sourceUri: "a5", url: "https://a.pt/5", title: "Ventura eleito há anos", publishedAt: recent(9) }, ["chega"]);
    const reader = fakeReader((title) => (title.includes("Jorge") ? [elected("livre", "Jorge Pinto")] : [elected("livre", "Rui Tavares")]));

    const result = await scanLeadershipNews(db, { reader, client: client() });
    // Not the article without leadership words, nor the one older than 3 days.
    expect(reader.claims).toHaveBeenCalledTimes(3);
    expect(result.decisions.map((d) => d.action).sort()).toEqual(["raise", "raise", "verify"]);

    const inbox = await db.select().from(feedbackMessages);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ kind: "error", page: "/partidos/livre", status: "open" });
    expect(inbox[0]!.message).toContain("Rui Tavares");
    expect(inbox[0]!.message).toContain("Isabel Mendes Lopes e Jorge Pinto");
    const [claim] = await db.select().from(leadershipClaims).where(eq(leadershipClaims.key, "elected:rui tavares"));
    expect(claim!.sources).toHaveLength(2);
    expect(claim!.feedbackId).toBe(inbox[0]!.id);

    const [check] = await db.select().from(partyLeadershipChecks);
    expect(check).toMatchObject({ party: "livre", verifiedHow: "news", verifiedSource: "https://a.pt/4" });

    // Read once: a second run reads nothing and raises nothing more.
    await scanLeadershipNews(db, { reader, client: client() });
    expect(reader.claims).toHaveBeenCalledTimes(3);
    expect(await db.select().from(feedbackMessages)).toHaveLength(1);
  });

  it("writes nothing on a dry run", async () => {
    await insertArticle(db, { sourceUri: "a1", title: "Rui Tavares eleito porta-voz do Livre", publishedAt: recent(1) }, ["livre"]);
    const result = await scanLeadershipNews(db, { reader: fakeReader(() => [elected("livre", "Rui Tavares")]), client: client(), dryRun: true });
    expect(result.decisions).toMatchObject([{ action: "raise", party: "livre" }]);
    expect(await db.select().from(leadershipArticleChecks)).toHaveLength(0);
    expect(await db.select().from(leadershipClaims)).toHaveLength(0);
    expect(await db.select().from(feedbackMessages)).toHaveLength(0);
  });

  it("asks for a congress's result after it, unless the news already confirmed it", async () => {
    await insertArticle(db, { sourceUri: "a1", title: "PAN marca congresso para 20 de janeiro", publishedAt: recent(1) }, ["pan"]);
    await insertArticle(db, { sourceUri: "a2", title: "IL marca convenção para 20 de janeiro", publishedAt: recent(1) }, ["il"]);
    const congress = (party: string): Claim => ({ party, status: "congress", person: "", title: "", date: "2027-01-20" });
    await scanLeadershipNews(db, { reader: fakeReader((title) => [congress(title.startsWith("PAN") ? "pan" : "il")]), client: client() });
    expect(await sendReminders(db, "2027-01-21")).toEqual([]);

    // The IL's leader is re-elected at the convention: nothing to ask.
    const { markVerified } = await import("../src/parties/watch/news.js");
    await markVerified(db, "il", new Date("2027-01-20T20:00:00Z"), "news", "https://a.pt/il");
    expect(await sendReminders(db, "2027-01-22")).toEqual(["pan 2027-01-20"]);
    const inbox = await db.select().from(feedbackMessages);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.message).toContain("PAN: o congresso foi a 2027-01-20");
    expect(await sendReminders(db, "2027-01-30")).toEqual([]);
  });
});

describe("party sites", () => {
  it("confirms a match, raises a difference once, and shows the date on /parties", async () => {
    const montenegro = { found: true, leaders: [{ name: "Luís Montenegro", title: "Presidente" }] };
    const match = await checkPartySites(db, { reader: fakeReader(() => [], montenegro), client: client() });
    expect(match.find((r) => r.party === "psd")).toMatchObject({ result: "match", raised: false });
    const [psd] = await db.select().from(partyLeadershipChecks).where(eq(partyLeadershipChecks.party, "psd"));
    expect(psd).toMatchObject({ result: "match", verifiedHow: "site", verifiedSource: "https://www.psd.pt/pt/presidente" });

    const app = await buildApp({ db, corsOrigins: [], verifyRecaptcha: async () => true });
    const parties = (await app.inject({ method: "GET", url: "/api/v2/parties" })).json() as { slug: string; leader: Record<string, unknown> | null }[];
    expect(parties.find((p) => p.slug === "psd")!.leader).toMatchObject({ verifiedHow: "site", verifiedSource: "https://www.psd.pt/pt/presidente", disputed: null });
    expect(parties.find((p) => p.slug === "psd")!.leader!.verifiedAt).toBe(new Date().toISOString().slice(0, 10));
    expect(parties.find((p) => p.slug === "pan")!.leader!.disputed).toMatchObject({ source: expect.stringContaining("rtp.pt") });
    await app.close();

    // Every other party's page names Montenegro: a difference for each, raised once.
    const differs = await checkPartySites(db, { reader: fakeReader(() => [], montenegro), client: client() });
    expect(differs.filter((r) => r.result === "differs").every((r) => !r.raised)).toBe(true);
    const inbox = await db.select().from(feedbackMessages);
    expect(inbox.length).toBe(match.filter((r) => r.result === "differs").length);
    expect(inbox.every((m) => m.message.includes("Luís Montenegro"))).toBe(true);

    // A page that stops saying who leads: unreadable, raised.
    const gone = await checkPartySites(db, { reader: fakeReader(() => [], { found: false, leaders: [] }), client: client() });
    expect(gone.find((r) => r.party === "psd")).toMatchObject({ result: "unreadable", raised: true });
  });
});

describe("seats after a leader change", () => {
  it("moves the party leader to the front on deploy, leaving known seats alone", async () => {
    const deputy = (id: number, name: string, importance: number, seat: number | null, seatEstimated: boolean) => ({
      id, name, fullName: name, parliamentaryGroup: "L", constituency: "Lisboa", situation: "Efetivo", active: true, importance, seat, seatEstimated,
    });
    // Isabel Mendes Lopes (7356) leads Livre; Ana holds the front seat from an older run.
    await db.insert(deputies).values([deputy(1, "Ana", 20, 1, true), deputy(7356, "Isabel Mendes Lopes", 5, 2, true), deputy(3, "Known", 0, 3, false)]);
    const { estimateSeats } = await import("../src/parliament/seating.js");
    const front = estimateSeats([{ id: 7356, group: "L", importance: 1, name: "x" }], new Map([[3, 3]])).get(7356);

    expect(await reseatDeputies(db)).toEqual({ moved: 2 });
    const rows = new Map((await db.select().from(deputies)).map((d) => [d.id, d]));
    expect(rows.get(7356)!.seat).toBe(front);
    expect(rows.get(3)).toMatchObject({ seat: 3, seatEstimated: false });
    expect(await reseatDeputies(db)).toEqual({ moved: 0 });
  });
});
