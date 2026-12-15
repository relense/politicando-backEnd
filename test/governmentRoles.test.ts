import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app.js";
import { governmentMembers, governmentPositions, governmentPostRoles, governmentPracticeItems, governmentPracticeMembers, governments } from "../src/db/schema.js";
import { amendedArticles, articleForArea, ORGANIC_LAWS, splitArticles } from "../src/government/organicLaw.js";
import { parsePracticeFeed, parsePracticePage, practiceFeedUrl, syncGovernmentPractice, type PracticeWriter } from "../src/government/practice.js";
import { cleanRoleText, syncGovernmentRoles, titleNote, type RoleInput, type RoleText } from "../src/government/roles.js";
import { isSourceOutage } from "../src/ingestion/retry.js";
import { createTestDb, resetDb } from "./helpers.js";

const { db, pool } = createTestDb();
const app = await buildApp({ db, corsOrigins: [], verifyRecaptcha: async () => true, forumSecret: "test-secret" });

beforeEach(async () => {
  await resetDb(db);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

const LAW = ORGANIC_LAWS.gc25!;
const hex = (n: number) => n.toString(16).padStart(32, "0");
const dashed = (n: number) => hex(n).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

/** The decree's text as pdftotext gives it: page furniture, an article that lost its heading. */
const DECREE = `Decreto-Lei n.º 87-A/2025
Artigo 6.º
Competência do Primeiro-Ministro
1 — O Primeiro-Ministro dirige a política geral do Governo.
Artigo 11.º
Negócios Estrangeiros
1 — O Ministério dos Negócios Estrangeiros é o departamento governamental que tem por ­missão
formular e conduzir a política externa do País.
6/26
Decreto-Lei n.º 87-A/2025
SUPLEMENTO 1.ª série
N.º 142
25-07-2025
2 — O Ministro de Estado e dos Negócios Estrangeiros conduz a política europeia.
Artigo 18.º
1 — O Ministério da Defesa Nacional é o departamento governamental que tem por missão a política de defesa.
Artigo 19.º
Ministro das Infraestruturas e Habitação
1 — O Ministro das Infraestruturas e Habitação trata das estradas.`;

const AMENDMENT = `Artigo 2.º
Alteração ao Decreto-Lei n.º 87-A/2025, de 25 de julho
O artigo 11.º do Decreto-Lei n.º 87-A/2025, de 25 de julho, passa a ter a seguinte redação:
«Artigo 11.º
[...]
1 — [...]
3 — O Ministro de Estado e dos Negócios Estrangeiros tutela o Camões, I. P.»
Artigo 3.º
Alteração ao anexo do Decreto-Lei n.º 36/2023, de 26 de maio
Os artigos 3.º e 6.º do anexo ao Decreto-Lei n.º 36/2023, de 26 de maio, passam a ter a seguinte redação:
«Artigo 3.º
1 — Outra lei.»`;

describe("the organic decree-law", () => {
  it("splits the decree into articles, finds each ministry's, and keeps only this decree's amendments", () => {
    const articles = splitArticles(DECREE);
    expect([...articles.keys()]).toEqual([6, 11, 18, 19]);
    expect(articles.get(11)!.text).toBe("1 — O Ministério dos Negócios Estrangeiros é o departamento governamental que tem por missão\nformular e conduzir a política externa do País.\n2 — O Ministro de Estado e dos Negócios Estrangeiros conduz a política europeia.");
    expect(articleForArea(articles, LAW, "primeiro-ministro", "Primeiro-Ministro")?.number).toBe(6);
    expect(articleForArea(articles, LAW, "negocios-estrangeiros", "Negócios Estrangeiros")?.number).toBe(11);
    expect(articleForArea(articles, LAW, "infraestruturas-e-habitacao", "Infraestruturas e Habitação")?.number).toBe(19);
    // No heading in the PDF: found by its first sentence.
    expect(articleForArea(articles, LAW, "defesa-nacional", "Defesa Nacional")).toMatchObject({ number: 18, heading: "Defesa Nacional" });
    expect(articleForArea(articles, LAW, "saude", "Saúde")).toBeNull();
    expect([...amendedArticles(AMENDMENT, "Decreto-Lei n.º 87-A/2025")]).toEqual([[11, "3 — O Ministro de Estado e dos Negócios Estrangeiros tutela o Camões, I. P."]]);
  });

  it("only takes a model's answer that has every part", () => {
    const good = { ministrySummary: "Trata das relações com outros países.", memberSummary: "Conduz a política externa.", oneLiner: "Dirige a política externa do País.", duties: [{ title: "Dirige a diplomacia", text: "Conduz a política externa." }, { title: "Leva a Europa", text: "Conduz a política europeia." }] };
    expect(cleanRoleText(good)).toEqual(good);
    expect(cleanRoleText({ ...good, duties: good.duties.slice(0, 1) })).toBeNull();
    expect(cleanRoleText({ ...good, oneLiner: "" })).toBeNull();
    // Only what the law says: «de Estado» has a note, other titles don't.
    expect(titleNote("Ministra de Estado e das Finanças")).toMatch(/^Os ministros de Estado/);
    expect(titleNote("Ministro Adjunto e da Reforma do Estado")).toBeNull();
    expect(titleNote("Secretária de Estado dos Assuntos Fiscais")).toBeNull();
  });
});

const seedGovernment = async () => {
  await db.insert(governments).values({ code: "gc25", name: "XXV Governo Constitucional", startDate: "2025-06-05" });
  await db.insert(governmentMembers).values([
    { id: hex(1), name: "Luís Montenegro" },
    { id: hex(2), name: "Paulo Rangel" },
    { id: hex(3), name: "Secretária Exemplo" },
    { id: hex(4), name: "Ministro Antigo" },
    { id: hex(5), name: "Ministro Novo" },
  ]);
  const post = (id: number, memberId: number, kind: "prime_minister" | "minister" | "secretary_of_state", title: string, area: string, areaName: string, areaRank: number, rank: number, url: string, startDate = "2025-06-05", endDate: string | null = null) => ({
    id: hex(100 + id), memberId: hex(memberId), government: "gc25", kind, title, area, areaName, areaRank, rank, startDate, endDate, url,
  });
  await db.insert(governmentPositions).values([
    post(1, 1, "prime_minister", "Primeiro-Ministro", "primeiro-ministro", "Primeiro-Ministro", 0, 0, "https://portugal.gov.pt/pt/gc25/primeiro-ministro/acerca"),
    post(2, 2, "minister", "Ministro de Estado e dos Negócios Estrangeiros", "negocios-estrangeiros", "Negócios Estrangeiros", 1, 0, "https://portugal.gov.pt/pt/gc25/area-de-governo/negocios-estrangeiros/ministro"),
    post(3, 3, "secretary_of_state", "Secretária de Estado dos Assuntos Europeus", "negocios-estrangeiros", "Negócios Estrangeiros", 1, 1, "https://portugal.gov.pt/pt/gc25/area-de-governo/negocios-estrangeiros/secretarios-de-estado/assuntos-europeus"),
    post(4, 4, "minister", "Ministro da Defesa Nacional", "defesa-nacional", "Defesa Nacional", 2, 0, "https://portugal.gov.pt/pt/gc25/area-de-governo/defesa-nacional/ministro", "2025-06-05", "2026-02-11"),
    post(5, 5, "minister", "Ministro da Defesa Nacional", "defesa-nacional", "Defesa Nacional", 2, 0, "https://portugal.gov.pt/pt/gc25/area-de-governo/defesa-nacional/ministro", "2026-02-12"),
  ]);
};

describe("what ministries and ministers do", () => {
  const pdf = new TextEncoder().encode("%PDF-1.7 fake");
  const client = (status: "ok" | "unavailable" = "ok") => ({
    getBytes: async (url: string) =>
      status === "ok" ? { status: "ok" as const, bytes: new Uint8Array([...pdf, ...new TextEncoder().encode(url)]), contentType: "application/pdf" } : { status: "unavailable" as const, reason: "HTTP 503" },
  });
  const pdfText = async (bytes: Uint8Array) => (new TextDecoder().decode(bytes).includes(LAW.amendments[0]!.pdf) ? AMENDMENT : DECREE);
  const asked: RoleInput[] = [];
  const writer = async (input: RoleInput): Promise<RoleText> => {
    asked.push(input);
    return {
      ministrySummary: `Trata de ${input.ministry}.`,
      memberSummary: `Dirige ${input.ministry}.`,
      oneLiner: `Lidera ${input.ministry}.`,
      duties: [{ title: "Dirige", text: "Dirige os serviços." }, { title: "Representa", text: "Representa o País." }],
    };
  };

  it("writes them from the decree once, serves them, and writes again only when the input changes", async () => {
    await seedGovernment();
    asked.length = 0;
    expect(await syncGovernmentRoles(db, { client: client(), writer, pdfText })).toMatchObject({ written: 3, unchanged: 0, failed: 0, warnings: [] });
    // The amended paragraph goes along with its article; secretaries of state aren't written.
    expect(asked.map((a) => a.title)).toEqual(["Primeiro-Ministro", "Ministro de Estado e dos Negócios Estrangeiros", "Ministro da Defesa Nacional"]);
    expect(asked[1]!.article).toContain("Redação alterada (Decreto-Lei n.º 131/2025):\n3 — O Ministro de Estado e dos Negócios Estrangeiros tutela o Camões, I. P.");
    expect(await syncGovernmentRoles(db, { client: client(), writer, pdfText })).toMatchObject({ written: 0, unchanged: 3 });

    const page = (await app.inject({ method: "GET", url: "/api/v2/government" })).json();
    const foreign = page.ministries.find((m: { area: string }) => m.area === "negocios-estrangeiros");
    expect(foreign).toMatchObject({
      summary: "Trata de Negócios Estrangeiros.",
      source: { label: "Decreto-Lei n.º 87-A/2025, artigo 11.º (orgânica do XXV Governo, com as alterações do Decreto-Lei n.º 131/2025)", url: LAW.url },
      aiGenerated: true,
      minister: { name: "Paulo Rangel", summary: "Dirige Negócios Estrangeiros." },
      secretaries: [{ name: "Secretária Exemplo", summary: null }],
    });
    expect(page.ministries.find((m: { area: string }) => m.area === "defesa-nacional").source.label).toBe("Decreto-Lei n.º 87-A/2025, artigo 18.º (orgânica do XXV Governo)");

    const member = (await app.inject({ method: "GET", url: `/api/v2/government/members/${hex(2)}` })).json();
    expect(member.role).toEqual({
      title: "Ministro de Estado e dos Negócios Estrangeiros",
      oneLiner: "Lidera Negócios Estrangeiros.",
      duties: [{ title: "Dirige", text: "Dirige os serviços." }, { title: "Representa", text: "Representa o País." }],
      titleNote: expect.stringMatching(/^Os ministros de Estado vêm em primeiro lugar na lista de ministros/),
      source: { label: expect.stringContaining("artigo 11.º"), url: LAW.url },
      aiGenerated: true,
    });
    expect((await app.inject({ method: "GET", url: `/api/v2/government/members/${hex(3)}` })).json().role).toBeNull();

    // A new title for the post: written again.
    await db.update(governmentPositions).set({ title: "Ministra de Estado e dos Negócios Estrangeiros" }).where(eq(governmentPositions.id, hex(102)));
    expect(await syncGovernmentRoles(db, { client: client(), writer, pdfText })).toMatchObject({ written: 1, unchanged: 2 });
    expect((await db.select().from(governmentPostRoles).where(eq(governmentPostRoles.area, "negocios-estrangeiros")))[0]!.title).toBe("Ministra de Estado e dos Negócios Estrangeiros");
  });

  it("keeps what it has when the Diário da República is down, and a failed answer is tried next run", async () => {
    await seedGovernment();
    const error = await syncGovernmentRoles(db, { client: client("unavailable"), writer, pdfText }).catch((e: unknown) => e);
    expect(isSourceOutage(error)).toBe(true);
    expect(await syncGovernmentRoles(db, { client: client(), writer: async () => null, pdfText })).toMatchObject({ written: 0, failed: 3 });
    expect(await syncGovernmentRoles(db, { client: client(), writer, pdfText })).toMatchObject({ written: 3 });
  });
});

describe("«Na prática»", () => {
  const item = (guid: string, path: string, title: string, date: string) =>
    `<item><title><![CDATA[${title}]]></title><link>https://portugal.gov.pt/pt/gc25/${path}</link><guid isPermaLink="false">${guid}</guid><pubDate>${date}</pubDate><description><![CDATA[Entrada de ${title}]]></description></item>`;
  const FEED = `<?xml version="1.0"?><rss><channel>
    ${item("a", "comunicacao/noticias/governo-aprova-plano", "Governo aprova plano & mais", "Tue, 15 Dec 2026 12:23:00 GMT")}
    ${item("b", "comunicacao/comunicados/isp-reduzido", "ISP reduzido", "Fri, 06 Mar 2026 20:45:00 GMT")}
    ${item("c", "comunicacao/noticias/felicita", "Primeiro-Ministro felicita", "Mon, 30 Nov 2026 22:01:00 GMT")}
    ${item("d", "comunicacao/noticias/defesa-antes", "Defesa antes da troca", "Tue, 10 Feb 2026 10:00:00 GMT")}
    ${item("e", "governo/comunicados-do-conselho-de-ministros/cm", "Comunicado do CM", "Thu, 10 Dec 2026 10:00:00 GMT")}
    ${item("f", "multimedia/videos/x", "Vídeo", "Thu, 10 Dec 2026 10:00:00 GMT")}
    ${item("g", "comunicacao/noticias/sem-data", "Sem data", "Mon, 01 Jan 0001 00:00:00 GMT")}
  </channel></rss>`;
  const newsPage = ({ officials = [] as number[], areas = [] as string[], date = "2026-12-15T12:23:00Z", content = "<p>O Conselho de Ministros aprovou o plano.</p>" }) =>
    `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: {
        pageProps: {
          layoutData: {
            sitecore: {
              route: {
                fields: [
                  { name: "Date", jsonValue: { value: date } },
                  { name: "Content", jsonValue: { value: content } },
                  { name: "Areas", jsonValue: areas.map((name) => ({ id: "x", name })) },
                  { name: "OfficialAssociation", jsonValue: officials.map((n) => ({ id: "pos", name: "x", fields: { Official: { id: dashed(n) } } })) },
                ],
              },
            },
          },
        },
      },
    })}</script></html>`;
  const PAGES: Record<string, string> = {
    "https://portugal.gov.pt/pt/gc25/comunicacao/noticias/governo-aprova-plano": newsPage({ officials: [2, 3, 99] }),
    "https://portugal.gov.pt/pt/gc25/comunicacao/comunicados/isp-reduzido": newsPage({ areas: ["defesa-nacional"], date: "2026-03-06T20:45:00Z" }),
    "https://portugal.gov.pt/pt/gc25/comunicacao/noticias/felicita": newsPage({ officials: [1], content: "<p>Parabéns.</p>" }),
    "https://portugal.gov.pt/pt/gc25/comunicacao/noticias/defesa-antes": newsPage({ areas: ["defesa-nacional"], date: "2026-02-10T10:00:00Z" }),
  };
  const client = { get: async (url: string) => (url === practiceFeedUrl("gc25") ? { status: "ok" as const, body: FEED } : PAGES[url] ? { status: "ok" as const, body: PAGES[url] } : { status: "unavailable" as const, reason: "HTTP 404" }) };
  const writer: PracticeWriter = async ({ title, body }) => (body.includes("Parabéns") ? "" : `O Governo aprova: ${title}.`);

  it("reads the feed's news and communiqués, and who each page names", () => {
    expect(parsePracticeFeed(FEED, "gc25").map((i) => [i.guid, i.kind, i.title])).toEqual([
      ["a", "news", "Governo aprova plano & mais"], ["b", "communique", "ISP reduzido"], ["c", "news", "Primeiro-Ministro felicita"], ["d", "news", "Defesa antes da troca"],
    ]);
    expect(parsePracticePage(PAGES["https://portugal.gov.pt/pt/gc25/comunicacao/noticias/governo-aprova-plano"]!)).toEqual({
      members: [hex(2), hex(3), hex(99)], areas: [], date: new Date("2026-12-15T12:23:00Z"), body: "O Conselho de Ministros aprovou o plano.",
    });
    expect(parsePracticePage("<html></html>")).toBeNull();
  });

  it("ties each item to the members the portal names, or the ministry's minister that day, once", async () => {
    await seedGovernment();
    expect(await syncGovernmentPractice(db, { client, writer })).toMatchObject({ listed: 4, read: 4, stored: 3, unattributed: 1, remaining: 0 });
    const links = await db.select().from(governmentPracticeMembers);
    expect(links.map((l) => [l.guid, l.memberId, l.via]).sort()).toEqual([
      ["a", hex(2), "official"], ["a", hex(3), "official"], // hex(99) isn't one of ours
      ["b", hex(5), "area"], // March 2026: the new minister
      ["d", hex(4), "area"], // February 2026: the one before
    ]);
    expect((await db.select().from(governmentPracticeItems).where(eq(governmentPracticeItems.guid, "c")))[0]).toMatchObject({ text: "Primeiro-Ministro felicita", automatic: false });
    // Each page is read once.
    expect(await syncGovernmentPractice(db, { client, writer })).toMatchObject({ read: 0, stored: 0 });

    const member = (await app.inject({ method: "GET", url: `/api/v2/government/members/${hex(2)}` })).json();
    expect(member.inPractice).toEqual([
      { date: "2026-12-15", text: "O Governo aprova: Governo aprova plano & mais.", url: "https://portugal.gov.pt/pt/gc25/comunicacao/noticias/governo-aprova-plano", sourceLabel: "portugal.gov.pt", aiGenerated: true },
    ]);
    expect((await app.inject({ method: "GET", url: `/api/v2/government/members/${hex(1)}` })).json().inPractice).toEqual([]);
  });

  it("uses the headline without a model, and skips the run when the portal is down", async () => {
    await seedGovernment();
    expect(await syncGovernmentPractice(db, { client, writer: null })).toMatchObject({ stored: 4 });
    expect((await db.select().from(governmentPracticeItems).where(eq(governmentPracticeItems.guid, "c")))[0]).toMatchObject({ text: "Primeiro-Ministro felicita", automatic: false });
    const down = { get: async () => ({ status: "unavailable" as const, reason: "HTTP 503" }) };
    expect(isSourceOutage(await syncGovernmentPractice(db, { client: down, writer }).catch((e: unknown) => e))).toBe(true);
  });
});
