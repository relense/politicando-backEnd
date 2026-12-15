import { syncAgenda } from "../agenda/sync.js";
import { loadParliamentConfig } from "../config.js";
import { createDb } from "../db/client.js";
import { createOpenDataClient } from "../parliament/openData.js";
import { openVoteRounds } from "../predictions/rounds.js";
import { createRevalidator } from "../revalidate.js";
import { startRun } from "./runLog.js";
import { WATCHED } from "./watched.js";

/** Imports the political calendar: the parliament's, the President's and the European Parliament's. */
const config = loadParliamentConfig();
const { db, pool } = createDb(config.DATABASE_URL);
// Whether this run changed anything, in the run log (src/jobs/runLog.ts).
const run = await startRun(db, "agenda", WATCHED["agenda"]());

try {
  let failed: [string, unknown][] = [];
  try {
    const results = await syncAgenda(db, { parliament: createOpenDataClient({ legislature: config.PARLIAMENT_LEGISLATURE, timeoutMs: 60_000 }) });
    console.log(JSON.stringify(results));
    failed = Object.entries(results).filter(([, r]) => r && typeof r === "object" && "error" in r);
  } catch (error) {
    console.error("Agenda sync failed:", error);
    process.exitCode = 1;
  }
  // Votes on the plenary agenda within the week open for "Passa ou chumba?", with a megathread.
  try {
    console.log(JSON.stringify({ voteRounds: await openVoteRounds(db) }));
  } catch (error) {
    console.error("Vote rounds failed:", error);
    process.exitCode = 1;
  }
  await createRevalidator()(["agenda", "predictions"]);
  for (const [source, r] of failed) {
    const { error, unavailable } = r as { error: string; unavailable?: boolean };
    // A source that was down is tried again at the next run: a warning, not a failed run.
    if (unavailable) console.warn(`Agenda source ${source} skipped, it is unavailable: ${error}`);
    else {
      console.error(`Agenda source ${source} failed: ${error}`);
      process.exitCode = 1;
    }
  }
} finally {
  await run.finish();
  await pool.end();
}
