import { desc, gte } from "drizzle-orm";
import { loadDatabaseConfig } from "../config.js";
import { createDb } from "../db/client.js";
import { jobRuns } from "../db/schema.js";

/*
 * How often each scheduled job found something new, from the run log (src/jobs/runLog.ts).
 *
 *   npm run jobs:report                 the last 7 days
 *   npm run jobs:report -- 14           the last 14
 *   node dist/jobs/jobRunsReport.js     on Render (the API's Shell tab)
 */

const days = Number(process.argv[2] ?? 7);
if (!Number.isInteger(days) || days < 1) {
  console.error("Say how many days, e.g. 7");
  process.exit(1);
}

/** Lisbon time, as the schedules are read: "Tue 15 Dec 07:31". */
const when = (d: Date) =>
  d.toLocaleString("en-GB", { timeZone: "Europe/Lisbon", weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).replace(",", "");

const { db, pool } = createDb(loadDatabaseConfig().DATABASE_URL);
try {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const runs = await db.select().from(jobRuns).where(gte(jobRuns.startedAt, since)).orderBy(jobRuns.job, desc(jobRuns.startedAt));
  if (runs.length === 0) console.log(`No runs logged in the last ${days} days.`);
  for (const job of [...new Set(runs.map((r) => r.job))]) {
    const own = runs.filter((r) => r.job === job);
    const changed = own.filter((r) => r.changed);
    const failed = own.filter((r) => r.failed).length;
    console.log(`\n${job}: ${own.length} runs, ${changed.length} with changes${failed ? `, ${failed} failed` : ""}`);
    const byTable = new Map<string, number>();
    for (const r of changed) for (const t of r.changedTables) byTable.set(t.table, (byTable.get(t.table) ?? 0) + 1);
    for (const [table, n] of [...byTable].sort((a, b) => b[1] - a[1])) console.log(`  ${table}: changed in ${n} runs`);
    for (const r of changed) {
      const tables = r.changedTables.map((t) => `${t.table}${t.rowsAfter !== t.rowsBefore ? ` (${t.rowsBefore}→${t.rowsAfter} rows)` : ""}`);
      console.log(`  ${when(r.startedAt)}  ${tables.join(", ")}`);
    }
  }
} finally {
  await pool.end();
}
