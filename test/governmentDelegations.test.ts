import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app.js";
import { governmentDelegations, governmentMembers, governmentPositions, governmentPostRoles, governments } from "../src/db/schema.js";
import {
  cleanSecretaryText,
  delegatedTitles,
  delegationAddressees,
  delegationSourceLabel,
  DR_SERIE2_FEED,
  parseDelegation,
  parseDelegationFeed,
  revokedNumbers,
  syncGovernmentDelegations,
  syncSecretaryRoles,
  type SecretaryInput,
  type SecretaryText,
} from "../src/government/delegations.js";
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

const hex = (n: number) => n.toString(16).padStart(32, "0");

const item = (title: string, description: string, link: string) =>
  `<item><title>${title}  -  Diário da República n.º 241/2026, Série II de 2026-12-15</title><description type="html"><![CDATA[${description}]]></description><link><![CDATA[${link}]]></link></item>`;
const feed = (...items: string[]) => `<rss version='2.0'><channel><title> Diário do Dia - Série II </title>${items.join("")}</channel></rss>`;

/** A despacho as pdftotext gives it: page furniture, the running head, a word split across lines. */
const act = (label: string, summary: string, body: string, date = "29-07-2025", afterId = "") => `SUPLEMENTO 2.ª série
N.º 144
${date}
FINANÇAS
Gabinete do Ministro de Estado e das Finanças
${label}
Sumário: ${summary}
${body}
1/2
${label}
2 — O presente despacho produz efeitos a 6 de junho de 2025.
29 de julho de 2025. — O Ministro de Estado e das Finanças, Joaquim Miranda Sarmento.
${label}
319372239
2/2${afterId ? `\n${date}\n${label}\n${afterId}` : ""}`;

describe("finding delegations", () => {
  it("keeps the day's delegations in secretaries of state, by a minister or the Prime Minister", () => {
    const xml = feed(
      item("Despacho n.º 9001/2026", "Finanças - Gabinete do Ministro de Estado e das Finanças Delegação de poderes na Secretária de Estado da Administração Pública.", "https://files.diariodarepublica.pt/2s/2026/12/241000000/0000100002.pdf"),
      item("Despacho n.º 9002/2026", "Presidência do Conselho de Ministros - Gabinete do Primeiro-Ministro Delegação de competências no Secretário de Estado para a Digitalização e no Secretário de Estado para a Simplificação.", "https://files.diariodarepublica.pt/2s/2026/12/241000001/0000300004.pdf"),
      item("Despacho n.º 9003/2026", "Saúde - Gabinete da Ministra da Saúde Altera o Despacho n.º 8000/2025, que delega competências na Secretária de Estado da Saúde.", "https://files.diariodarepublica.pt/2s/2026/12/241000000/0000500005.pdf"),
      // A secretary of state's own subdelegation, a minister's other despacho, another kind of act.
      item("Despacho n.º 9004/2026", "Administração Interna - Gabinete do Secretário de Estado Adjunto e da Administração Interna Subdelegação de competências no diretor nacional da Polícia de Segurança Pública.", "https://files.diariodarepublica.pt/2s/2026/12/241000000/0000600006.pdf"),
      item("Despacho n.º 9005/2026", "Economia - Gabinete do Ministro da Economia e da Coesão Territorial Determina a criação de um grupo de trabalho.", "https://files.diariodarepublica.pt/2s/2026/12/241000000/0000700007.pdf"),
      item("Despacho n.º 9006/2026", "Força Aérea - Base Aérea n.º 11 Subdelegação de competências nos chefes de serviço.", "https://files.diariodarepublica.pt/2s/2026/12/241000000/0000800008.pdf"),
      // An amendment that names only the despacho it changes.
      item("Despacho n.º 9008/2026", "Educação, Ciência e Inovação - Gabinete do Ministro da Educação, Ciência e Inovação Procede à alteração do Despacho n.º 10447/2025, publicado no Diário da República, 2.ª série, n.º 170.", "https://files.diariodarepublica.pt/2s/2026/12/241000000/0001000010.pdf"),
      item("Aviso n.º 9007/2026", "Finanças - Gabinete do Ministro de Estado e das Finanças Delegação de poderes na Secretária de Estado da Administração Pública.", "https://files.diariodarepublica.pt/2s/2026/12/241000000/0000900009.pdf"),
    );
    expect(parseDelegationFeed(xml)).toEqual([
      { label: "Despacho n.º 9001/2026", pdf: "https://files.diariodarepublica.pt/2s/2026/12/241000000/0000100002.pdf" },
      { label: "Despacho n.º 9002/2026", pdf: "https://files.diariodarepublica.pt/2s/2026/12/241000001/0000300004.pdf" },
      { label: "Despacho n.º 9003/2026", pdf: "https://files.diariodarepublica.pt/2s/2026/12/241000000/0000500005.pdf" },
      { label: "Despacho n.º 9008/2026", pdf: "https://files.diariodarepublica.pt/2s/2026/12/241000000/0001000010.pdf" },
    ]);
    expect(parseDelegationFeed(feed())).toEqual([]);
  });

  it("cuts the act out of its PDF", () => {
    const raw = act(
      "Despacho n.º 8869-D/2025",
      "Delegação de poderes na Secretária de Estado da Administração Pública do XXV Governo\nConstitucional, Marisa da Luz Bento Garrido Marques Oliveira.",
      "1 — Delego na Secretária de Estado da Administração Pública os poderes relativos à organi-\nzação dos serviços:\na) Direção-Geral da Administração e do Emprego Público (DGAEP);",
      "29-07-2025",
      "3 — O presente despacho revoga o Despacho n.º 9100/2025.",
    );
    expect(parseDelegation(raw, "Despacho n.º 8869-D/2025")).toEqual({
      publishedOn: "2025-07-29",
      summary: "Delegação de poderes na Secretária de Estado da Administração Pública do XXV Governo Constitucional, Marisa da Luz Bento Garrido Marques Oliveira.",
      body: [
        "1 — Delego na Secretária de Estado da Administração Pública os poderes relativos à organização dos serviços:",
        "a) Direção-Geral da Administração e do Emprego Público (DGAEP);",
        "2 — O presente despacho produz efeitos a 6 de junho de 2025.",
        "29 de julho de 2025. — O Ministro de Estado e das Finanças, Joaquim Miranda Sarmento.",
        // pdftotext put it after the act's ID.
        "3 — O presente despacho revoga o Despacho n.º 9100/2025.",
      ].join("\n"),
    });
    expect(parseDelegation(raw, "Despacho n.º 1/2025")).toBeNull();
  });

  it("tells which posts a despacho delegates in", () => {
    const titles = ["Secretário de Estado da Presidência", "Secretário de Estado da Presidência do Conselho de Ministros", "Secretária de Estado Adjunta e da Juventude e da Igualdade", "Secretário de Estado para a Digitalização", "Secretário de Estado para a Simplificação"];
    // The longer title isn't also the shorter one.
    expect(delegatedTitles("Delegação de competências no Secretário de Estado da Presidência do Conselho de Ministros.", "", titles)).toEqual(["Secretário de Estado da Presidência do Conselho de Ministros"]);
    expect(delegatedTitles("Delegação de competências no Secretário de Estado da Presidência, João Valle e Azevedo.", "", titles)).toEqual(["Secretário de Estado da Presidência"]);
    // Two at once; "Adjunta" in the feminine.
    expect(delegatedTitles("Delegação no Secretário de Estado para a Digitalização e no Secretário de Estado para a Simplificação.", "", titles).sort()).toEqual(["Secretário de Estado para a Digitalização", "Secretário de Estado para a Simplificação"]);
    expect(delegatedTitles("Delegação de competências na secretária de Estado adjunta e da juventude e da igualdade.", "", titles)).toEqual(["Secretária de Estado Adjunta e da Juventude e da Igualdade"]);
    // A summary that names no post: the "Delego…" in the text; a post only mentioned doesn't count.
    expect(
      delegatedTitles("Delegação de competências.", "Em articulação com o Secretário de Estado da Presidência:\n1 — Delego no Secretário de Estado para a Simplificação os poderes seguintes.", titles),
    ).toEqual(["Secretário de Estado para a Simplificação"]);
    // As some despachos write the titles: "Adjunto da…" for "Adjunto e da…", "do Estado".
    const defence = ["Secretário de Estado Adjunto e da Política da Defesa Nacional", "Secretário de Estado do Turismo, Comércio e Serviços"];
    expect(delegatedTitles("Delegação de poderes no Secretário de Estado Adjunto da Política da Defesa Nacional, Nuno Pinheiro Torres.", "", defence)).toEqual([defence[0]]);
    expect(delegatedTitles("Delega no Secretário do Estado do Turismo, Comércio e Serviços, Pedro Machado.", "", defence)).toEqual([defence[1]]);
    expect(delegationSourceLabel(["Despacho n.º 1/2025"])).toBe("Despacho n.º 1/2025");
    expect(delegationSourceLabel(["Despacho n.º 1/2025", "Despacho n.º 2/2026"])).toBe("Despacho n.º 1/2025 e Despacho n.º 2/2026");
    expect(delegationSourceLabel(["Despacho n.º 1/2025", "Despacho n.º 2/2026", "Despacho n.º 3/2026"])).toBe("Despacho n.º 1/2025, Despacho n.º 2/2026 e Despacho n.º 3/2026");
  });

  it("gives an amendment the posts of the despachos it cites", () => {
    const titles = ["Secretário de Estado Adjunto e da Educação", "Secretária de Estado da Administração Escolar", "Secretário de Estado da Economia"];
    const d = (n: number, label: string, summary: string) => ({ pdfUrl: `https://files.diariodarepublica.pt/2s/${n}.pdf`, label, summary, body: "" });
    const addressees = delegationAddressees(
      [
        d(1, "Despacho n.º 10446/2025", "Delegação de poderes na Secretária de Estado da Administração Escolar."),
        d(2, "Despacho n.º 10447/2025", "Delegação de poderes no Secretário de Estado Adjunto e da Educação."),
        d(3, "Despacho n.º 2647/2026", "Procede à alteração do Despacho n.º 10446/2025, publicado no Diário da República."),
        d(4, "Despacho n.º 8348/2026", "Procede à segunda alteração do Despacho n.º 10446/2025, alterado pelo Despacho n.º 2647/2026."),
        d(5, "Despacho n.º 9000/2026", "Altera os Despachos n.os 10446/2025 e 10447/2025."),
        d(6, "Despacho n.º 9100/2026", "Altera o Despacho n.º 1234/2025, que cria um grupo de trabalho."),
      ],
      titles,
    );
    expect([...addressees.values()].map((s) => [...s].sort())).toEqual([
      ["Secretária de Estado da Administração Escolar"],
      ["Secretário de Estado Adjunto e da Educação"],
      ["Secretária de Estado da Administração Escolar"],
      ["Secretária de Estado da Administração Escolar"],
      ["Secretária de Estado da Administração Escolar", "Secretário de Estado Adjunto e da Educação"],
      [],
    ]);
  });

  it("leaves out despachos revoked outright, not ones with a paragraph revoked", () => {
    expect([
      ...revokedNumbers([
        { body: "6 — O presente despacho revoga o Despacho n.º 9578/2025, publicado no Diário da República." },
        { body: "3 — O presente despacho revoga o\nDespacho n.º 10900/2025, de 16 de setembro." },
        { body: "2 — É revogada a alínea a) do n.º 1 do Despacho n.º 9526/2025." },
      ]),
    ]).toEqual(["9578/2025", "10900/2025"]);
  });

  it("checks the model's answer", () => {
    const good = { memberSummary: "Trata dos trabalhadores do Estado.", oneLiner: "Gere a Administração Pública.", duties: [{ title: "Tutela a ADSE", text: "Supervisiona a ADSE." }, { title: "Negoceia salários", text: "Conduz a negociação coletiva." }] };
    expect(cleanSecretaryText(good)).toEqual(good);
    expect(cleanSecretaryText({ ...good, duties: good.duties.slice(0, 1) })).toBeNull();
    expect(cleanSecretaryText({ ...good, memberSummary: "x".repeat(200) })).toBeNull();
    expect(cleanSecretaryText(null)).toBeNull();
  });
});

const POST_AP = "https://portugal.gov.pt/pt/gc25/area-de-governo/financas/secretarios-de-estado/administracao-publica";
const POST_MAI = "https://portugal.gov.pt/pt/gc25/area-de-governo/administracao-interna/secretarios-de-estado/administracao-interna";
const POST_FISCAL = "https://portugal.gov.pt/pt/gc25/area-de-governo/financas/secretarios-de-estado/assuntos-fiscais";

const seedGovernment = async () => {
  await db.insert(governments).values({ code: "gc25", name: "XXV Governo Constitucional", startDate: "2025-06-05" });
  await db.insert(governmentMembers).values([
    { id: hex(1), name: "Marisa Garrido" },
    { id: hex(2), name: "Telmo Correia" },
    { id: hex(3), name: "Cláudia Reis Duarte" },
    { id: hex(4), name: "Antigo Secretário" },
  ]);
  const post = (id: number, memberId: number, title: string, area: string, areaName: string, url: string, startDate: string, endDate: string | null = null) => ({
    id: hex(100 + id), memberId: hex(memberId), government: "gc25", kind: "secretary_of_state" as const, title, area, areaName, areaRank: 1, rank: id, startDate, endDate, url,
  });
  await db.insert(governmentPositions).values([
    post(1, 1, "Secretária de Estado da Administração Pública", "financas", "Finanças", POST_AP, "2025-06-05"),
    post(2, 4, "Secretário de Estado da Administração Interna", "administracao-interna", "Administração Interna", POST_MAI, "2025-06-05", "2026-02-22"),
    post(3, 2, "Secretário de Estado da Administração Interna", "administracao-interna", "Administração Interna", POST_MAI, "2026-02-23"),
    post(4, 3, "Secretária de Estado dos Assuntos Fiscais", "financas", "Finanças", POST_FISCAL, "2025-06-05"),
  ]);
};

const PDF = {
  ap: "https://files.diariodarepublica.pt/2s/2025/07/144000001/0001400017.pdf",
  maiOld: "https://files.diariodarepublica.pt/2s/2025/07/150000000/0001000011.pdf",
  maiNew: "https://files.diariodarepublica.pt/2s/2026/03/050000000/0002000021.pdf",
  apAmend: "https://files.diariodarepublica.pt/2s/2026/01/020000000/0003000030.pdf",
};
const TEXTS: Record<string, string> = {
  [PDF.ap]: act("Despacho n.º 8869-D/2025", "Delegação de poderes na Secretária de Estado da Administração Pública.", "1 — Delego na Secretária de Estado da Administração Pública os poderes relativos à ADSE."),
  [PDF.maiOld]: act("Despacho n.º 9100/2025", "Delegação de competências no Secretário de Estado da Administração Interna.", "1 — Delego no Secretário de Estado da Administração Interna os poderes relativos à PSP.", "30-07-2025"),
  [PDF.maiNew]: act("Despacho n.º 3000/2026", "Delegação de competências no Secretário de Estado da Administração Interna, Telmo Correia.", "1 — Delego no Secretário de Estado da Administração Interna os poderes relativos à GNR.", "10-03-2026"),
  [PDF.apAmend]: act("Despacho n.º 120/2026", "Altera o Despacho n.º 8869-D/2025, que delega poderes na Secretária de Estado da Administração Pública.", "1 — O n.º 1 passa a incluir a ESPAP.", "05-01-2026"),
};
const KNOWN = {
  gc25: [
    { label: "Despacho n.º 8869-D/2025", pdf: PDF.ap, url: "https://diariodarepublica.pt/dr/detalhe/despacho/8869-d-2025-1" },
    { label: "Despacho n.º 9100/2025", pdf: PDF.maiOld },
    { label: "Despacho n.º 3000/2026", pdf: PDF.maiNew },
  ],
};
const pdfText = async (bytes: Uint8Array) => TEXTS[new TextDecoder().decode(bytes).slice(4)] ?? "";
const client = ({ feedXml = feed(), down = false }: { feedXml?: string; down?: boolean } = {}) => ({
  get: async (url: string) => (down || url !== DR_SERIE2_FEED ? { status: "unavailable" as const, reason: "HTTP 503" } : { status: "ok" as const, body: feedXml }),
  getBytes: async (url: string) =>
    down ? { status: "unavailable" as const, reason: "HTTP 503" } : { status: "ok" as const, bytes: new TextEncoder().encode(`%PDF${url}`), contentType: "application/pdf" },
});

describe("what secretaries of state do", () => {
  const asked: SecretaryInput[] = [];
  const writer = async (input: SecretaryInput): Promise<SecretaryText> => {
    asked.push(input);
    return {
      memberSummary: `Trata de ${input.despachos.map((d) => d.body.match(/relativos à (\w+)/)?.[1]).join(" e ")}.`,
      oneLiner: `Exerce os poderes delegados em ${input.title}.`,
      duties: [{ title: "Tutela organismos", text: "Tutela os organismos indicados." }, { title: "Decide despesas", text: "Autoriza despesas." }],
    };
  };

  it("reads each despacho once, writes from the ones that delegate in the post, and shows them", async () => {
    await seedGovernment();
    asked.length = 0;
    expect(await syncGovernmentDelegations(db, { client: client(), pdfText, known: KNOWN })).toMatchObject({ found: 3, read: 3, warnings: [] });
    // Already read: not fetched again.
    expect(await syncGovernmentDelegations(db, { client: client(), pdfText, known: KNOWN })).toMatchObject({ found: 3, read: 0 });

    const first = await syncSecretaryRoles(db, { writer });
    expect(first).toMatchObject({ written: 2, unchanged: 0, failed: 0, missing: ["Secretária de Estado dos Assuntos Fiscais"] });
    expect(first.warnings).toEqual(["No delegation found yet for: Secretária de Estado dos Assuntos Fiscais"]);
    // The current holder's despacho only, not the one to whoever held the post before.
    const mai = asked.find((a) => a.title === "Secretário de Estado da Administração Interna")!;
    expect(mai.despachos.map((d) => d.label)).toEqual(["Despacho n.º 3000/2026"]);
    expect(mai.ministry).toBe("Administração Interna");

    const member = (await (await app.inject({ method: "GET", url: `/api/v2/government/members/${hex(1)}` })).json()) as { role: unknown };
    expect(member.role).toEqual({
      title: "Secretária de Estado da Administração Pública",
      oneLiner: "Exerce os poderes delegados em Secretária de Estado da Administração Pública.",
      duties: [{ title: "Tutela organismos", text: "Tutela os organismos indicados." }, { title: "Decide despesas", text: "Autoriza despesas." }],
      titleNote: null,
      source: { label: "Despacho n.º 8869-D/2025", url: "https://diariodarepublica.pt/dr/detalhe/despacho/8869-d-2025-1" },
      aiGenerated: true,
    });
    const fiscal = (await (await app.inject({ method: "GET", url: `/api/v2/government/members/${hex(3)}` })).json()) as { role: unknown };
    expect(fiscal.role).toBeNull();
    const list = (await (await app.inject({ method: "GET", url: "/api/v2/government" })).json()) as { ministries: { area: string; secretaries: { id: string; summary: string | null }[] }[] };
    const secretaries = list.ministries.flatMap((m) => m.secretaries);
    expect(secretaries.find((s) => s.id === hex(1))?.summary).toBe("Trata de ADSE.");
    expect(secretaries.find((s) => s.id === hex(3))?.summary).toBeNull();

    // Nothing changed: nothing written again.
    expect(await syncSecretaryRoles(db, { writer })).toMatchObject({ written: 0, unchanged: 2 });

    // An amendment in the day's feed: read, and the post written again from both, linked to the first.
    const amended = feed(item("Despacho n.º 120/2026", "Finanças - Gabinete do Ministro de Estado e das Finanças Altera o Despacho n.º 8869-D/2025, que delega poderes na Secretária de Estado da Administração Pública.", PDF.apAmend));
    expect(await syncGovernmentDelegations(db, { client: client({ feedXml: amended }), pdfText, known: KNOWN })).toMatchObject({ found: 4, read: 1 });
    expect(await syncSecretaryRoles(db, { writer })).toMatchObject({ written: 1, unchanged: 1 });
    const [role] = await db.select().from(governmentPostRoles).where(eq(governmentPostRoles.postUrl, POST_AP));
    expect(role).toMatchObject({ sourceLabel: "Despacho n.º 8869-D/2025 e Despacho n.º 120/2026", sourceUrl: "https://diariodarepublica.pt/dr/detalhe/despacho/8869-d-2025-1", titleNote: null });
  });

  it("is an outage when the Diário da República can't be reached, and keeps what it has", async () => {
    await seedGovernment();
    const error = await syncGovernmentDelegations(db, { client: client({ down: true }), pdfText, known: KNOWN }).catch((e: unknown) => e);
    expect(isSourceOutage(error)).toBe(true);
    expect(await db.select().from(governmentDelegations)).toEqual([]);
    // A despacho the PDF doesn't hold isn't stored (tried again next run); a failed text isn't written.
    const result = await syncGovernmentDelegations(db, { client: client(), pdfText, known: { gc25: [...KNOWN.gc25, { label: "Despacho n.º 1/2025", pdf: PDF.apAmend }] } });
    expect(result).toMatchObject({ read: 3 });
    expect(result.warnings).toEqual([`Despacho n.º 1/2025: not found in ${PDF.apAmend}`]);
    expect(await syncSecretaryRoles(db, { writer: async () => null })).toMatchObject({ written: 0, failed: 2 });
    expect(await db.select().from(governmentPostRoles)).toEqual([]);
  });
});
