import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import type { ElectionDef } from "../src/elections/catalog.js";
import { importElection, type ElectionSource } from "../src/elections/import.js";
import { dicofreOf, levelOf, maiUrls, parseResults, partiesInList } from "../src/elections/mai.js";
import { parseV3Election, parseV3Options, placeNameKey, v3Urls } from "../src/elections/maiV3.js";
import { importMayors } from "../src/elections/mayors.js";
import { ARCHIVE, importArchive, importHistoricLegislativas } from "../src/elections/archive/index.js";
import { HISTORIC_LEGISLATIVAS } from "../src/elections/historic.js";
import { candidatesUrl, importCandidates, looselySame, parseCandidates, properName } from "../src/elections/candidates.js";
import { deputies, folded, parties } from "../src/db/schema.js";
import { eq, sql, type SQL } from "drizzle-orm";
import { createTestDb, resetDb } from "./helpers.js";

const results = (voters: number, lists: [string, number, number | null][], totalMandates = 0) => ({
  currentResults: {
    numberVoters: voters,
    subscribedVoters: voters * 2,
    percentageVoters: 50,
    blankVotes: 10,
    nullVotes: 5,
    totalMandates,
    resultsParty: lists.map(([acronym, votes, mandates]) => ({
      acronym, votes, mandates, percentage: (votes / voters) * 100, validVotesPercentage: (votes / (voters - 15)) * 100, presidents: null,
    })),
  },
});

const LEGISLATIVAS: ElectionDef = {
  id: "legislativas-2025", type: "legislativas", name: "Legislativas 2025", date: "2025-05-18",
  site: "legislativas2025", platform: "new", organs: ["AR"],
};
const AUTARQUICAS: ElectionDef = {
  id: "autarquicas-2017", type: "autarquicas", name: "Autárquicas 2017", date: "2017-10-01",
  site: "autarquicas2017", platform: "old", organs: ["CM", "AF"],
};

/** A tiny country: one district with one municipality of two parishes, plus abroad. */
const siteFor = (election: ElectionDef): Record<string, unknown> => {
  const u = maiUrls(election);
  const files: Record<string, unknown> = {};
  for (const organ of election.organs) {
    if (election.type === "legislativas") {
      files[u.results("GLOBAL-990000", organ)] = results(1000, [["PPD/PSD.CDS-PP", 500, 2], ["PS", 300, 1], ["B.E.", 185, 0]], 3);
      files[u.results("FOREIGN-600000", organ)] = results(100, [["PS", 60, 0], ["PPD/PSD.CDS-PP", 25, 0]]);
    }
    files[u.results("LOCAL-500000", organ)] = results(900, [["PPD/PSD.CDS-PP", 475, 2], ["PS", 240, 1], ["B.E.", 170, 0]]);
    files[u.results("LOCAL-010000", organ)] = results(900, [["PPD/PSD.CDS-PP", 475, 2], ["PS", 240, 1], ["B.E.", 170, 0]], 3);
    files[u.results("LOCAL-010100", organ)] = results(900, [["PS", 480, null], ["PPD/PSD.CDS-PP", 405, null]]);
    files[u.results("LOCAL-010103", organ)] = results(400, [["PS", 300, null], ["PPD/PSD.CDS-PP", 85, null]]);
    files[u.results("LOCAL-010121", organ)] = results(500, [["PPD/PSD.CDS-PP", 320, null], ["PS", 165, null]]);
    files[u.lists(organ)] = [
      { acronym: "PPD/PSD.CDS-PP", name: "AD - COLIGAÇÃO PSD/CDS", coalition: true, groupOfCitizens: false },
      { acronym: "PS", name: "Partido Socialista", coalition: false, groupOfCitizens: false },
      { acronym: "B.E.", name: "Bloco de Esquerda", coalition: false, groupOfCitizens: false },
    ];
  }
  files[u.children("LOCAL-500000")] = [{ name: "Aveiro", territoryKey: "LOCAL-010000" }];
  files[u.children("LOCAL-010000")] = [{ name: "Águeda", territoryKey: "LOCAL-010100" }];
  files[u.children("LOCAL-010100")] = [
    { name: "Barrô", territoryKey: "LOCAL-010121" },
    { name: "Aguada de Cima", territoryKey: "LOCAL-010103" },
  ];
  files[u.children("FOREIGN-600000")] = [];
  return files;
};

const sourceFor = (files: Record<string, unknown>) => {
  const requested: string[] = [];
  const source: ElectionSource = {
    get: async (url) => {
      requested.push(url);
      return url in files ? { status: "ok", body: JSON.stringify(files[url]) } : { status: "blocked", reason: "HTTP 404" };
    },
  };
  return { source, requested };
};

describe("results files", () => {
  it("parses turnout and lists, and rejects files with no count", () => {
    const parsed = parseResults(results(1000, [["PS", 300, 1]], 3))!;
    expect(parsed.turnout).toEqual({ registered: 2000, voters: 1000, turnoutPct: 50, blank: 10, null: 5, totalMandates: 3 });
    expect(parsed.lists[0]).toMatchObject({ list: "PS", votes: 300, mandates: 1 });
    expect(parseResults({ currentResults: {} })).toBeNull();
    expect(parseResults("Not found")).toBeNull();
  });

  it("reads the newest platform's shape and works out the share of valid votes", () => {
    const parsed = parseResults({
      data: {
        currentResults: {
          totalVoters: 1000, subscribedVoters: 2000, percentageVoters: 50, blankVotes: 60, nullVotes: 40, totalMandates: 7,
          resultsParty: [{ id: 1758, acronym: "PS", votes: 450, percentage: 45, mandates: 4, presidents: 1 }],
        },
      },
    })!;
    expect(parsed.turnout.voters).toBe(1000);
    expect(parsed.lists[0]).toMatchObject({ list: "PS", optionId: 1758, pct: 45, validPct: 50, presidents: 1 });
  });

  it("matches place names across elections", () => {
    expect(placeNameKey("Belazaima do Chão, Castanheira do Vouga e Agadão")).toBe("belazaima do chao castanheira do vouga e agadao");
    expect(placeNameKey("ÁGUEDA")).toBe(placeNameKey("Águeda"));
    expect(placeNameKey("Lagoa (R.A.A)")).toBe("lagoa");
    expect(placeNameKey("Calheta (R.A.M.)")).toBe(placeNameKey("Calheta"));
  });

  it("finds the global, national and abroad territories on the newest platform", () => {
    const organs = [{ id: 3, key: "PR" }];
    expect(
      parseV3Election({
        data: {
          organs,
          mainTerritories: [{ id: 65609, typeId: 200 }, { id: 65611, typeId: 201 }, { id: 65608, typeId: 10 }],
        },
      }),
    ).toEqual({ organs, topTerritory: 65611, abroad: 65609, global: 65608 });
    // Autárquicas: Portugal only.
    expect(parseV3Election({ data: { organs, mainTerritories: [{ id: 1, typeId: 201 }] } })).toMatchObject({ topTerritory: 1, abroad: null, global: null });
  });

  it("uses the acronym for lists named \"-\"", () => {
    const options = parseV3Options({ data: [{ id: 1, typeId: 3, name: "AFE", description: "-" }, { id: 2, typeId: 1, name: "PS", description: "Partido Socialista" }] });
    expect(options.get(1)?.name).toBe("AFE");
    expect(options.get(2)?.name).toBe("Partido Socialista");
  });

  it("knows our parties in ballot lists, including coalitions", () => {
    expect(partiesInList("PPD/PSD.CDS-PP")).toEqual(["psd", "cds-pp"]);
    expect(partiesInList("PPD/PSD.CDS-PP.PPM")).toEqual(["psd", "cds-pp", "ppm"]);
    expect(partiesInList("B.E.")).toEqual(["be"]);
    expect(partiesInList("R.I.R.")).toEqual(["rir"]);
    expect(partiesInList("PCP-PEV")).toEqual(["pcp", "pev"]);
    expect(partiesInList("CH")).toEqual(["chega"]);
    expect(partiesInList("ADN")).toEqual(["adn"]);
    expect(partiesInList("PS.L")).toEqual(["ps", "livre"]);
    expect(partiesInList("P.N.R.")).toEqual([]);
    expect(partiesInList("Marcelo Rebelo de Sousa")).toEqual([]);
  });

  it("reads levels and DICOFRE codes from keys", () => {
    expect(["GLOBAL-990000", "LOCAL-500000", "FOREIGN-800000", "LOCAL-400000", "LOCAL-010100", "LOCAL-010121"].map(levelOf)).toEqual([
      "global", "national", "foreign", "district", "municipality", "parish",
    ]);
    expect(["LOCAL-010000", "LOCAL-010100", "LOCAL-010121", "GLOBAL-990000"].map(dicofreOf)).toEqual(["01", "0101", "010121", null]);
  });

  it("builds file names for both platforms", () => {
    expect(maiUrls(LEGISLATIVAS).results("LOCAL-010000", "AR")).toBe(
      "https://www.eleicoes.mai.gov.pt/legislativas2025/assets/static/territory-results/territory-results-LOCAL-010000-AR.json",
    );
    expect(maiUrls(AUTARQUICAS).results("LOCAL-010100", "CM")).toBe(
      "https://www.eleicoes.mai.gov.pt/autarquicas2017/static-data/territory-results/TERRITORY-RESULTS-LOCAL-010100-CM.json",
    );
  });
});

const { db, pool } = createTestDb();
const app = await buildApp({ db, corsOrigins: [], verifyRecaptcha: async () => true });

beforeEach(async () => {
  await resetDb(db);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

const get = async (url: string) => {
  const response = await app.inject({ method: "GET", url: `/api/v2${url}` });
  return { status: response.statusCode, body: response.json() };
};

describe("importElection", () => {
  it("imports down to municipalities, skips what's stored, and goes to parishes for juntas", async () => {
    const { source, requested } = sourceFor(siteFor(LEGISLATIVAS));
    expect(await importElection(db, source, LEGISLATIVAS)).toEqual({ places: 5, skipped: 0, missing: 0, lists: 3, unmatched: 0 });
    expect(requested.some((u) => u.includes("LOCAL-010103"))).toBe(false); // No parishes for AR by default.

    const again = sourceFor(siteFor(LEGISLATIVAS));
    expect(await importElection(db, again.source, LEGISLATIVAS)).toMatchObject({ places: 0, skipped: 5 });
    expect(again.requested.some((u) => u.includes("territory-results"))).toBe(false);

    const autarquicas = sourceFor(siteFor(AUTARQUICAS));
    // No global total: starts at the national level. CM stops at municipalities, AF reaches parishes.
    expect(await importElection(db, autarquicas.source, AUTARQUICAS)).toMatchObject({ places: 3 + 5, missing: 2 });
  });
});

const AUTARQUICAS_2025: ElectionDef = {
  id: "autarquicas-2025", type: "autarquicas", name: "Autárquicas 2025", date: "2025-10-12",
  site: "autarquicas2025", platform: "v3", organs: ["CM", "AF"],
};

/** The newest platform: numeric ids, no codes. Águeda now has a parish restored in 2025. */
const v3SiteFiles = () => {
  const u = v3Urls(AUTARQUICAS_2025);
  const res = (voters: number, lists: [number, string, number][]) => ({
    data: {
      currentResults: {
        totalVoters: voters, subscribedVoters: voters * 2, percentageVoters: 50, blankVotes: 0, nullVotes: 0, totalMandates: 0,
        resultsParty: lists.map(([id, acronym, votes]) => ({ id, acronym, votes, percentage: (votes / voters) * 100, mandates: null, presidents: null })),
      },
    },
  });
  const files: Record<string, unknown> = {
    [u.settings]: { electionId: 1 },
    [u.election(1)]: {
      data: { mainTerritories: [{ id: 1, description: "PORTUGAL" }], organs: [{ id: 4, key: "CM" }, { id: 6, key: "AF" }] },
    },
    [u.options(1)]: {
      data: [
        { id: 10, typeId: 1, name: "PS", description: "Partido Socialista" },
        { id: 20, typeId: 2, name: "PPD/PSD.CDS-PP", description: "Viva Águeda" },
        { id: 21, typeId: 2, name: "PPD/PSD.CDS-PP", description: "AD Aveiro" },
        { id: 30, typeId: 3, name: "MBV", description: "Movimento Borralha Viva" },
      ],
    },
    [u.children(1, 1)]: { data: [{ id: 2, parentId: 1, typeId: 5, descriptionShort: "Aveiro" }] },
    [u.children(1, 2)]: { data: [{ id: 3, parentId: 2, typeId: 6, descriptionShort: "ÁGUEDA" }] },
    [u.children(1, 3)]: {
      data: [
        { id: 4, parentId: 3, typeId: 7, descriptionShort: "Aguada de Cima" },
        { id: 5, parentId: 3, typeId: 7, descriptionShort: "Barrô" },
        { id: 99, parentId: 3, typeId: 7, descriptionShort: "Borralha" },
      ],
    },
  };
  for (const organ of [4, 6]) {
    for (const t of [1, 2, 3]) files[u.results(1, t, organ)] = res(900, [[20, "PPD/PSD.CDS-PP", 500], [10, "PS", 400]]);
  }
  files[u.results(1, 4, 6)] = res(300, [[10, "PS", 200], [20, "PPD/PSD.CDS-PP", 100]]);
  files[u.results(1, 5, 6)] = res(500, [[20, "PPD/PSD.CDS-PP", 300], [10, "PS", 200]]);
  files[u.results(1, 99, 6)] = res(100, [[30, "MBV", 60], [10, "PS", 40]]);
  // Heads of the câmara lists in the district; the winner is "President".
  files[u.mayors(1, 2, 1)] = {
    data: {
      territories: [
        {
          id: 2, description: "Aveiro", territoryType: 5,
          territories: [
            {
              id: 3, description: "Águeda", territoryType: 6,
              votingOptions: [
                { votingOption: { id: 20, name: "PPD/PSD.CDS-PP" }, candidates: [{ position: 1, name: "Ana Exemplo", type: "Efetivo", state: "President" }] },
                { votingOption: { id: 10, name: "PS" }, candidates: [{ position: 1, name: "Rui Exemplo", type: "Efetivo", state: "NA" }] },
              ],
            },
            { id: 77, description: "Nenhures", territoryType: 6, votingOptions: [{ votingOption: { id: 10, name: "PS" }, candidates: [{ position: 1, name: "X", type: "Efetivo", state: "President" }] }] },
          ],
        },
      ],
      page: 1,
      numberOfPages: 1,
    },
  };
  return files;
};

describe("importElection on the newest platform", () => {
  it("refuses to guess places when the previous autárquicas aren't there to match against", async () => {
    await expect(importElection(db, sourceFor(v3SiteFiles()).source, AUTARQUICAS_2025)).rejects.toThrow(/previous autárquicas/);
  });

  it("matches places by name to earlier elections, and keys new parishes by the site's id", async () => {
    await importElection(db, sourceFor(siteFor(AUTARQUICAS)).source, AUTARQUICAS);
    const stats = await importElection(db, sourceFor(v3SiteFiles()).source, AUTARQUICAS_2025);
    expect(stats).toMatchObject({ places: 3 + 6, missing: 0, lists: 3, unmatched: 1 });

    const town = await get("/elections/autarquicas-2025/places/LOCAL-010100?organ=AF");
    expect(town.status).toBe(200);
    expect(town.body.breadcrumb.map((p: { key: string }) => p.key)).toEqual(["LOCAL-500000", "LOCAL-010000"]);
    // The coalition's local name, not one of its many others.
    expect(town.body.lists[0]).toMatchObject({ list: "PPD/PSD.CDS-PP", name: "Viva Águeda", partySlugs: ["psd", "cds-pp"], validPct: 55.56 });
    expect(town.body.lists[1]).toMatchObject({ list: "PS", name: "Partido Socialista" });
    expect(town.body.children.map((c: { key: string; dicofre: string | null; winner: { list: string } }) => [c.key, c.dicofre, c.winner.list])).toEqual([
      ["LOCAL-010103", "010103", "PS"],
      ["LOCAL-010121", "010121", "PPD/PSD.CDS-PP"],
      ["AUTARQUICAS2025-99", null, "MBV"],
    ]);

    const restored = await get("/places/AUTARQUICAS2025-99");
    expect(restored.body).toMatchObject({ name: "Borralha", level: "parish", dicofre: null, parent: { key: "LOCAL-010100" } });

    // Re-running matches the restored parish to the key it got the first time.
    expect(await importElection(db, sourceFor(v3SiteFiles()).source, AUTARQUICAS_2025)).toMatchObject({ places: 0, skipped: 9 });
  });

  it("imports mayors and shows them on place pages", async () => {
    await importElection(db, sourceFor(siteFor(AUTARQUICAS)).source, AUTARQUICAS);
    await importElection(db, sourceFor(v3SiteFiles()).source, AUTARQUICAS_2025);
    expect(await importMayors(db, sourceFor(v3SiteFiles()).source, AUTARQUICAS_2025)).toEqual({
      municipalities: 1, candidates: 2, mayors: 1, unmatched: ["Nenhures (Aveiro)"],
    });

    const mayor = { id: "ana-exemplo-agueda", name: "Ana Exemplo", list: "PPD/PSD.CDS-PP", label: "Viva Águeda", parties: ["psd", "cds-pp"], election: "autarquicas-2025" };
    const town = await get("/places/LOCAL-010100");
    expect(town.body).toMatchObject({
      key: "LOCAL-010100", name: "ÁGUEDA", level: "municipality", parent: { key: "LOCAL-010000", name: "Aveiro" }, mayor,
      contracts: null, // until the contracts import job stores its totals
    });
    expect(town.body.elections[0]).toMatchObject({ election: "autarquicas-2025", winner: { list: "PPD/PSD.CDS-PP", label: "Viva Águeda" } });
    expect(town.body.deputies.circle).toMatchObject({ key: "LOCAL-010000", name: "Aveiro" });

    const map = await get("/places?level=municipality&parent=LOCAL-010000");
    expect(map.body.items).toEqual([expect.objectContaining({ key: "LOCAL-010100", mayor })]);
    expect((await get("/places/LOCAL-010000")).body.mayor).toBeNull();

    const candidates = await get("/elections/autarquicas-2025/candidates?place=LOCAL-010100");
    expect(candidates.status).toBe(200);

    // A district's file failing to download changes nothing, rather than deleting its mayors.
    const broken = v3SiteFiles();
    delete broken[v3Urls(AUTARQUICAS_2025).mayors(1, 2, 1)];
    await expect(importMayors(db, sourceFor(broken).source, AUTARQUICAS_2025)).rejects.toThrow(/nothing was changed/);
    expect((await get("/places/LOCAL-010100")).body.mayor).toEqual(mayor);
  });

  it("serves a second round by its id", async () => {
    expect((await get("/elections/presidenciais-2026-2a-volta")).status).not.toBe(400);
    expect((await get("/elections/presidenciais-2026-2a-volta/candidates")).status).not.toBe(400);
  });
});

describe("candidate lists", () => {
  it("parses a círculo's lists", () => {
    const parsed = parseCandidates({
      numberOfPages: 1,
      electionCandidates: [{
        territoryKey: "LOCAL-010000", territoryName: "Aveiro",
        candidates: [{ party: "PS", mandates: 1, effectiveCandidates: ["ANA SILVA", "RUI COSTA"], alternateCandidates: ["EVA REIS"] }],
      }],
    });
    expect(parsed).toEqual({
      pages: 1,
      circles: [{ territoryKey: "LOCAL-010000", territoryName: "Aveiro", lists: [{ list: "PS", seats: 1, effective: ["ANA SILVA", "RUI COSTA"], alternates: ["EVA REIS"] }] }],
    });
    expect(parseCandidates("nope")).toEqual({ pages: 1, circles: [] });
  });

  it("names files the way the site does", () => {
    expect(candidatesUrl(LEGISLATIVAS, "LOCAL-010000", 1)).toBe(
      "https://www.eleicoes.mai.gov.pt/legislativas2025/assets/static/candidates/parties-candidates-AR-LOCAL-010000-1-false.json",
    );
    expect(candidatesUrl({ ...LEGISLATIVAS, site: "europeias2024", organs: ["PE"] }, null, 2)).toBe(
      "https://www.eleicoes.mai.gov.pt/europeias2024/assets/static/candidates/parties-candidates-PE-2-false.json",
    );
  });

  it("compares names loosely, but not too loosely", () => {
    expect(looselySame("MARIANA MORTÁGUA", "Mariana Rodrigues Mortágua")).toBe(true);
    expect(looselySame("PAULO ALEXANDRE DE SOUSA NEVES", "Paulo Alexandre Sousa Neves")).toBe(true);
    expect(looselySame("VANESSA CLAÚDIA NOGUEIRA ROSA BARATA", "Vanessa Cláudia Nogueira da Rosa Pereira Barata")).toBe(true);
    expect(looselySame("BRUNO MANUEL PEDROSA VENTURA", "Bruno Miguel Pedrosa Ventura")).toBe(false);
    expect(looselySame("IDALINA MARIA MOREIRA COSTA", "Idalina Maria Moreira Durães")).toBe(false);
    expect(looselySame("MARIANA", "Mariana Mortágua")).toBe(false);
  });

  it("writes names in proper case", () => {
    expect(properName("PORFÍRIO SIMÕES DE CARVALHO E SILVA")).toBe("Porfírio Simões de Carvalho e Silva");
    expect(properName("ANA-RITA D'ÁVILA")).toBe("Ana-Rita D'ávila");
  });
});

const candidateFiles = () => {
  const files = siteFor(LEGISLATIVAS);
  files[candidatesUrl(LEGISLATIVAS, "LOCAL-010000", 1)] = {
    numberOfPages: 1,
    electionCandidates: [{
      territoryKey: "LOCAL-010000", territoryName: "Aveiro",
      candidates: [
        { party: "PPD/PSD.CDS-PP", mandates: 2, effectiveCandidates: ["ANA MARIA SILVA", "RUI COSTA", "JOÃO DIAS"], alternateCandidates: ["EVA REIS"] },
        { party: "PS", mandates: 1, effectiveCandidates: ["MARIANA MORTÁGUA", "PEDRO NUNES"], alternateCandidates: [] },
      ],
    }],
  };
  return files;
};

const addDeputy = async (id: number, fullName: string, party: string, gender: "M" | "F" = "F") => {
  const [p] = await db.select({ id: parties.id }).from(parties).where(eq(parties.slug, party));
  await db.insert(deputies).values({ id, name: fullName, fullName, constituency: "Aveiro", situation: "Efetivo", active: true, partyId: p!.id, gender });
};

describe("importCandidates", () => {
  it("stores every list in order, marks who got in, and links deputies", async () => {
    await importElection(db, sourceFor(siteFor(LEGISLATIVAS)).source, LEGISLATIVAS);
    await addDeputy(1, "Ana Maria Silva", "psd");
    await addDeputy(2, "Mariana Rodrigues Mortágua", "ps"); // Spelled differently, same círculo and party.
    await addDeputy(3, "João Dias Fonseca", "chega"); // Not on the PSD list's party: no loose link.
    const stats = await importCandidates(db, sourceFor(candidateFiles()).source, LEGISLATIVAS);
    // Aveiro's file, and the two círculos abroad missing.
    expect(stats).toEqual({ circles: 1, candidates: 6, linked: 2, missing: 2 });

    const { body } = await get("/elections/legislativas-2025/candidates?place=LOCAL-010000");
    expect(body.circles.map((c: { key: string }) => c.key)).toEqual(["LOCAL-010000"]);
    expect(body.lists.map((l: { list: string; seats: number }) => [l.list, l.seats])).toEqual([["PPD/PSD.CDS-PP", 2], ["PS", 1]]);
    expect(body.lists[0].candidates).toEqual([
      { position: 1, name: "Ana Maria Silva", elected: true, deputyId: 1 },
      { position: 2, name: "Rui Costa", elected: true, deputyId: null },
      { position: 3, name: "João Dias", elected: false, deputyId: null },
    ]);
    expect(body.lists[0].alternates).toEqual([{ position: 1, name: "Eva Reis", elected: false, deputyId: null }]);
    expect(body.lists[1].candidates[0]).toMatchObject({ name: "Mariana Mortágua", deputyId: 2 });
    expect((await get("/elections/legislativas-2025/candidates?place=LOCAL-010000&list=PS")).body.lists).toHaveLength(1);
    // With one círculo, it's the default.
    expect((await get("/elections/legislativas-2025/candidates")).body.place.key).toBe("LOCAL-010000");
    expect((await get("/elections/legislativas-2025/candidates?place=LOCAL-130000")).status).toBe(404);

    // Their career path shows where they stood.
    const path = await get("/people/deputy/2/path");
    expect(path.body.path).toContainEqual(expect.objectContaining({
      kind: "election", title: "Candidata nas Legislativas 2025", detail: "nº 1 da lista PS, círculo de Aveiro (eleita)",
    }));

    // Re-importing replaces, doesn't duplicate.
    expect(await importCandidates(db, sourceFor(candidateFiles()).source, LEGISLATIVAS)).toMatchObject({ candidates: 6 });
  });

  it("skips elections whose site has no lists", async () => {
    expect(await importCandidates(db, sourceFor({}).source, AUTARQUICAS)).toEqual({ circles: 0, candidates: 0, linked: 0, missing: 0 });
  });
});

describe("explainers", () => {
  it("explains how one becomes a deputy, with seats per círculo from the latest legislativas", async () => {
    const empty = await get("/explainers/become-deputy");
    expect(empty.body.circles).toBeNull();
    expect(empty.body.sections.every((s: { sources: unknown[] }) => s.sources.length > 0)).toBe(true);
    await importElection(db, sourceFor(siteFor(LEGISLATIVAS)).source, LEGISLATIVAS);
    const { body } = await get("/explainers/become-deputy");
    expect(body.circles).toEqual({ election: "legislativas-2025", items: [{ key: "LOCAL-010000", name: "Aveiro", seats: 3 }] });
  });
});

describe("election endpoints", () => {
  beforeEach(async () => {
    await importElection(db, sourceFor(siteFor(LEGISLATIVAS)).source, LEGISLATIVAS);
    await importElection(db, sourceFor(siteFor(AUTARQUICAS)).source, AUTARQUICAS);
  });

  it("lists elections newest first with the winner and turnout", async () => {
    const { body } = await get("/elections");
    expect(body.items.map((e: { id: string }) => e.id)).toEqual(["legislativas-2025", "autarquicas-2017"]);
    expect(body.items[0]).toMatchObject({
      imported: true,
      turnout: { voters: 1000, totalMandates: 3 },
      winner: { list: "PPD/PSD.CDS-PP", name: "AD - COLIGAÇÃO PSD/CDS", partySlugs: ["psd", "cds-pp"], mandates: 2 },
      round: null,
    });
    expect(body.items[0].deepestLevel).toMatch(/^(district|municipality)$/);
    expect(body.items[1].deepestLevel).toBe("parish");
    expect(body.upcoming[0]).toMatchObject({ imported: false, confirmed: false, date: null });
    const autarquicas = await get("/elections?type=autarquicas");
    expect(autarquicas.body.items).toHaveLength(1);
    expect(autarquicas.body.upcoming.map((e: { type: string }) => e.type)).toEqual(["autarquicas"]);
  });

  it("gives the same turnout and winner as each election's page, and shows the next import", async () => {
    const list = (await get("/elections")).body.items;
    for (const item of list) {
      const page = (await get(`/elections/${item.id}`)).body;
      expect(item.turnout, item.id).toEqual(page.turnout);
      expect(item.winner, item.id).toEqual(page.lists[0]);
      expect(item.podium, item.id).toEqual(page.lists.slice(0, 3));
    }
    await importHistoricLegislativas(db, HISTORIC_LEGISLATIVAS.filter((e) => e.id === "legislativas-1979"));
    const after = (await get("/elections")).body.items;
    expect(after.map((e: { id: string }) => e.id)).toEqual(["legislativas-2025", "autarquicas-2017", "legislativas-1979"]);
    expect(after[2]).toMatchObject({ winner: { list: "AD", votes: 2_554_458 }, turnout: { voters: 6_007_453 }, deepestLevel: "country" });
  });

  it("finds mayors' other roles through the folded-name indexes", async () => {
    const plans = await db.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
      const plan = async (query: SQL) => (await tx.execute<{ "QUERY PLAN": string }>(sql`explain ${query}`)).rows.map((r) => r["QUERY PLAN"]).join("\n");
      const key = folded(sql`${"José Silva"}::text`);
      return [
        await plan(sql`select id from deputies where ${folded(sql`full_name`)} = ${key}`),
        await plan(sql`select c.list from election_candidates c where ${folded(sql`c.name`)} = ${key}`),
      ];
    });
    expect(plans[0]).toMatch(/deputies_full_name_folded_idx/);
    expect(plans[1]).toMatch(/election_candidates_name_folded_idx/);
  });

  it("returns the whole country with its children, and drills down with a breadcrumb", async () => {
    const top = await get("/elections/legislativas-2025");
    expect(top.status).toBe(200);
    expect(top.body.place).toMatchObject({ key: "GLOBAL-990000", level: "global" });
    expect(top.body.children.map((c: { key: string }) => c.key)).toEqual(["FOREIGN-600000", "LOCAL-500000"]);

    const town = await get("/elections/legislativas-2025/places/LOCAL-010100");
    expect(town.body.breadcrumb.map((p: { name: string }) => p.name)).toEqual(["Total", "Território nacional", "Aveiro"]);
    expect(town.body.lists[0]).toMatchObject({ list: "PS", votes: 480 });

    const juntas = await get("/elections/autarquicas-2017/places/LOCAL-010100?organ=AF");
    expect(juntas.body.children.map((c: { name: string; winner: { list: string } }) => [c.name, c.winner.list])).toEqual([
      ["Aguada de Cima", "PS"],
      ["Barrô", "PPD/PSD.CDS-PP"],
    ]);
    expect((await get("/elections/autarquicas-2017")).body.place.key).toBe("LOCAL-500000");
  });

  it("rejects unknown elections, bodies and places", async () => {
    expect((await get("/elections/legislativas-1999")).status).toBe(404);
    expect((await get("/elections/legislativas-2025?organ=CM")).status).toBe(400);
    expect((await get("/elections/legislativas-2025/places/LOCAL-010103")).status).toBe(404);
    expect((await get("/elections/nope")).status).toBe(400);
  });

  it("ranks parties by votes in the latest legislativas, sharing coalition votes", async () => {
    const { body } = await get("/parties?sort=votes");
    expect(body.slice(0, 4).map((p: { slug: string }) => p.slug)).toEqual(["cds-pp", "psd", "ps", "be"]);
    expect(body[1].lastElection).toEqual({
      id: "legislativas-2025", date: "2025-05-18", votes: 500, validPct: 50.76, mandates: 2,
      lists: ["PPD/PSD.CDS-PP"], coalition: true,
      byList: [{ list: "PPD/PSD.CDS-PP", votes: 500, validPct: 50.76, mandates: 2, parties: ["psd", "cds-pp"] }],
      partners: ["cds-pp"],
    });
    expect(body.find((p: { slug: string }) => p.slug === "chega").lastElection).toBeNull();
    expect((await get("/parties?sort=seats")).body[0].slug).toBe("psd");
    expect((await get("/parties?sort=bogus")).status).toBe(400);
  });

  it("recomputes a district's seats with d'Hondt, and simulates other sizes", async () => {
    const real = await get("/elections/legislativas-2025/dhondt?place=LOCAL-010000");
    expect(real.status).toBe(200);
    expect(real.body).toMatchObject({ seats: 3, simulated: false, matchesOfficial: true, lastSeat: { list: "PPD/PSD.CDS-PP", quotient: 237.5 } });
    expect(real.body.lists.map((l: { list: string; seats: number; officialSeats: number }) => [l.list, l.seats, l.officialSeats])).toEqual([
      ["PPD/PSD.CDS-PP", 2, 2], ["PS", 1, 1], ["B.E.", 0, 0],
    ]);
    expect(real.body.lists[0]).toMatchObject({ name: "AD - COLIGAÇÃO PSD/CDS", quotients: [475, 237.5, 158.33] });

    const simulated = await get("/elections/legislativas-2025/dhondt?place=LOCAL-010000&seats=1");
    expect(simulated.body).toMatchObject({ seats: 1, simulated: true, matchesOfficial: null });

    // A municipality elects no deputies.
    expect((await get("/elections/legislativas-2025/dhondt?place=LOCAL-010100")).status).toBe(400);
    expect((await get("/elections/legislativas-2025/dhondt?place=LOCAL-010100&seats=2")).status).toBe(200);
    expect((await get("/elections/legislativas-2025/dhondt?place=LOCAL-010000&seats=0")).status).toBe(400);
  });

  it("describes places with parent and children", async () => {
    const { body } = await get("/places/LOCAL-010100");
    expect(body).toMatchObject({ name: "Águeda", level: "municipality", dicofre: "0101", parent: { name: "Aveiro" } });
    expect(body.children.map((c: { name: string }) => c.name)).toEqual(["Aguada de Cima", "Barrô"]);
  });
});

describe("historic legislativas", () => {
  it("holds every election from the Constituinte to 2009, with seats adding up and known party slugs", () => {
    expect(HISTORIC_LEGISLATIVAS.map((e) => e.id.slice(-4))).toEqual(
      ["1975", "1976", "1979", "1980", "1983", "1985", "1987", "1991", "1995", "1999", "2002", "2005", "2009"],
    );
    const slugs = new Set(["ps", "psd", "cds-pp", "pcp", "pev", "ppm", "mpt", "be", "pctp-mrpp", "ptp"]);
    for (const e of HISTORIC_LEGISLATIVAS) {
      expect(e.lists.reduce((sum, l) => sum + l.mandates, 0), e.id).toBe(e.seats);
      // The official maps are off by at most a few hundred votes (2002 is the worst, 804).
      const counted = e.lists.reduce((sum, l) => sum + l.votes, 0) + (e.blank ?? 0) + e.null;
      expect(Math.abs(counted - e.voters), e.id).toBeLessThanOrEqual(804);
      expect(new Set(e.lists.map((l) => l.list)).size, e.id).toBe(e.lists.length);
      for (const l of e.lists) for (const s of l.partySlugs) expect(slugs.has(s), `${e.id} ${l.list} ${s}`).toBe(true);
    }
  });

  it("serves them in the same shape as newer elections, at the country level, and can be re-run", async () => {
    await importHistoricLegislativas(db);
    await importHistoricLegislativas(db, HISTORIC_LEGISLATIVAS.filter((e) => e.id === "legislativas-1979"));

    const list = await get("/elections?type=legislativas");
    expect(list.body.items).toHaveLength(13);
    expect(list.body.items.at(-1)).toMatchObject({ id: "legislativas-1975", name: "Assembleia Constituinte 1975", deepestLevel: "country" });

    const e = await get("/elections/legislativas-1979");
    expect(e.status).toBe(200);
    expect(e.body.place.key).toBe("GLOBAL-990000");
    expect(e.body.turnout).toMatchObject({ registered: 7_249_346, voters: 6_007_453, blank: 42_863, null: 120_851, totalMandates: 250, turnoutPct: 82.87 });
    expect(e.body.lists[0]).toMatchObject({ list: "AD", partySlugs: ["psd", "cds-pp", "ppm"], coalition: true, votes: 2_554_458, mandates: 121 });
    expect(e.body.lists).toHaveLength(12);
  });
});

describe("elections archive (the CNE's maps)", () => {
  const PARTY_SLUGS = new Set(["ps", "psd", "cds-pp", "pcp", "pev", "be", "pan", "livre", "il", "chega", "ppm", "mpt", "pctp-mrpp", "mas", "nc", "pls", "ptp", "jpp", "rir", "adn", "nova-direita", "volt", "atua", "tu"]);

  it("adds up: votes to voters, seats to the seats at stake, districts to the whole", () => {
    expect(new Set(ARCHIVE.map((e) => e.id)).size).toBe(ARCHIVE.length);
    for (const e of ARCHIVE) {
      expect(e.id, e.id).toMatch(/^[a-z]+(?:-[a-z]+)?-\d{4}(-[a-z0-9-]{1,20})?$/);
      const counts = [{ ...e, label: e.id }, ...(e.second ? [{ ...e.second, label: `${e.id} RN2` }] : [])];
      for (const c of counts) {
        const counted = c.lists.reduce((sum, l) => sum + l.votes, 0) + (c.blank ?? 0) + c.null;
        // As published: a few maps are off by a handful of votes (legislativas 2002, 804).
        expect(Math.abs(counted - c.voters), c.label).toBeLessThanOrEqual(804);
        if (c.registered !== null) expect(c.voters, c.label).toBeLessThanOrEqual(c.registered);
        if (c.seats !== null) expect(c.lists.reduce((sum, l) => sum + (l.mandates ?? 0), 0), c.label).toBe(c.seats);
        expect(new Set(c.lists.map((l) => l.list)).size, c.label).toBe(c.lists.length);
      }
      for (const l of e.lists) for (const s of l.partySlugs) expect(PARTY_SLUGS.has(s), `${e.id} ${l.list} ${s}`).toBe(true);
      if (e.type === "presidenciais" || e.type === "referendo") expect(e.seats, e.id).toBeNull();
      const areas = e.areas ?? [];
      if (areas.length > 0) {
        expect(areas.reduce((sum, a) => sum + a.voters, 0), e.id).toBe(e.voters);
        for (const l of e.lists) expect(areas.reduce((sum, a) => sum + (a.lists.find((x) => x.list === l.list)?.votes ?? 0), 0), `${e.id} ${l.list}`).toBe(l.votes);
      }
    }
  });

  it("holds every national election since 1975 that the results site lacks", () => {
    const ids = new Set(ARCHIVE.map((e) => e.id));
    for (const year of [1987, 1989, 1994, 1999, 2004, 2009]) expect(ids.has(`europeias-${year}`), String(year)).toBe(true);
    for (const id of ["1976", "1980", "1986", "1986-2a-volta", "1991", "1996", "2001", "2006"]) expect(ids.has(`presidenciais-${id}`), id).toBe(true);
    for (const id of ["1998-ivg", "1998-regionalizacao", "2007-ivg"]) expect(ids.has(`referendo-${id}`), id).toBe(true);
  });

  it("serves presidenciais, europeias with districts, and referendums, and rewrites only what changed", async () => {
    const first = await importArchive(db);
    expect(first.changed).toHaveLength(ARCHIVE.length);
    expect((await importArchive(db)).changed).toEqual([]);
    expect((await importArchive(db, ARCHIVE.slice(0, 1), { force: true })).changed).toEqual([ARCHIVE[0]!.id]);

    const pr = (await get("/elections?type=presidenciais")).body.items;
    expect(pr.find((e: { id: string }) => e.id === "presidenciais-1986-2a-volta")).toMatchObject({
      round: 2, deepestLevel: "country", winner: { list: "Mário Soares", validPct: 51.18 }, podium: [{ list: "Mário Soares" }, { list: "Freitas do Amaral" }],
    });
    expect(pr.find((e: { id: string }) => e.id === "presidenciais-1986")).toMatchObject({ round: 1, winner: { list: "Freitas do Amaral" } });

    const pe = (await get("/elections?type=europeias")).body.items.find((e: { id: string }) => e.id === "europeias-2009");
    expect(pe).toMatchObject({ deepestLevel: "district", turnout: { totalMandates: 22 }, winner: { list: "PPD/PSD", mandates: 8 } });
    const top = (await get("/elections/europeias-2009")).body;
    expect(top.children.map((c: { key: string }) => c.key).sort()).toEqual(["FOREIGN-600000", "LOCAL-500000"]);
    const home = (await get("/elections/europeias-2009/places/LOCAL-500000")).body;
    expect(home.children).toHaveLength(20);
    expect(home.children.find((c: { name: string }) => c.name === "Lisboa")).toMatchObject({ key: "LOCAL-110000", dicofre: "11" });
    expect((await get("/elections/europeias-2009/dhondt")).body.matchesOfficial).toBe(true);

    const rn = await get("/elections/referendo-1998-regionalizacao?organ=RN2");
    expect(rn.status).toBe(200);
    expect(rn.body.election).toMatchObject({ type: "referendo", organs: ["RN", "RN2"] });
    expect(rn.body.election.questions.RN2).toMatch(/da sua área de recenseamento/);
    expect(rn.body.lists.map((l: { list: string }) => l.list)).toEqual(["Não", "Sim"]);
    expect((await get("/elections/referendo-2007-ivg")).body.lists[0]).toMatchObject({ list: "Sim", validPct: 59.25 });
    expect((await get("/elections?type=referendo")).body.items).toHaveLength(3);

    const regionais = (await get("/elections?type=regionais")).body.items;
    expect(regionais).toHaveLength(28);
    expect(regionais.find((e: { id: string }) => e.id === "regionais-acores-2024")).toMatchObject({
      deepestLevel: "country", turnout: { totalMandates: 57 }, winner: { list: "PPD/PSD.CDS-PP.PPM", partySlugs: ["psd", "cds-pp", "ppm"], mandates: 26 },
    });
    const acores = (await get("/elections/regionais-acores-2024")).body;
    expect(acores.place).toMatchObject({ key: "LOCAL-400000", name: "Açores" });
    expect(acores.children).toEqual([]);
    // Madeira's círculos were its municipalities until 2004: a map for those years.
    expect(regionais.find((e: { id: string }) => e.id === "regionais-madeira-1996")).toMatchObject({ deepestLevel: "municipality" });
    const madeira = (await get("/elections/regionais-madeira-1996?organ=ALRAM")).body;
    expect(madeira.place.key).toBe("LOCAL-300000");
    expect(madeira.children).toHaveLength(11);
    expect(madeira.children.find((c: { name: string }) => c.name === "Funchal")).toMatchObject({ dicofre: "3103", winner: { list: "PPD/PSD" } });
    expect((await get("/elections/regionais-madeira-1996/dhondt?place=LOCAL-310300")).body.matchesOfficial).toBe(true);
    expect((await get("/elections/regionais-madeira-2025")).body.turnout.totalMandates).toBe(47);
  });
});
