import { type SQL, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";

/*
 * Each party's contract page, by side (as the public body that awarded them, or as a supplier):
 * totals by procedure, by year, by CPV division and in consortium, its name, its top counterparts
 * and its newest contracts. Recomputed for everyone after each weekly import (refreshPartyStats)
 * and only read by GET /contracts/parties/:nif: nothing is added up on a request.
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
  name: string | null;
  country: string | null;
  counterparts: { key: string; label: string; count: number; total: number; country: string | null }[];
  latestIds: string[];
}

/** Euros rounded to cents, as the other contract totals. */
const euros = (column: SQL) => sql`round(coalesce(sum(${column}), 0)::numeric, 2)::float8`;
const DIRECT = sql`('direct_award', 'direct_award_simplified')`;

// Everyone's at once: contracts with several suppliers found in one pass (a subquery per row
// read contract_parties 1.4 million times).
const statsQuery = sql`
  with consortia as materialized (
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
  ),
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
  name: string | null; country: string | null; counterparts: PartyStats["counterparts"]; latest_ids: string[];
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
  name: r.name,
  country: r.country,
  counterparts: r.counterparts,
  latestIds: r.latest_ids,
});

/** Recomputes everyone's pages in one transaction: readers see the old ones until it commits. */
export const refreshPartyStats = async (db: Db) => {
  let rows = 0;
  await db.transaction(async (tx) => {
    // Its sorts and hashes cover millions of rows: in memory rather than temp files, for this one transaction.
    await tx.execute(sql`set local work_mem = '64MB'`);
    await tx.execute(sql`delete from contract_party_stats`);
    const inserted = await tx.execute(sql`
      insert into contract_party_stats (nif, role, count, total, direct_awards, direct_award_total, by_procedure, by_year, by_cpv,
        consortium_count, consortium_total)
      ${statsQuery}`);
    rows = inserted.rowCount ?? 0;

    // The name it most often appears under, and its most common country, whichever side.
    await tx.execute(sql`
      update contract_party_stats s set name = n.name, country = n.country
      from (
        select distinct on (x.nif) x.nif, x.name, k.country
        from (select nif, name, count(*) as uses from contract_parties where nif <> '' group by nif, name) x
        join (select nif, mode() within group (order by country) as country from contract_parties where nif <> '' group by nif) k using (nif)
        order by x.nif, x.uses desc, x.name
      ) n
      where s.nif = n.nif`);

    // The ten on the other side it has the most euros with.
    await tx.execute(sql`
      update contract_party_stats s set counterparts = x.list
      from (
        select nif, role, jsonb_agg(jsonb_build_object('key', key, 'label', label, 'count', count, 'total', total, 'country', country)
          order by rank) as list
        from (
          select *, row_number() over (partition by nif, role order by total desc, key) as rank
          from (
            select p.nif, p.role, o.nif as key, max(o.name) as label, count(*)::int as count, ${euros(sql`c.price`)} as total,
              mode() within group (order by o.country) as country
            from contract_parties p
            join contracts c on c.id = p.contract_id
            join contract_parties o on o.contract_id = p.contract_id and o.role <> p.role and o.nif <> ''
            where p.nif <> ''
            group by p.nif, p.role, o.nif
          ) pairs
        ) ranked
        where rank <= 10
        group by nif, role
      ) x
      where s.nif = x.nif and s.role = x.role`);

    // Its ten newest contracts, either side.
    await tx.execute(sql`
      update contract_party_stats s set latest_ids = l.ids
      from (
        select nif, array_agg(id order by rank) as ids
        from (
          select nif, id, row_number() over (partition by nif order by published_at desc, id desc) as rank
          from (select distinct p.nif, c.id, c.published_at from contract_parties p join contracts c on c.id = p.contract_id where p.nif <> '') x
        ) ranked
        where rank <= 10
        group by nif
      ) l
      where s.nif = l.nif`);
  });
  return rows;
};

/** One party's page, as last computed: no rows when it has no contracts or nothing was computed yet. */
export const partyStatsFor = async (db: Db, nif: string): Promise<PartyStats[]> => {
  const stored = await db.execute<Row>(sql`
    select nif, role, count, total, direct_awards, direct_award_total, by_procedure, by_year, by_cpv, consortium_count, consortium_total,
      name, country, counterparts, latest_ids
    from contract_party_stats where nif = ${nif}`);
  return stored.rows.map(fromRow);
};

/**
 * Whether a NIF is a private person's: Portuguese personal NIFs start with 1, 2 or 3, or 45 for
 * non-residents. Companies and public bodies start with 5 to 9. BASE usually leaves people's NIF out.
 */
export const isPersonNif = (nif: string) => /^(?:[123]\d{8}|45\d{7})$/.test(nif);
