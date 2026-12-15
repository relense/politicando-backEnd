import { loadParliamentConfig } from "../config.js";
import { createDb } from "../db/client.js";
import { createPoliteClient } from "../ingestion/politeClient.js";
import { isSourceOutage } from "../ingestion/retry.js";
import { fillInitiativeTexts } from "../parliament/initiativeText.js";
import { initiativeSummarizerFromEnv, summarizeInitiatives } from "../parliament/initiativeSummary.js";
import { storeFromEnv } from "../storage/objectStore.js";
import { mirrorImages } from "../storage/mirrorImages.js";
import { linkStoredArticles } from "../parliament/linkNews.js";
import { createOpenDataClient } from "../parliament/openData.js";
import { syncParliament } from "../parliament/sync.js";
import { resolvePredictions } from "../predictions/index.js";
import { openVoteRounds } from "../predictions/rounds.js";
import { createRevalidator } from "../revalidate.js";
import { recordImport, type ImportedFile } from "../sources/importLog.js";
import type { Dataset } from "../parliament/openData.js";
import { startRun } from "./runLog.js";
import { WATCHED } from "./watched.js";

/** How far back to look for news that new initiatives or deputies now match. */
const RELINK_DAYS = 30;

const config = loadParliamentConfig();
const { db, pool } = createDb(config.DATABASE_URL);
// Whether this run changed anything, in the run log (src/jobs/runLog.ts).
const run = await startRun(db, "parliament-sync", WATCHED["parliament-sync"]());

/** Each step on its own: one failing doesn't skip the others, but still fails the run (a source outage doesn't). */
const step = async (name: string, run: () => Promise<unknown>) => {
  try {
    const result = await run();
    if (result !== undefined) console.log(JSON.stringify({ [name]: result }));
  } catch (error) {
    // parlamento.pt down or republishing: tomorrow's run tries again, so it isn't a failed run.
    if (isSourceOutage(error)) {
      console.warn(`${name} skipped, the source is unavailable: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    console.error(`${name} failed:`, error);
    process.exitCode = 1;
  }
};

try {
  await step("parliament", async () => {
    const read: { dataset: Dataset; file: ImportedFile; records: number | null }[] = [];
    const client = createOpenDataClient({ legislature: config.PARLIAMENT_LEGISLATURE, onFile: (dataset, file, records) => read.push({ dataset, file, records }) });
    const stats = await syncParliament(db, client);
    // Each file this import read, in the import log (src/sources/importLog.ts).
    for (const r of read) await recordImport(db, { source: "parliament", dataset: `${r.dataset}-${config.PARLIAMENT_LEGISLATURE}`, file: r.file, records: r.records });
    for (const warning of stats.warnings) console.warn(`Warning: ${warning}`);
    return { ...stats, warnings: stats.warnings.length };
  });
  // The open data no longer links each initiative's text: read it from the initiative's page.
  await step("initiativeTexts", () => fillInitiativeTexts(db, createPoliteClient()));
  // «O que propõe» for initiatives whose text we now have (Claude Haiku; needs ANTHROPIC_API_KEY).
  const summarizer = initiativeSummarizerFromEnv();
  if (summarizer) await step("initiativeSummaries", () => summarizeInitiatives(db, { client: createPoliteClient(), summarizer }));
  else console.warn("initiativeSummaries skipped: no ANTHROPIC_API_KEY");
  // Deputies', the Government's, the President's and the podcast's photos, copied to our CDN.
  const store = storeFromEnv();
  if (store) await step("cdnImages", () => mirrorImages(db, { client: createPoliteClient(), store }));
  else console.warn("cdnImages skipped: no R2_* settings, so photos keep their source addresses");
  // New initiatives and deputies can match news the scanner already stored.
  const since = new Date(Date.now() - RELINK_DAYS * 24 * 60 * 60 * 1000);
  await step("relinked", () => linkStoredArticles(db, { since }));
  // "Passa ou chumba?": settle what the new votes decided, and tell the readers.
  await step("predictions", () => resolvePredictions(db));
  await step("voteRounds", () => openVoteRounds(db));
  // Photos show on the people, Government and podcast pages too.
  await step("revalidate", () => createRevalidator()(["parliament", "predictions", "news", ...(store ? (["government", "podcast"] as const) : [])]));
} finally {
  await run.finish();
  await pool.end();
}
