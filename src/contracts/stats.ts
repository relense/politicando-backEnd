import { type SQL, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { PROCEDURES, type ProcedureKind } from "./base.js";
import { isPersonNif } from "./partyStats.js";

/*
 * Contract totals and rankings (GET /contracts/procedures and GET /contracts/stats), for any
 * filters. These scan up to every contract: the answers the contracts page asks for are computed
 * after each import and stored (src/contracts/answers.ts); the API computes only the rest.
 */

export type ContractFilters = {
  procedure?: ProcedureKind;
  entity?: string;
  supplier?: string;
  place?: string;
  q?: string;
  from?: string;
  to?: string;
  minPrice?: number;
  cpv?: string;
};

export type StatsBy = "year" | "month" | "procedure" | "entity" | "supplier" | "municipality" | "district";
export type StatsQuery = ContractFilters & {
  by: StatsBy;
  order: "total" | "count";
  limit: number;
};
/** Groupings that are a ranking (order and limit apply); the others list every group. */
export const RANKED: readonly StatsBy[] = ["entity", "supplier", "municipality", "district"];

export type Group = {
  key: string;
  label: string;
  count: number;
  total: number;
  person?: boolean;
};
export type Totals = {
  count: number;
  total: number;
};

const procedureByKind = new Map(PROCEDURES.map((p) => [p.kind, p]));
export const procedureLabel = (kind: string) => procedureByKind.get(kind as ProcedureKind)?.label ?? kind;

/** A private individual: a personal NIF (1, 2, 3 or 45), from Portugal or of unknown country. */
export const isPerson = (nif: string, country: string | null) => isPersonNif(nif) && (country === null || country === "PRT");
/** A ranking row keyed by NIF: a private individual keeps the row, without the NIF. */
export const groupOut = <T extends { key: string; country: string | null }>({ country, ...row }: T) =>
  isPerson(row.key, country) ? { ...row, key: "", person: true } : { ...row, person: false };

export const conditionsOf = (f: ContractFilters): SQL => {
  const parts: SQL[] = [sql`true`];
  if (f.procedure) parts.push(sql`c.procedure_kind = ${f.procedure}`);
  // A personal NIF only finds a foreign company with that number, never a private individual (see isPerson).
  const party = (role: "entity" | "supplier", nif: string) =>
    sql`exists (select 1 from contract_parties p where p.contract_id = c.id and p.role = ${role} and p.nif = ${nif}${
      isPersonNif(nif) ? sql` and p.country is not null and p.country <> 'PRT'` : sql``
    })`;
  if (f.entity) parts.push(party("entity", f.entity));
  if (f.supplier) parts.push(party("supplier", f.supplier));
  if (f.place) parts.push(sql`c.place_keys @> array[${f.place}]::text[]`);
  if (f.q) parts.push(sql`to_tsvector('portuguese', c.object) @@ websearch_to_tsquery('portuguese', ${f.q})`);
  if (f.from) parts.push(sql`c.published_at >= ${f.from}::date`);
  if (f.to) parts.push(sql`c.published_at <= ${f.to}::date`);
  if (f.minPrice !== undefined) parts.push(sql`c.price >= ${f.minPrice}`);
  // The same expressions as contracts_cpv_division_idx, contracts_cpv_category_idx and contracts_cpv_code_idx.
  if (f.cpv?.length === 2) parts.push(sql`left(c.cpv, 2) = ${f.cpv}`);
  else if (f.cpv?.length === 5) parts.push(sql`left(c.cpv, 5) = ${f.cpv}`);
  else if (f.cpv) parts.push(sql`split_part(c.cpv, '-', 1) = ${f.cpv.slice(0, 8)}`);
  return sql.join(parts, sql` and `);
};

const aggregates = sql`count(*)::int as count, round(coalesce(sum(c.price), 0)::numeric, 2)::float8 as total`;

/** Every procedure kind, with how many contracts and euros it accounts for. */
export const computeProcedureTotals = async (db: Db, filters: ContractFilters) => {
  const rows = await db.execute<{ kind: string; count: number; total: number }>(sql`
    select c.procedure_kind as kind, ${aggregates} from contracts c where ${conditionsOf(filters)} group by 1`);
  const byKind = new Map(rows.rows.map((r) => [r.kind, r]));
  return { items: PROCEDURES.map((p) => ({ ...p, count: byKind.get(p.kind)?.count ?? 0, total: byKind.get(p.kind)?.total ?? 0 })) };
};

/** All contracts matching the filters. */
export const computeTotals = async (db: Db, filters: ContractFilters): Promise<Totals> =>
  (await db.execute<Totals>(sql`select ${aggregates} from contracts c where ${conditionsOf(filters)}`)).rows[0] ?? { count: 0, total: 0 };

/**
 * The groups, and the totals of the same filters (`totals` lets the caller share those between
 * groupings: they're the same for every one).
 */
export const computeStats = async (
  db: Db,
  { by, order, limit, ...filters }: StatsQuery,
  totals: (filters: ContractFilters) => Promise<Totals> = (f) => computeTotals(db, f),
): Promise<{ items: Group[]; totals: Totals }> => {
  const where = conditionsOf(filters);
  const top = sql`order by ${order === "count" ? sql`count` : sql`total`} desc, key limit ${limit}`;
  let statement: SQL;
  if (by === "year" || by === "month") {
    // By signing date (publication date when there is none): BASE splits its yearly files that way,
    // so each year we imported is complete. Years we didn't import are left out: the few contracts
    // dated in them (late or misdated records) would show as a tiny, misleading year.
    // A literal, not a parameter: Postgres must see key and label as the same expression.
    const period = sql.raw(
      by === "year" ? "to_char(coalesce(c.signed_at, c.published_at), 'YYYY')" : "to_char(coalesce(c.signed_at, c.published_at), 'YYYY-MM')",
    );
    statement = sql`select ${period} as key, ${period} as label, ${aggregates}
      from contracts c where ${where}
        and extract(year from coalesce(c.signed_at, c.published_at))::int in (select year from contract_imports)
      group by 1 order by 1`;
  } else if (by === "procedure") {
    statement = sql`select c.procedure_kind as key, c.procedure_kind as label, ${aggregates}
      from contracts c where ${where} group by 1 order by total desc`;
  } else if (by === "entity" || by === "supplier") {
    statement = sql`select p.nif as key, max(p.name) as label, ${aggregates},
        mode() within group (order by p.country) as country
      from contracts c join contract_parties p on p.contract_id = c.id and p.role = ${by}
      where ${where} and p.nif <> '' group by p.nif ${top}`;
  } else {
    statement = sql`select pl.key, max(pl.name) as label, ${aggregates}
      from contracts c cross join unnest(c.place_keys) as k(key) join places pl on pl.key = k.key and pl.level = ${by}
      where ${where} group by pl.key ${top}`;
  }
  // One after another (one connection, not two).
  const rows = await db.execute<Group & { country?: string | null }>(statement);
  return {
    items: rows.rows.map((r) =>
      by === "procedure" ? { ...r, label: procedureLabel(r.key) } : by === "entity" || by === "supplier" ? groupOut({ ...r, country: r.country ?? null }) : r,
    ),
    totals: await totals(filters),
  };
};
