import { type SQL, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { CONTRACTS_DATASET_URL, PROCEDURES, type ProcedureKind, baseContractUrl } from "../../contracts/base.js";
import { isPersonNif, partyStatsFor, type PartyStats } from "../../contracts/partyStats.js";
import type { Db } from "../../db/client.js";
import { ApiError, notFound } from "../../errors.js";
import { errorSchema } from "../shared.js";
import { cacheKey, createVersionedCache } from "./cache.js";

const procedureKinds = PROCEDURES.map((p) => p.kind) as [ProcedureKind, ...ProcedureKind[]];
const procedureByKind = new Map(PROCEDURES.map((p) => [p.kind, p]));
const procedureLabel = (kind: string) => procedureByKind.get(kind as ProcedureKind)?.label ?? kind;

const nifSchema = z.string().regex(/^[A-Za-z0-9-]{1,20}$/);

const filtersSchema = z.object({
  procedure: z.enum(procedureKinds).optional().describe("Procedure kind; see GET /contracts/procedures"),
  entity: nifSchema.optional().describe("NIF of the public body that awarded it"),
  supplier: nifSchema.optional().describe("NIF of the company (or person) it went to"),
  place: z
    .string()
    .regex(/^LOCAL-\d{6}$/)
    .optional()
    .describe("Municipality or district key (places.key, e.g. LOCAL-060300) where it is carried out"),
  q: z.string().trim().min(2).max(200).optional().describe("Words in the contract's object"),
  from: z.iso.date().optional().describe("Published on or after"),
  to: z.iso.date().optional().describe("Published on or before"),
  minPrice: z.coerce.number().min(0).optional().describe("Price in euros, without VAT"),
  cpv: z
    .string()
    .regex(/^(?:\d{2}|\d{5}|\d{8}(?:-\d)?)$/)
    .optional()
    .describe('Main CPV: a division (first 2 digits, "72"), a category (first 5, "72200") or a full code ("72000000-5" or "72000000")'),
});
type Filters = z.infer<typeof filtersSchema>;

const conditionsOf = (f: Filters): SQL => {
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

const partySchema = z.object({
  nif: z.string().describe('"" for a private individual, and when BASE publishes none'),
  name: z.string(),
  person: z.boolean().describe("A private individual (a personal Portuguese NIF): their NIF is never sent"),
});

/** A private individual: a personal NIF (1, 2, 3 or 45), from Portugal or of unknown country. */
const isPerson = (nif: string, country: string | null) => isPersonNif(nif) && (country === null || country === "PRT");
/** A party as sent: a private individual keeps their name, never their NIF. */
const partyOut = (nif: string, name: string, country: string | null) =>
  isPerson(nif, country) ? { nif: "", name, person: true } : { nif, name, person: false };
/** A ranking row keyed by NIF: a private individual keeps the row, without the NIF. */
const groupOut = <T extends { key: string; country: string | null }>({ country, ...row }: T) =>
  isPerson(row.key, country) ? { ...row, key: "", person: true } : { ...row, person: false };
const procedureSchema = z.object({
  kind: z.enum(procedureKinds),
  label: z.string(),
  published: z.string().describe("The procedure exactly as published"),
});

const summarySchema = z.object({
  id: z.string(),
  object: z.string().describe("What was contracted, as published"),
  procedure: procedureSchema,
  contractTypes: z.array(z.string()).describe('e.g. "Aquisição de serviços", "Empreitadas de obras públicas"'),
  price: z.number().describe("Euros, without VAT"),
  publishedAt: z.string(),
  signedAt: z.string().nullable(),
  cpv: z.object({ code: z.string(), description: z.string().nullable() }).nullable().describe("Main EU procurement category"),
  entities: z.array(partySchema).describe("Public bodies that awarded it (usually one)"),
  suppliers: z.array(partySchema).describe("Who it went to"),
  places: z.array(z.string()).describe('Where it is carried out, as published: "Portugal, Coimbra, Coimbra"'),
  baseUrl: z.string().describe("The contract on base.gov.pt"),
});

type Row = {
  id: string; object: string; procedure_kind: ProcedureKind; procedure: string; contract_types: string[]; price: number;
  published_at: string; signed_at: string | null; places: string[]; cpv: string | null; cpv_description: string | null;
};

const cursorSchema = z.object({ v: z.union([z.string(), z.number()]), id: z.string(), p: z.string().optional() });
/** A real calendar day, as Postgres will read it ("2026-02-31" isn't). */
const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const encodeCursor = (cursor: z.infer<typeof cursorSchema>) => Buffer.from(JSON.stringify(cursor)).toString("base64url");
const decodeCursor = (value: string) => {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString()));
  } catch {
    throw new ApiError(400, "invalid_cursor", "The cursor is not valid");
  }
};

const groupSchema = z.object({
  key: z.string(),
  label: z.string(),
  count: z.number(),
  total: z.number().describe("Sum of prices, euros without VAT"),
});
const partyGroupSchema = groupSchema.extend({
  key: z.string().describe('The NIF; "" for a private individual'),
  person: z.boolean().describe("A private individual: their NIF is never sent"),
});

const totalsSchema = z.object({ count: z.number(), total: z.number() });
const sideSchema = z.object({
  count: z.number(),
  total: z.number(),
  directAwards: z.number().describe("Ajustes diretos, simplified ones included"),
  directAwardTotal: z.number().describe("Euros in those ajustes diretos"),
  byProcedure: z.array(totalsSchema.extend({ kind: z.enum(procedureKinds), label: z.string() })).describe("Biggest total first"),
  byYear: z.array(totalsSchema.extend({ year: z.number() })).describe("By signing date (publication date when there is none), oldest first; years we imported"),
  byCpv: z
    .array(totalsSchema.extend({ division: z.string().nullable().describe("The main CPV's first 2 digits; null without one") }))
    .describe("Biggest total first"),
  consortium: totalsSchema.describe("Contracts with more than one supplier, each counted in full"),
  counterparts: z.array(partyGroupSchema),
});

const statsBy = z.enum(["year", "month", "procedure", "entity", "supplier", "municipality", "district"]);
const proceduresQuery = filtersSchema.omit({ procedure: true });
const statsQuery = filtersSchema.extend({
  by: statsBy,
  order: z.enum(["total", "count"]).default("total").describe("For entity, supplier and places: biggest first by this"),
  limit: z.coerce.number().int().min(1).max(100).default(20).describe("For entity, supplier and places"),
});

/** What the contracts page asks for with no filters: kept ready, so nobody waits for it. */
const WARM = {
  procedures: [{}],
  stats: [{ by: "year" }, { by: "entity", limit: "8" }, { by: "supplier", limit: "8" }, { by: "municipality", limit: "8" }],
};

export interface ContractRoutesOptions {
  /** Compute the contracts page's default totals at start and after every import (the server; not tests). */
  warm?: boolean;
  /** How often to look for a new import, in ms (default every request: tests change data often). */
  recheckMs?: number;
}

export const contractRoutes =
  (db: Db, { warm = false, recheckMs = 0 }: ContractRoutesOptions = {}): FastifyPluginAsyncZod =>
  async (app) => {
    // Totals and charts scan every contract, and the data only changes when the weekly import
    // runs: keep the answers until contract_imports says there's new data.
    const version = async () =>
      (await db.execute<{ v: string | null }>(sql`select max(imported_at)::text as v from contract_imports`)).rows[0]?.v ?? "none";
    const cache = createVersionedCache<unknown>({ version, checkEveryMs: recheckMs });
    // Answers for one contract or one company (similar contracts, a party's page): a crawl makes
    // thousands of them, so they're kept apart and can't push the totals above out of memory.
    const pageCache = createVersionedCache<unknown>({ version, checkEveryMs: recheckMs, max: 1_000 });
    const cached = <T>(name: string, query: Record<string, unknown>, compute: () => Promise<T>) =>
      cache.get(cacheKey(name, query), compute) as Promise<T>;
    const pageCached = <T>(name: string, query: Record<string, unknown>, compute: () => Promise<T>) =>
      pageCache.get(cacheKey(name, query), compute) as Promise<T>;

    // The heavy reads (totals, charts, similar contracts, a party's page) scan thousands to millions
    // of rows: only a few run at once, and past a short queue the answer is 503 busy, so a crawl
    // can't take every database connection. Cached answers don't wait.
    const HEAVY_AT_ONCE = 3;
    const HEAVY_QUEUE = 30;
    let running = 0;
    const waiting: (() => void)[] = [];
    const heavy = async <T>(run: () => Promise<T>): Promise<T> => {
      if (running < HEAVY_AT_ONCE) running++;
      else if (waiting.length >= HEAVY_QUEUE) throw new ApiError(503, "busy", "The server is busy; try again shortly");
      // A finished query hands its slot straight to the next in the queue.
      else await new Promise<void>((resolve) => waiting.push(resolve));
      try {
        return await run();
      } finally {
        const next = waiting.shift();
        if (next) next();
        else running--;
      }
    };

    if (warm) {
      const fill = async () => {
        try {
          // One after another: they're the heaviest queries there are.
          for (const q of WARM.procedures) await procedureTotals(proceduresQuery.parse(q));
          for (const q of WARM.stats) await stats(statsQuery.parse(q));
        } catch (error) {
          app.log.warn({ err: error }, "Couldn't precompute the contracts totals");
        }
      };
      // After a deploy, and whenever the weekly import lands (checked every 10 minutes).
      app.addHook("onReady", async () => void fill());
      const timer = setInterval(() => {
        cache.refresh(true).then(
          async (changed) => {
            if (changed) await fill();
          },
          () => {},
        );
      }, 10 * 60_000);
      timer.unref();
      app.addHook("onClose", async () => clearInterval(timer));
    }

    const partiesOf = async (ids: string[]) => {
      const map = new Map<string, { entities: z.infer<typeof partySchema>[]; suppliers: z.infer<typeof partySchema>[] }>();
      if (ids.length === 0) return map;
      const rows = await db.execute<{ contract_id: string; role: string; nif: string; name: string; country: string | null }>(sql`
        select contract_id, role, nif, name, country from contract_parties
        where contract_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
        order by contract_id, role, position`);
      for (const r of rows.rows) {
        const entry = map.get(r.contract_id) ?? { entities: [], suppliers: [] };
        (r.role === "entity" ? entry.entities : entry.suppliers).push(partyOut(r.nif, r.name, r.country));
        map.set(r.contract_id, entry);
      }
      return map;
    };

    const summaries = async (rows: Row[]) => {
      const parties = await partiesOf(rows.map((r) => r.id));
      return rows.map((r) => ({
        id: r.id,
        object: r.object,
        procedure: { kind: r.procedure_kind, label: procedureLabel(r.procedure_kind), published: r.procedure },
        contractTypes: r.contract_types,
        price: r.price,
        publishedAt: r.published_at,
        signedAt: r.signed_at,
        cpv: r.cpv ? { code: r.cpv, description: r.cpv_description } : null,
        entities: parties.get(r.id)?.entities ?? [],
        suppliers: parties.get(r.id)?.suppliers ?? [],
        places: r.places,
        baseUrl: baseContractUrl(r.id),
      }));
    };

    const summaryColumns = sql`c.id, c.object, c.procedure_kind, c.procedure, c.contract_types, c.price,
      c.published_at::text as published_at, c.signed_at::text as signed_at, c.places, c.cpv, c.cpv_description`;

    app.get(
      "/contracts",
      {
        schema: {
          tags: ["contracts"],
          summary: "Public contracts from BASE, newest, most expensive or closest in price first",
          querystring: filtersSchema.extend({
            sort: z
              .enum(["date", "price", "closest"])
              .default("date")
              .describe('"closest": nearest to `price` first, by ratio (2× and ½ are as far), then newest; leaves out contracts without a price'),
            price: z.coerce.number().positive().optional().describe("With sort=closest: the price to be close to, euros without VAT"),
            cursor: z.string().optional().describe("The nextCursor of the previous page"),
            limit: z.coerce.number().int().min(1).max(50).default(20),
          }),
          response: {
            200: z.object({ items: z.array(summarySchema), nextCursor: z.string().nullable() }),
            400: errorSchema,
            503: errorSchema,
          },
        },
      },
      async (request) => {
        const { sort, price, cursor, limit, ...filters } = request.query;
        if (sort === "closest") return pageCached("closest", { ...filters, price, cursor, limit }, () => heavy(() => closest(filters, price, cursor, limit)));
        const column = sort === "price" ? sql`c.price` : sql`c.published_at`;
        let after = sql`true`;
        if (cursor) {
          const c = decodeCursor(cursor);
          if (typeof c.v !== (sort === "price" ? "number" : "string") || (typeof c.v === "string" && !isDay(c.v))) throw new ApiError(400, "invalid_cursor", "The cursor is not valid");
          after = sort === "price" ? sql`(c.price, c.id) < (${c.v}::float8, ${c.id})` : sql`(c.published_at, c.id) < (${c.v}::date, ${c.id})`;
        }
        const rows = await db.execute<Row>(sql`
          select ${summaryColumns} from contracts c
          where ${conditionsOf(filters)} and ${after}
          order by ${column} desc nulls last, c.id desc nulls last
          limit ${limit + 1}`);
        const page = rows.rows.slice(0, limit);
        const last = page.at(-1);
        return {
          items: await summaries(page),
          nextCursor:
            rows.rows.length > limit && last ? encodeCursor({ v: sort === "price" ? last.price : last.published_at, id: last.id }) : null,
        };
      },
    );

    /** Nearest in price first: |ln(price / target)|, then newest. The cursor carries the distance, the date and the id. */
    async function closest(filters: Filters, price: number | undefined, cursor: string | undefined, limit: number) {
      if (price === undefined) throw new ApiError(400, "price_required", "sort=closest needs a price");
      const distance = sql`abs(ln(c.price / ${price}::float8))`;
      let after = sql`true`;
      if (cursor) {
        const c = decodeCursor(cursor);
        if (typeof c.v !== "number" || typeof c.p !== "string" || !isDay(c.p)) throw new ApiError(400, "invalid_cursor", "The cursor is not valid");
        after = sql`(${distance} > ${c.v}::float8 or (${distance} = ${c.v}::float8 and (c.published_at, c.id) < (${c.p}::date, ${c.id})))`;
      }
      const rows = await db.execute<Row & { distance: number }>(sql`
        select ${summaryColumns}, ${distance} as distance from contracts c
        where ${conditionsOf(filters)} and c.price > 0 and ${after}
        order by distance, c.published_at desc, c.id desc
        limit ${limit + 1}`);
      const page = rows.rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: await summaries(page),
        nextCursor: rows.rows.length > limit && last ? encodeCursor({ v: last.distance, p: last.published_at, id: last.id }) : null,
      };
    }

    app.get(
      "/contracts/procedures",
      {
        schema: {
          tags: ["contracts"],
          summary: "Procedure kinds explained, with how many contracts and euros each accounts for",
          querystring: proceduresQuery,
          response: {
            200: z.object({
              items: z.array(z.object({ kind: z.enum(procedureKinds), label: z.string(), plain: z.string(), count: z.number(), total: z.number() })),
            }),
            400: errorSchema,
          },
        },
      },
      async (request) => procedureTotals(request.query),
    );

    app.get(
      "/contracts/stats",
      {
        schema: {
          tags: ["contracts"],
          summary: "Contract counts and totals grouped by year, month, procedure, entity, supplier or place",
          querystring: statsQuery,
          response: {
            200: z.object({
              by: statsBy,
              items: z.array(
                groupSchema.extend({
                  person: z.boolean().optional().describe('by=entity and by=supplier: a private individual, sent with key ""'),
                }),
              ),
              totals: z.object({ count: z.number(), total: z.number() }),
              updatedAt: z.string().nullable().describe("When the newest data was imported"),
              years: z.array(z.number()).describe("The years we have, complete (the current one so far)"),
              source: z.string(),
            }),
            400: errorSchema,
          },
        },
      },
      async (request) => stats(request.query),
    );

    async function procedureTotals(query: z.infer<typeof proceduresQuery>) {
      return cached("procedures", query, () => heavy(async () => {
        const rows = await db.execute<{ kind: string; count: number; total: number }>(sql`
          select c.procedure_kind as kind, count(*)::int as count, round(coalesce(sum(c.price), 0)::numeric, 2)::float8 as total
          from contracts c where ${conditionsOf(query)} group by 1`);
        const byKind = new Map(rows.rows.map((r) => [r.kind, r]));
        return {
          items: PROCEDURES.map((p) => ({ ...p, count: byKind.get(p.kind)?.count ?? 0, total: byKind.get(p.kind)?.total ?? 0 })),
        };
      }));
    }

    async function stats(query: z.infer<typeof statsQuery>) {
      return cached("stats", query, () => heavy(async () => {
        const { by, order, limit, ...filters } = query;
        const where = conditionsOf(filters);
        const top = sql`order by ${order === "count" ? sql`count` : sql`total`} desc, key limit ${limit}`;
        const aggregates = sql`count(*)::int as count, round(coalesce(sum(c.price), 0)::numeric, 2)::float8 as total`;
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
          const role = by;
          statement = sql`select p.nif as key, max(p.name) as label, ${aggregates},
              mode() within group (order by p.country) as country
            from contracts c join contract_parties p on p.contract_id = c.id and p.role = ${role}
            where ${where} and p.nif <> '' group by p.nif ${top}`;
        } else {
          statement = sql`select pl.key, max(pl.name) as label, ${aggregates}
            from contracts c cross join unnest(c.place_keys) as k(key) join places pl on pl.key = k.key and pl.level = ${by}
            where ${where} group by pl.key ${top}`;
        }
        // One after another (one connection, not four); the totals are the same for every grouping
        // of the same filters, so they're computed once for all of them.
        const rows = await db.execute<z.infer<typeof groupSchema> & { country?: string | null }>(statement);
        const totals = await cached("totals", filters, () => db.execute<{ count: number; total: number }>(sql`select ${aggregates} from contracts c where ${where}`));
        const imports = await db.execute<{ at: string | null; years: number[] }>(
          sql`select max(imported_at)::text as at, coalesce(array_agg(year::int order by year), '{}') as years from contract_imports`,
        );
        return {
          by,
          items: rows.rows.map((r) =>
            by === "procedure" ? { ...r, label: procedureLabel(r.key) } : by === "entity" || by === "supplier" ? groupOut({ ...r, country: r.country ?? null }) : r,
          ),
          totals: totals.rows[0] ?? { count: 0, total: 0 },
          updatedAt: imports.rows[0]?.at ?? null,
          years: imports.rows[0]?.years ?? [],
          source: CONTRACTS_DATASET_URL,
        };
      }));
    }

    app.get(
      "/contracts/parties/:nif",
      {
        schema: {
          tags: ["contracts"],
          summary: "One public body or company: what it awarded, what it won, and with whom",
          params: z.object({ nif: nifSchema }),
          response: {
            200: z.object({
              nif: z.string(),
              name: z.string().describe("The name it most often appears under"),
              person: z.boolean().describe("Always false: a private individual's NIF answers 404"),
              asEntity: sideSchema,
              asSupplier: sideSchema,
              latest: z.array(summarySchema).describe("Its newest contracts, either side"),
            }),
            400: errorSchema,
            404: errorSchema,
          },
        },
      },
      async (request) => {
        // A big public body has tens of thousands of contracts: cached like the totals.
        const party = await pageCached("party", { nif: request.params.nif }, () => heavy(() => partyOf(request.params.nif)));
        if (!party) throw notFound("Contract party");
        return party;
      },
    );

    async function partyOf(nif: string) {
      const names = await db.execute<{ name: string; country: string | null }>(sql`
        select name, (select mode() within group (order by country) from contract_parties where nif = ${nif}) as country
        from contract_parties where nif = ${nif} group by name order by count(*) desc limit 1`);
      const found = names.rows[0];
      // A private individual has no page: their contracts show in the lists, under their name only.
      if (!found || isPerson(nif, found.country)) return null;
      const { name } = found;
      const stats = await partyStatsFor(db, nif);

      const side = async (role: "entity" | "supplier") => {
        const other = role === "entity" ? "supplier" : "entity";
        const counterparts = await db.execute<z.infer<typeof groupSchema> & { country: string | null }>(sql`
          select o.nif as key, max(o.name) as label, count(*)::int as count, round(coalesce(sum(c.price), 0)::numeric, 2)::float8 as total,
            mode() within group (order by o.country) as country
          from contract_parties p
          join contracts c on c.id = p.contract_id
          join contract_parties o on o.contract_id = p.contract_id and o.role = ${other} and o.nif <> ''
          where p.nif = ${nif} and p.role = ${role}
          group by o.nif order by total desc, key limit 10`);
        const s: PartyStats | undefined = stats.find((x) => x.role === role);
        return {
          count: s?.count ?? 0,
          total: s?.total ?? 0,
          directAwards: s?.directAwards ?? 0,
          directAwardTotal: s?.directAwardTotal ?? 0,
          byProcedure: (s?.byProcedure ?? []).map((p) => ({ kind: p.kind as ProcedureKind, label: procedureLabel(p.kind), count: p.count, total: p.total })),
          byYear: s?.byYear ?? [],
          byCpv: s?.byCpv ?? [],
          consortium: { count: s?.consortiumCount ?? 0, total: s?.consortiumTotal ?? 0 },
          counterparts: counterparts.rows.map(groupOut),
        };
      };

      // One after another: one connection per page, not three.
      const asEntity = await side("entity");
      const asSupplier = await side("supplier");
      const latest = await db.execute<Row>(sql`
        select ${summaryColumns} from contracts c
        where c.id in (select contract_id from contract_parties where nif = ${nif})
        order by c.published_at desc nulls last, c.id desc nulls last limit 10`);
      return { nif, name, person: false, asEntity, asSupplier, latest: await summaries(latest.rows) };
    }

    app.get(
      "/contracts/:id",
      {
        schema: {
          tags: ["contracts"],
          summary: "One contract, with everything BASE publishes about it that we keep",
          params: z.object({ id: z.string().regex(/^\d{1,12}$/) }),
          response: {
            200: summarySchema.extend({
              description: z.string().nullable().describe("Longer description, when different from the object"),
              procedureExplained: z.string().describe("What this kind of procedure means, in plain Portuguese"),
              basePrice: z.number().nullable().describe("The procedure's base price"),
              effectivePrice: z.number().nullable().describe("What was actually paid, once the contract closed"),
              deadlineDays: z.number().nullable(),
              municipalities: z.array(z.object({ key: z.string(), name: z.string() })),
              legalBasis: z.string().nullable(),
              directAwardReason: z.string().nullable().describe("For direct awards: why it wasn't opened to competition"),
              frameworkAgreement: z.string().nullable(),
              centralized: z.boolean().nullable(),
              invited: z.number().nullable().describe("Companies invited to bid, when listed"),
              documentsUrl: z.string().nullable().describe("Procedure documents, on the e-procurement platform"),
              status: z.string().nullable(),
            }),
            400: errorSchema,
            404: errorSchema,
          },
        },
      },
      async (request) => {
        const rows = await db.execute<
          Row & {
            description: string | null; base_price: number | null; effective_price: number | null; deadline_days: number | null; place_keys: string[]; legal_basis: string | null;
            direct_award_reason: string | null; framework_agreement: string | null; centralized: boolean | null;
            invited: number | null; documents_url: string | null; status: string | null;
          }
        >(sql`select ${summaryColumns}, c.description, c.base_price, c.effective_price,
            c.deadline_days, c.place_keys, c.legal_basis, c.direct_award_reason, c.framework_agreement, c.centralized,
            c.invited, c.documents_url, c.status
          from contracts c where c.id = ${request.params.id}`);
        const row = rows.rows[0];
        if (!row) throw notFound("Contract");
        const [summary] = await summaries([row]);
        const municipalities = row.place_keys.length
          ? (
              await db.execute<{ key: string; name: string }>(sql`
                select key, name from places where level = 'municipality'
                and key in (${sql.join(row.place_keys.map((k) => sql`${k}`), sql`, `)}) order by name`)
            ).rows
          : [];
        return {
          ...summary!,
          description: row.description,
          procedureExplained: procedureByKind.get(row.procedure_kind)?.plain ?? "",
          basePrice: row.base_price,
          effectivePrice: row.effective_price,
          deadlineDays: row.deadline_days,
          municipalities,
          legalBasis: row.legal_basis,
          directAwardReason: row.direct_award_reason,
          frameworkAgreement: row.framework_agreement,
          centralized: row.centralized,
          invited: row.invited,
          documentsUrl: row.documents_url,
          status: row.status,
        };
      },
    );
  };
