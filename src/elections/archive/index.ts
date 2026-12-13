import { createHash } from "node:crypto";
import { inArray, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { type ElectionType, electionLists, electionResults, electionTurnout, elections, places } from "../../db/schema.js";
import { HISTORIC_LEGISLATIVAS, type HistoricElection } from "../historic.js";
import { ARCHIVE_EUROPEIAS } from "./europeias.js";
import { ARCHIVE_PRESIDENCIAIS } from "./presidenciais.js";
import { ARCHIVE_REFERENDOS } from "./referendos.js";
import { ARCHIVE_REGIONAIS } from "./regionais.js";

/*
 * Elections before the results site (www.eleicoes.mai.gov.pt) existed, and those it never
 * covered (the regional assemblies, referendums): copied by hand from the CNE's official maps
 * (mapas oficiais, www.cne.pt/content/eleicoes-referendos-resultados-oficiais), with every
 * rectification the CNE published applied. Totals for the whole electorate, and per district
 * (or círculo) where the map prints them. Figures are as published; the few obvious misprints
 * that the map's own other figures correct are fixed, with a comment by the election.
 *
 * Loaded on every deploy (src/db/seed.ts): no download, and only what changed is rewritten.
 */

export interface ArchiveList {
  /** As printed on the map: "PPD/PSD", "APU", a candidate's name, "Sim". */
  list: string;
  name: string;
  partySlugs: string[];
  coalition: boolean;
  votes: number;
  /** Seats won; null where nothing is seated (presidenciais, referendums). */
  mandates: number | null;
}

/** One question's count, or one place's. */
export interface ArchiveCount {
  registered: number | null;
  voters: number;
  /** Null when the map counts blank votes with the null ones. */
  blank: number | null;
  null: number;
  /** Seats at stake; null for presidenciais and referendums. */
  seats: number | null;
}

export interface ArchiveArea extends ArchiveCount {
  /** A district ("LOCAL-110000"), the círculos abroad ("FOREIGN-600000", or "FOREIGN-800000" and "FOREIGN-900000"), or a Madeira municipality. */
  placeKey: string;
  lists: { list: string; votes: number; mandates?: number | null }[];
}

export interface ArchiveElection extends ArchiveCount {
  id: string;
  type: Exclude<ElectionType, "autarquicas">;
  name: string;
  date: string;
  /** The map, as published (or its rectification). */
  sourceUrl: string;
  organ: string;
  /** Where the whole-electorate totals go: GLOBAL-990000, or the region (LOCAL-400000 Açores, LOCAL-300000 Madeira). */
  top: string;
  lists: ArchiveList[];
  areas?: ArchiveArea[];
  /** Referendums: the question asked. */
  question?: string;
  /** The 1998 regionalisation referendum asked two questions: the second is organ RN2. */
  second?: ArchiveCount & { organ: string; question: string; lists: ArchiveList[] };
}

const TOP = "GLOBAL-990000";
const NATIONAL = "LOCAL-500000";
const ABROAD = "FOREIGN-600000";

const legislativa = (e: HistoricElection): ArchiveElection => ({ ...e, type: "legislativas", organ: "AR", top: TOP });

export const ARCHIVE: readonly ArchiveElection[] = [
  ...HISTORIC_LEGISLATIVAS.map(legislativa),
  ...ARCHIVE_EUROPEIAS,
  ...ARCHIVE_PRESIDENCIAIS,
  ...ARCHIVE_REGIONAIS,
  ...ARCHIVE_REFERENDOS,
];

type PlaceRow = typeof places.$inferInsert;
const placeRows = (level: PlaceRow["level"], parentKey: string, key: (code: string) => string, rows: readonly (readonly [string, string])[]) =>
  rows.map(([code, name]): PlaceRow => ({ key: key(code), name, level, parentKey, dicofre: code }));

/** The places the archive stores totals at, in case the results site's import hasn't made them. */
const PLACES: PlaceRow[] = [
  { key: TOP, name: "Total", level: "global", parentKey: null, dicofre: null },
  { key: NATIONAL, name: "Território nacional", level: "national", parentKey: TOP, dicofre: null },
  { key: ABROAD, name: "Estrangeiro", level: "foreign", parentKey: TOP, dicofre: null },
  { key: "FOREIGN-800000", name: "Europa", level: "foreign", parentKey: ABROAD, dicofre: null },
  { key: "FOREIGN-900000", name: "Fora da Europa", level: "foreign", parentKey: ABROAD, dicofre: null },
  ...placeRows("district", NATIONAL, (code) => `LOCAL-${code}0000`, [
    ["01", "Aveiro"], ["02", "Beja"], ["03", "Braga"], ["04", "Bragança"], ["05", "Castelo Branco"], ["06", "Coimbra"],
    ["07", "Évora"], ["08", "Faro"], ["09", "Guarda"], ["10", "Leiria"], ["11", "Lisboa"], ["12", "Portalegre"],
    ["13", "Porto"], ["14", "Santarém"], ["15", "Setúbal"], ["16", "Viana do Castelo"], ["17", "Vila Real"],
    ["18", "Viseu"], ["30", "Madeira"], ["40", "Açores"],
  ]),
  // Madeira's municipalities: its círculos for the regional assembly until 2004.
  ...placeRows("municipality", "LOCAL-300000", (code) => `LOCAL-${code}00`, [
    ["3101", "Calheta"], ["3102", "Câmara de Lobos"], ["3103", "Funchal"], ["3104", "Machico"], ["3105", "Ponta do Sol"],
    ["3106", "Porto Moniz"], ["3107", "Ribeira Brava"], ["3108", "Santa Cruz"], ["3109", "Santana"], ["3110", "São Vicente"],
    ["3201", "Porto Santo"],
  ]),
];

const round2 = (n: number) => Math.round(n * 100) / 100;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Counted = { list: string; votes: number; mandates?: number | null };

const writeCount = async (tx: Tx, electionId: string, organ: string, placeKey: string, count: ArchiveCount, lists: Counted[]) => {
  const valid = count.voters - (count.blank ?? 0) - count.null;
  await tx.insert(electionTurnout).values({
    electionId, organ, placeKey,
    registered: count.registered,
    voters: count.voters,
    turnoutPct: count.registered ? round2((count.voters / count.registered) * 100) : null,
    blank: count.blank ?? 0,
    null: count.null,
    totalMandates: count.seats,
  });
  if (lists.length === 0) return;
  await tx.insert(electionResults).values(
    lists.map((l) => ({
      electionId, organ, placeKey, list: l.list, label: null, votes: l.votes,
      pct: count.voters > 0 ? round2((l.votes / count.voters) * 100) : 0,
      validPct: valid > 0 ? round2((l.votes / valid) * 100) : null,
      mandates: l.mandates ?? null,
      presidents: null,
    })),
  );
};

/** Sums areas into their parent: the districts into LOCAL-500000, the círculos abroad into FOREIGN-600000. */
const sumAreas = (areas: ArchiveArea[]): ArchiveCount & { lists: Counted[] } => {
  const votes = new Map<string, number>();
  for (const a of areas) for (const l of a.lists) votes.set(l.list, (votes.get(l.list) ?? 0) + l.votes);
  const sum = (pick: (a: ArchiveArea) => number | null) =>
    areas.reduce<number | null>((n, a) => {
      const v = pick(a);
      return n === null || v === null ? null : n + v;
    }, 0);
  return {
    registered: sum((a) => a.registered),
    voters: sum((a) => a.voters) ?? 0,
    blank: sum((a) => a.blank),
    null: sum((a) => a.null) ?? 0,
    seats: null,
    lists: [...votes].map(([list, v]) => ({ list, votes: v })),
  };
};

export const archiveHash = (e: ArchiveElection) => createHash("sha256").update(JSON.stringify(e)).digest("hex").slice(0, 16);

/**
 * Stores the archive (or some of it). Each election is replaced whole, in its own transaction,
 * and only when its figures changed since the last run (`force` rewrites them all).
 */
export const importArchive = async (db: Db, list: readonly ArchiveElection[] = ARCHIVE, { force = false } = {}) => {
  await db.insert(places).values(PLACES).onConflictDoNothing();
  const ids = list.map((e) => e.id);
  const stored = new Map(
    ids.length === 0
      ? []
      : (await db.select({ id: elections.id, hash: elections.archiveHash }).from(elections).where(inArray(elections.id, ids))).map((r) => [r.id, r.hash]),
  );
  const changed: string[] = [];
  for (const e of list) {
    const hash = archiveHash(e);
    if (!force && stored.get(e.id) === hash) continue;
    changed.push(e.id);
    const organs = e.second ? [e.organ, e.second.organ] : [e.organ];
    const questions = e.question ? { [e.organ]: e.question, ...(e.second && { [e.second.organ]: e.second.question }) } : null;
    const row = { type: e.type, name: e.name, date: e.date, organs, questions, archiveHash: hash, sourceUrl: e.sourceUrl, importedAt: new Date() };
    await db.transaction(async (tx) => {
      await tx.insert(elections).values({ id: e.id, ...row }).onConflictDoUpdate({ target: elections.id, set: row });
      await tx.delete(electionResults).where(sql`${electionResults.electionId} = ${e.id}`);
      await tx.delete(electionTurnout).where(sql`${electionTurnout.electionId} = ${e.id}`);
      await tx.delete(electionLists).where(sql`${electionLists.electionId} = ${e.id}`);
      const lists = new Map<string, ArchiveList>();
      for (const l of [...e.lists, ...(e.second?.lists ?? [])]) if (!lists.has(l.list)) lists.set(l.list, l);
      await tx.insert(electionLists).values(
        [...lists.values()].map((l) => ({ electionId: e.id, list: l.list, name: l.name, coalition: l.coalition, citizens: false, partySlugs: l.partySlugs })),
      );
      await writeCount(tx, e.id, e.organ, e.top, e, e.lists);
      if (e.second) await writeCount(tx, e.id, e.second.organ, e.top, e.second, e.second.lists);
      const areas = e.areas ?? [];
      for (const area of areas) await writeCount(tx, e.id, e.organ, area.placeKey, area, area.lists);
      // The levels between the top and the districts, so a map can drill down from the top.
      if (e.top === TOP) {
        const home = areas.filter((a) => a.placeKey.startsWith("LOCAL-"));
        const abroad = areas.filter((a) => a.placeKey.startsWith("FOREIGN-") && a.placeKey !== ABROAD);
        if (home.length > 0) {
          const s = sumAreas(home);
          await writeCount(tx, e.id, e.organ, NATIONAL, s, s.lists);
        }
        if (abroad.length > 0) {
          const s = sumAreas(abroad);
          await writeCount(tx, e.id, e.organ, ABROAD, s, s.lists);
        }
      }
    });
  }
  return { elections: list.length, changed };
};

/** The legislativas 1975–2009 alone (or some of them). */
export const importHistoricLegislativas = (db: Db, list: readonly HistoricElection[] = HISTORIC_LEGISLATIVAS) =>
  importArchive(db, list.map(legislativa));
