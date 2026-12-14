import { loadParliamentConfig } from "../config.js";
import { createDb } from "../db/client.js";
import { createPoliteClient } from "../ingestion/politeClient.js";
import { initiativeSummarizerFromEnv, summarizeInitiatives } from "../parliament/initiativeSummary.js";
import { createRevalidator } from "../revalidate.js";

/*
 * «O que propõe» for initiatives, by hand: the daily parliament sync writes up to 150. For the
 * backlog (about $0.001 each with Claude Haiku):
 *
 *   node dist/jobs/initiativeSummaries.js               150 initiatives, newest first
 *   node dist/jobs/initiativeSummaries.js --limit=2000
 */
const config = loadParliamentConfig();
const limitArg = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1]);
const limit = Number.isInteger(limitArg) && limitArg > 0 ? limitArg : 150;
const summarizer = initiativeSummarizerFromEnv();
if (!summarizer) {
  console.error("Set ANTHROPIC_API_KEY to write summaries");
  process.exit(1);
}
const { db, pool } = createDb(config.DATABASE_URL);
try {
  const result = await summarizeInitiatives(db, { client: createPoliteClient(), summarizer, limit });
  console.log(JSON.stringify(result));
  if (result.summarized > 0) await createRevalidator()(["parliament"]);
} catch (error) {
  console.error("Initiative summaries failed:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
