import { parseArgs } from "node:util";
import { loadDatabaseConfig } from "../config.js";
import { createDb } from "../db/client.js";
import { createPoliteClient } from "../ingestion/politeClient.js";
import { scanLeadershipNews } from "../parties/watch/news.js";
import { leadershipReaderFromEnv } from "../parties/watch/reader.js";
import { checkPartySites } from "../parties/watch/sites.js";
import { startRun } from "./runLog.js";
import { WATCHED } from "./watched.js";

/*
 * The party leadership watch (docs/leadership-watch.md).
 *   --sites                 the monthly check of each party's own page (the politicando-leaders cron)
 *   --news --since=DATE     leadership news from DATE on (the ingest job does the last 3 days by itself)
 *   --limit=N               articles to read with --news (default 200)
 *   --dry-run               says what it would raise, and writes nothing
 */
const { values } = parseArgs({
  options: {
    sites: { type: "boolean", default: false },
    news: { type: "boolean", default: false },
    since: { type: "string" },
    limit: { type: "string", default: "200" },
    "dry-run": { type: "boolean", default: false },
  },
});

const reader = leadershipReaderFromEnv();
if (!reader) {
  console.error("ANTHROPIC_API_KEY isn't set: the leadership watch needs it");
  process.exit(1);
}
if (!values.sites && !values.news) {
  console.error("Say what to check: --sites and/or --news");
  process.exit(1);
}
const since = values.since ? new Date(values.since) : undefined;
if (since && Number.isNaN(since.getTime())) {
  console.error(`--since must be a date (YYYY-MM-DD), not ${values.since}`);
  process.exit(1);
}

const { db, pool } = createDb(loadDatabaseConfig().DATABASE_URL);
// Whether this run changed anything, in the run log (src/jobs/runLog.ts).
const run = await startRun(db, "leaders", WATCHED["leaders"]());
const client = createPoliteClient();
const dryRun = values["dry-run"];
try {
  if (values.news) {
    const result = await scanLeadershipNews(db, { reader, client, since, limit: Number(values.limit), dryRun });
    console.log(JSON.stringify({ ...result, decisions: undefined }));
    for (const d of result.decisions) console.log(`${d.action.padEnd(6)} ${d.party} ${d.status} ${d.person || "-"}: ${d.why} ${d.url}`);
  }
  if (values.sites) {
    const results = await checkPartySites(db, { reader, client, dryRun });
    for (const r of results) console.log(`${r.result.padEnd(10)} ${r.party}${r.raised ? " (sent to the inbox)" : ""}: ${r.detail}`);
  }
} catch (error) {
  console.error("Leadership watch failed:", error);
  process.exitCode = 1;
} finally {
  await run.finish();
  await pool.end();
}
