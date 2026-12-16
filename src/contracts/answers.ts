import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { contractAnswers } from "../db/schema.js";
import {
  type ContractFilters,
  RANKED,
  type StatsBy,
  type StatsQuery,
  type Totals,
  computeProcedureTotals,
  computeStats,
  computeTotals,
} from "./stats.js";

/*
 * The contracts totals the site shows, computed after each import and stored (contract_answers):
 * the API only reads them, it never adds up contracts on a request. Stored: the whole country's
 * (every grouping, both orders), each municipality's and district's (procedures, years, top
 * entities and suppliers), and each place's block on GET /places/:key. Rankings keep the first
 * STORED_LIMIT; a request for fewer gets the first ones. Each party's page is stored apart, in
 * contract_party_stats (src/contracts/partyStats.ts).
 */

/** Rankings are stored this long: the API's largest limit. */
export const STORED_LIMIT = 100;

const onlyPlace = (filters: ContractFilters) =>
  Object.entries(filters).every(([name, value]) => value === undefined || name === "place");

/** The stored answer's key for GET /contracts/procedures, or null when it's not one we store. */
export const proceduresKey = (filters: ContractFilters) =>
  onlyPlace(filters) ? `procedures${filters.place ? `?place=${filters.place}` : ""}` : null;

/** The stored answer's key for GET /contracts/stats, or null when it's not one we store. */
export const statsKey = ({ by, order, limit, ...filters }: StatsQuery) => {
  const ranked = RANKED.includes(by);
  if (!onlyPlace(filters) || (ranked && limit > STORED_LIMIT)) return null;
  // A place's page shows its years and its top entities and suppliers by total: only those are kept.
  if (filters.place && !(by === "year" || ((by === "entity" || by === "supplier") && order === "total"))) return null;
  return `stats?by=${by}${ranked ? `&order=${order}` : ""}${filters.place ? `&place=${filters.place}` : ""}`;
};

/** A stored answer, or null. */
export const storedAnswer = async <T>(db: Db, key: string | null): Promise<T | null> => {
  if (key === null) return null;
  const [row] = await db.select({ value: contractAnswers.value }).from(contractAnswers).where(eq(contractAnswers.key, key));
  return (row?.value as T | undefined) ?? null;
};

export type PlaceContracts = {
  carriedOut: { count: number; total: number };
  council: { nif: string; name: string; count: number; total: number; directAwards: number } | null;
};
/** The stored contracts block of GET /places/:key. */
export const placeContractsKey = (key: string) => `place?key=${key}`;

/**
 * A municipality's or district's contracts: those carried out there, and for a municipality its
 * câmara as a contracting entity ("Município de X", the NIF with most contracts there).
 * `names`: every "Município de …" name with its NIF, read once for all places.
 */
const computePlaceContracts = async (
  db: Db,
  key: string,
  municipality: string | null,
  names: { nif: string; name: string }[],
): Promise<PlaceContracts> => {
  const [carried] = (
    await db.execute<{ count: number; total: number }>(sql`
      select count(*)::int as count, round(coalesce(sum(price), 0)::numeric, 2)::float8 as total
      from contracts where place_keys @> array[${key}]::text[]`)
  ).rows;

  let council: PlaceContracts["council"] = null;
  if (municipality) {
    const name = municipality.replace(/\s*\([^)]*\)\s*$/, "");
    const pattern = new RegExp(`^munic[ií]pio d(e|a|o|as|os) ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |\\(|,|$)`, "iu");
    const matching = names.filter((n) => pattern.test(n.name));
    if (matching.length) {
      const list = (values: string[]) => sql.join([...new Set(values)].map((v) => sql`${v}`), sql`, `);
      // By NIF (indexed), and only under the names that matched.
      const rows = await db.execute<{ nif: string; name: string; count: number; total: number; direct: number }>(sql`
        select p.nif, max(p.name) as name, count(*)::int as count, round(coalesce(sum(c.price), 0)::numeric, 2)::float8 as total,
          (count(*) filter (where c.procedure_kind in ('direct_award', 'direct_award_simplified')))::int as direct,
          count(*) filter (where c.place_keys @> array[${key}]::text[]) as here
        from contract_parties p join contracts c on c.id = p.contract_id
        where p.role = 'entity' and p.nif in (${list(matching.map((n) => n.nif))}) and p.name in (${list(matching.map((n) => n.name))})
        group by p.nif order by here desc, count desc limit 1`);
      const r = rows.rows[0];
      if (r) council = { nif: r.nif, name: r.name, count: r.count, total: r.total, directAwards: r.direct };
    }
  }
  return { carriedOut: carried ?? { count: 0, total: 0 }, council };
};

/** What we store: the whole country's every grouping, and each place's page. */
const queriesFor = (places: string[]) => {
  const stats: StatsQuery[] = [];
  const procedures: ContractFilters[] = [{}];
  for (const by of ["year", "month", "procedure"] as StatsBy[]) stats.push({ by, order: "total", limit: STORED_LIMIT });
  for (const by of RANKED) for (const order of ["total", "count"] as const) stats.push({ by, order, limit: STORED_LIMIT });
  for (const place of places) {
    procedures.push({ place });
    stats.push({ by: "year", order: "total", limit: STORED_LIMIT, place });
    for (const by of ["entity", "supplier"] as const) stats.push({ by, order: "total", limit: STORED_LIMIT, place });
  }
  return { stats, procedures };
};

/**
 * Recomputes every stored answer, then replaces them all in one transaction: readers see the old
 * ones until it commits. Takes minutes on the full data: run by the import job, never on a request.
 */
export const refreshContractAnswers = async (db: Db, { log = (message: string): void => void message }: { log?: (message: string) => void } = {}) => {
  const placeRows = (
    await db.execute<{ key: string; name: string; level: string }>(
      sql`select key, name, level from places where level in ('municipality', 'district') order by key`,
    )
  ).rows;
  const { stats, procedures } = queriesFor(placeRows.map((p) => p.key));

  const totals = new Map<string, Promise<Totals>>();
  const totalsOf = (filters: ContractFilters) => {
    const key = filters.place ?? "";
    if (!totals.has(key)) totals.set(key, computeTotals(db, filters));
    return totals.get(key)!;
  };

  const answers: { key: string; value: unknown }[] = [];
  for (const filters of procedures) answers.push({ key: proceduresKey(filters)!, value: await computeProcedureTotals(db, filters) });
  for (const [i, query] of stats.entries()) {
    answers.push({ key: statsKey(query)!, value: await computeStats(db, query, totalsOf) });
    if ((i + 1) % 200 === 0) log(`contract answers: ${i + 1} of ${stats.length}`);
  }

  const names = (
    await db.execute<{ nif: string; name: string }>(sql`
      select distinct nif, name from contract_parties where role = 'entity' and nif <> '' and name ~* '^munic[ií]pio d(e|a|o|as|os) '`)
  ).rows;
  for (const place of placeRows) {
    const value = await computePlaceContracts(db, place.key, place.level === "municipality" ? place.name : null, names);
    answers.push({ key: placeContractsKey(place.key), value });
  }

  await db.transaction(async (tx) => {
    await tx.delete(contractAnswers);
    for (let i = 0; i < answers.length; i += 500) await tx.insert(contractAnswers).values(answers.slice(i, i + 500));
  });
  return answers.length;
};

