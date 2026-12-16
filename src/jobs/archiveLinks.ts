import { loadDatabaseConfig } from "../config.js";
import { createDb } from "../db/client.js";
import { archiveKeysFromEnv, createArchives } from "../archive/archives.js";
import { archiveProgress, runArchive } from "../archive/run.js";
import { createPoliteClient } from "../ingestion/politeClient.js";

/*
 * Archives every outside link the site shows and checks that it still works (docs/archive.md).
 * Hourly from the politicando-archive cron. Each run does a bounded amount of each step, so the
 * backfill of old news spreads over days on its own.
 *
 *   npm run archive
 *
 * ARCHIVE_ORG_ACCESS_KEY / ARCHIVE_ORG_SECRET_KEY: archive.org keys, to ask the Wayback Machine
 * for new copies. Without them, existing copies are only looked up.
 */

const { db, pool } = createDb(loadDatabaseConfig().DATABASE_URL);
try {
  const archives = createArchives({ keys: archiveKeysFromEnv() });
  if (!archives.canSave) console.warn("No archive.org keys: Wayback copies are looked up, not made");
  const result = await runArchive(db, { archives, client: createPoliteClient() });
  console.log(JSON.stringify(result));
  // Progress, for the backfill: how many links have each copy, and news items not reached yet.
  console.log(JSON.stringify({ progress: await archiveProgress(db) }));
} catch (error) {
  console.error("Archive run failed:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
