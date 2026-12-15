import { loadDatabaseConfig } from "../config.js";
import { createDb } from "../db/client.js";
import { syncGovernment } from "../government/sync.js";
import { createPoliteClient } from "../ingestion/politeClient.js";
import { isSourceOutage } from "../ingestion/retry.js";
import { linkStoredArticles } from "../parliament/linkNews.js";
import { syncWikidataLinks } from "../people/wikidata.js";
import { syncPresidency } from "../presidency/sync.js";
import { createRevalidator } from "../revalidate.js";
import { notingPages, recordImport } from "../sources/importLog.js";
import { PORTAL_SITEMAP } from "../government/portal.js";
import { BIOGRAPHY_URL } from "../presidency/presidents.js";
import { practiceWriterFromEnv, syncGovernmentPractice } from "../government/practice.js";
import { roleWriterFromEnv, syncGovernmentRoles } from "../government/roles.js";
import { secretaryWriterFromEnv, syncGovernmentDelegations, syncSecretaryRoles } from "../government/delegations.js";
import { startRun } from "./runLog.js";
import { WATCHED } from "./watched.js";

/** How far back to look for news that new members of the Government now match. */
const RELINK_DAYS = 30;

const config = loadDatabaseConfig();
const { db, pool } = createDb(config.DATABASE_URL);
// Whether this run changed anything, in the run log (src/jobs/runLog.ts).
const run = await startRun(db, "government-sync", WATCHED["government-sync"]());
const client = createPoliteClient();

// Every page read from the two official sites goes in the import log (src/sources/importLog.ts).
const pages = notingPages(client);

// Each step uses a different site: one failing doesn't stop the others.
const steps: [string, () => Promise<{ warnings: string[] }>][] = [
  [
    "Government",
    async () => {
      pages.take();
      const stats = await syncGovernment(db, pages.source);
      await recordImport(db, { source: "government", dataset: stats.government, file: { url: PORTAL_SITEMAP, files: pages.take() }, records: stats.positions });
      return stats;
    },
  ],
  // What each ministry and minister does, from the organic decree-law (written by a model: needs ANTHROPIC_API_KEY).
  [
    "Government roles",
    async () => {
      const writer = roleWriterFromEnv();
      if (!writer) return { skipped: "ANTHROPIC_API_KEY not set", warnings: [] };
      return syncGovernmentRoles(db, { client, writer });
    },
  ],
  // The despachos delegating powers in secretaries of state (Diário da República, 2.ª série).
  ["Government delegations", async () => syncGovernmentDelegations(db, { client })],
  // What each secretary of state does, from those despachos (written by a model: needs ANTHROPIC_API_KEY).
  [
    "Secretaries' roles",
    async () => {
      const writer = secretaryWriterFromEnv();
      if (!writer) return { skipped: "ANTHROPIC_API_KEY not set", warnings: [] };
      return syncSecretaryRoles(db, { writer });
    },
  ],
  // «Na prática»: the Government's news and communiqués, by member (the text needs ANTHROPIC_API_KEY; without it, the headline).
  ["Government in practice", async () => syncGovernmentPractice(db, { client, writer: practiceWriterFromEnv() })],
  [
    "President",
    async () => {
      // Only what this step reads (a failed step above logs nothing: its data wasn't imported).
      pages.take();
      const stats = await syncPresidency(db, pages.source);
      await recordImport(db, { source: "president", dataset: "biography", file: { url: BIOGRAPHY_URL, files: pages.take() }, records: stats.bioParagraphs });
      return stats;
    },
  ],
  // Official sites and social accounts of deputies and the Government (after the Government, whose members it links).
  ["Wikidata", async () => ({ ...(await syncWikidataLinks(db)), warnings: [] })],
];
try {
  for (const [name, run] of steps) {
    try {
      const stats = await run();
      for (const warning of stats.warnings) console.warn(`${name} warning: ${warning}`);
      console.log(JSON.stringify({ [name]: { ...stats, warnings: stats.warnings.length } }));
    } catch (error) {
      // The site down (portugal.gov.pt has maintenance windows): tomorrow's run tries again, so it isn't a failed run.
      if (isSourceOutage(error)) {
        console.warn(`${name} sync skipped, the source is unavailable: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      console.error(`${name} sync failed:`, error);
      process.exitCode = 1;
    }
  }
  // On its own too: a database error here mustn't skip telling the site.
  try {
    const since = new Date(Date.now() - RELINK_DAYS * 24 * 60 * 60 * 1000);
    console.log(JSON.stringify({ relinked: await linkStoredArticles(db, { since }) }));
  } catch (error) {
    console.error("Relinking news failed:", error);
    process.exitCode = 1;
  }
  await createRevalidator()(["government", "news"]);
} finally {
  await run.finish();
  await pool.end();
}
