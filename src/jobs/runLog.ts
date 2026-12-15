import { is, sql, type SQL } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import type { Db } from "../db/client.js";
import { jobRuns } from "../db/schema.js";

/*
 * The run log (job_runs): after each scheduled run, whether the data the job keeps changed. Jobs
 * save most rows again on every run whatever the source said, so counting writes says nothing:
 * instead each of the job's tables is fingerprinted before and after the run, leaving out the
 * columns a run touches anyway (when it last looked, generated ids). A week or two of rows shows
 * how often each source really updates, so the schedules in render.yaml can follow
 * (`npm run jobs:report`).
 */

/** Bookkeeping, not content: a run sets these even when nothing changed. */
const BOOKKEEPING = /^(created|updated|checked|text_checked|synced|fetched|imported|tried|seen|last_seen)_at$/;

/** The columns that make up a table's content, less any the job says readers change (votes). */
export const contentColumns = (table: PgTable, ignore: string[] = []) =>
  getTableConfig(table).columns.filter((c) => !c.generatedIdentity && !BOOKKEEPING.test(c.name) && !ignore.includes(c.name)).map((c) => c.name);

interface Fingerprint {
  rows: number;
  hash: string;
}

/**
 * A table, or part of one: one source's rows of a table several sources share, or only recent
 * rows of a big table (`where` must not depend on the time it runs, or before and after differ).
 * `ignore` leaves out columns readers change (votes), which aren't the source changing.
 */
export type Watched = PgTable | { label: string; table: PgTable; where?: SQL; ignore?: string[] };

/** Every watched entry as a part (a whole table is the part with no filter). Not `"label" in w`: tables expose their columns, and some have one called label. */
const asPart = (w: Watched) => (is(w, PgTable) ? { label: getTableConfig(w).name, table: w, where: undefined, ignore: [] } : w);

/** Row count and a hash of every row's content, in an order that doesn't depend on storage. */
export const fingerprint = async (db: Db, watched: Watched): Promise<Fingerprint> => {
  const { table, where: filter, ignore } = asPart(watched);
  const where = filter ? sql` where ${filter}` : sql``;
  const columns = sql.join(contentColumns(table, ignore).map((c) => sql.identifier(c)), sql`, `);
  const result = await db.execute<{ rows: number; hash: string | null }>(
    sql`select count(*)::int as rows, md5(string_agg(h, '' order by h)) as hash from (select md5(row(${columns})::text) as h from ${table}${where}) s`,
  );
  const row = result.rows[0]!;
  return { rows: row.rows, hash: row.hash ?? "" };
};

const fingerprints = async (db: Db, tables: Watched[]) => {
  const out = new Map<string, Fingerprint>();
  for (const table of tables) out.set(asPart(table).label, await fingerprint(db, table));
  return out;
};

/**
 * Fingerprints the job's tables now; `finish()` (in the job's `finally`, before the pool closes)
 * fingerprints them again and adds the run's row. Best effort: the log never fails the job, but a
 * failure to write it is reported.
 */
export const startRun = async (db: Db, job: string, tables: Watched[]) => {
  const startedAt = new Date();
  let before: Map<string, Fingerprint> | null = null;
  try {
    before = await fingerprints(db, tables);
  } catch (error) {
    console.error(`Run log (${job}):`, error instanceof Error ? error.message : error);
  }
  return {
    finish: async () => {
      if (!before) return;
      try {
        const after = await fingerprints(db, tables);
        const changedTables = [...after].flatMap(([table, now]) => {
          const was = before!.get(table)!;
          return was.hash === now.hash ? [] : [{ table, rowsBefore: was.rows, rowsAfter: now.rows }];
        });
        const failed = process.exitCode !== undefined && process.exitCode !== 0;
        await db.insert(jobRuns).values({ job, startedAt, finishedAt: new Date(), failed, changed: changedTables.length > 0, changedTables });
        console.log(JSON.stringify({ runLog: { changed: changedTables.map((t) => t.table) } }));
      } catch (error) {
        console.error(`Run log (${job}):`, error instanceof Error ? error.message : error);
      }
    },
  };
};
