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
 * The contracts page's totals and rankings, computed after each import and stored
 * (contract_answers), so the API reads them instead of adding up 3 million contracts on a
 * request. Stored: the whole country's (every grouping, both orders) and each municipality's and
 * district's (what its page shows: procedures, years, top entities and suppliers). Rankings keep
 * the first STORED_LIMIT; a request for fewer gets the first ones. Any other filter is computed
 * by the API, as before.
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
  return `stats?by=${by}${ranked ? `&order=${order}` : ""}${filters.place ? `&place=${filters.place}` : ""}`;
};

/** A stored answer, or null. */
export const storedAnswer = async <T>(db: Db, key: string | null): Promise<T | null> => {
  if (key === null) return null;
  const [row] = await db.select({ value: contractAnswers.value }).from(contractAnswers).where(eq(contractAnswers.key, key));
  return (row?.value as T | undefined) ?? null;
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
  const places = (
    await db.execute<{ key: string }>(sql`select key from places where level in ('municipality', 'district') order by key`)
  ).rows.map((r) => r.key);
  const { stats, procedures } = queriesFor(places);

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

  await db.transaction(async (tx) => {
    await tx.delete(contractAnswers);
    for (let i = 0; i < answers.length; i += 500) await tx.insert(contractAnswers).values(answers.slice(i, i + 500));
  });
  return answers.length;
};

