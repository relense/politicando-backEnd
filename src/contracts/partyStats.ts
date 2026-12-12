import { type SQL, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";

/*
 * Each party's contract totals, by side (as the public body that awarded them, or as a supplier):
 * by procedure, by year, by CPV division, and in consortium. Recomputed for everyone after each
 * weekly import (refreshPartyStats) and read by GET /contracts/parties/:nif. The same query
 * answers for one NIF when its row isn't there yet (partyStatsFor).
 */

export interface PartyStats {
  nif: string;
  role: "entity" | "supplier";
  count: number;
  total: number;
  directAwards: number;
  directAwardTotal: number;
  byProcedure: { kind: string; count: number; total: number }[];
  byYear: { year: number; count: number; total: number }[];
  byCpv: { division: string | null; count: number; total: number }[];
  consortiumCount: number;
  consortiumTotal: number;
}

/** Euros rounded to cents, as the other contract totals. */
const euros = (column: SQL) => sql`round(coalesce(sum(${column}), 0)::numeric, 2)::float8`;
const DIRECT = sql`('direct_award', 'direct_award_simplified')`;

// Everyone's at once: contracts with several suppliers found in one pass (a subquery per row
// read contract_parties 1.4 million times). One party's: its few contracts, one lookup each.
const statsQuery = (onlyNif?: string) => sql`
  with ${
    onlyNif === undefined
      ? sql`consortia as materialized (
    select contract_id from contract_parties where role = 'supplier' group by contract_id having count(*) > 1
  ),
  pc as materialized (
    select p.nif, p.role, c.price, c.procedure_kind,
      extract(year from coalesce(c.signed_at, c.published_at))::int as year,
      left(c.cpv, 2) as division,
      k.contract_id is not null as consortium
    from contract_parties p join contracts c on c.id = p.contract_id
    left join consortia k on k.contract_id = c.id
    where p.nif <> ''
  ),`
      : sql`pc as materialized (
    select p.nif, p.role, c.price, c.procedure_kind,
      extract(year from coalesce(c.signed_at, c.published_at))::int as year,
      left(c.cpv, 2) as division,
      (select count(*) from contract_parties s where s.contract_id = c.id and s.role = 'supplier') > 1 as consortium
    from contract_parties p join contracts c on c.id = p.contract_id
    where p.nif = ${onlyNif}
  ),`
  }
  totals as (
    select nif, role, count(*)::int as count, ${euros(sql`price`)} as total,
      (count(*) filter (where procedure_kind in ${DIRECT}))::int as direct_awards,
      round(coalesce(sum(price) filter (where procedure_kind in ${DIRECT}), 0)::numeric, 2)::float8 as direct_award_total,
      (count(*) filter (where consortium))::int as consortium_count,
      round(coalesce(sum(price) filter (where consortium), 0)::numeric, 2)::float8 as consortium_total
    from pc group by nif, role
  ),
  procedures as (
    select nif, role, jsonb_agg(jsonb_build_object('kind', kind, 'count', count, 'total', total) order by total desc, kind) as list
    from (select nif, role, procedure_kind as kind, count(*)::int as count, ${euros(sql`price`)} as total from pc group by 1, 2, 3) x
    group by nif, role
  ),
  -- Years we imported only, as GET /contracts/stats?by=year: a few late or misdated records
  -- would otherwise show as a tiny, misleading year.
  years as (
    select nif, role, jsonb_agg(jsonb_build_object('year', year, 'count', count, 'total', total) order by year) as list
    from (
      select nif, role, year, count(*)::int as count, ${euros(sql`price`)} as total from pc
      where year in (select year from contract_imports) group by 1, 2, 3
    ) x
    group by nif, role
  ),
  cpvs as (
    select nif, role, jsonb_agg(jsonb_build_object('division', division, 'count', count, 'total', total) order by total desc, division nulls last) as list
    from (select nif, role, division, count(*)::int as count, ${euros(sql`price`)} as total from pc group by 1, 2, 3) x
    group by nif, role
  )
  select t.nif, t.role, t.count, t.total, t.direct_awards, t.direct_award_total,
    p.list as by_procedure, coalesce(y.list, '[]'::jsonb) as by_year, cp.list as by_cpv,
    t.consortium_count, t.consortium_total
  from totals t
  join procedures p using (nif, role)
  left join years y using (nif, role)
  join cpvs cp using (nif, role)`;

type Row = {
  nif: string; role: "entity" | "supplier"; count: number; total: number; direct_awards: number; direct_award_total: number;
  by_procedure: PartyStats["byProcedure"]; by_year: PartyStats["byYear"]; by_cpv: PartyStats["byCpv"];
  consortium_count: number; consortium_total: number;
};

const fromRow = (r: Row): PartyStats => ({
  nif: r.nif,
  role: r.role,
  count: r.count,
  total: r.total,
  directAwards: r.direct_awards,
  directAwardTotal: r.direct_award_total,
  byProcedure: r.by_procedure,
  byYear: r.by_year,
  byCpv: r.by_cpv,
  consortiumCount: r.consortium_count,
  consortiumTotal: r.consortium_total,
});

/** Recomputes everyone's totals in one transaction: readers see the old ones until it commits. */
export const refreshPartyStats = async (db: Db) => {
  let rows = 0;
  await db.transaction(async (tx) => {
    // Its sorts and hashes cover millions of rows: in memory rather than temp files, for this one transaction.
    await tx.execute(sql`set local work_mem = '64MB'`);
    await tx.execute(sql`delete from contract_party_stats`);
    const inserted = await tx.execute(sql`
      insert into contract_party_stats (nif, role, count, total, direct_awards, direct_award_total, by_procedure, by_year, by_cpv,
        consortium_count, consortium_total)
      ${statsQuery()}`);
    rows = inserted.rowCount ?? 0;
  });
  return rows;
};

/** One party's totals: precomputed, or computed now when it has no row yet (before the first refresh). */
export const partyStatsFor = async (db: Db, nif: string): Promise<PartyStats[]> => {
  const stored = await db.execute<Row>(sql`
    select nif, role, count, total, direct_awards, direct_award_total, by_procedure, by_year, by_cpv, consortium_count, consortium_total
    from contract_party_stats where nif = ${nif}`);
  if (stored.rows.length > 0) return stored.rows.map(fromRow);
  return (await db.execute<Row>(statsQuery(nif))).rows.map(fromRow);
};

/**
 * Whether a NIF is a private person's: Portuguese personal NIFs start with 1, 2 or 3, or 45 for
 * non-residents. Companies and public bodies start with 5 to 9. BASE usually leaves people's NIF out.
 */
export const isPersonNif = (nif: string) => /^(?:[123]\d{8}|45\d{7})$/.test(nif);
