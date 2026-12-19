import { eq, inArray, sql } from "drizzle-orm";
import { loadDatabaseConfig } from "../config.js";
import { createDb } from "../db/client.js";
import { contractImports } from "../db/schema.js";
import { contractFileRecords, fetchContractFiles, importContracts } from "../contracts/import.js";
import { refreshContractAnswers } from "../contracts/answers.js";
import { refreshPartyStats } from "../contracts/partyStats.js";
import { createRevalidator } from "../revalidate.js";
import { recordImport, type ImportedFile } from "../sources/importLog.js";
import { startRun } from "./runLog.js";
import { WATCHED } from "./watched.js";

/*
 * Imports public contracts from BASE's open data (one file per year, regenerated weekly).
 * Run it weekly from the host's cron; it re-imports the current and previous year, since
 * contracts are often published months after they are signed. Then it recomputes each party's
 * totals (contract_party_stats) and the contracts page's totals and rankings (contract_answers,
 * src/contracts/answers.ts), also when those tables are still empty.
 *
 *   npm run contracts:import                  this year and last year
 *   npm run contracts:import -- 2019 2020     those years
 *   npm run contracts:import -- --from=2012   every year since 2012 (about 2 million contracts)
 *   npm run contracts:import -- --refresh     re-import files even if they haven't changed
 *
 * Needs the `unzip` command on the host.
 */
const args = process.argv.slice(2);
const thisYear = new Date().getFullYear();
const from = Number(args.find((a) => a.startsWith("--from="))?.slice(7) ?? NaN);
const listed = args.filter((a) => /^\d{4}$/.test(a)).map(Number);
const years = new Set(
  listed.length > 0
    ? listed
    : Number.isInteger(from)
      ? Array.from({ length: thisYear - from + 1 }, (_, i) => from + i)
      : [thisYear - 1, thisYear],
);

const config = loadDatabaseConfig();
const { db, pool } = createDb(config.DATABASE_URL);
// Whether this run changed anything, in the run log (src/jobs/runLog.ts).
const run = await startRun(db, "contracts", WATCHED["contracts"]());

const imported: number[] = [];
try {
  const files = (await fetchContractFiles()).filter((f) => years.has(f.year)).sort((a, b) => a.year - b.year);
  const missing = [...years].filter((y) => !files.some((f) => f.year === y));
  if (missing.length > 0) console.warn(`No file for ${missing.join(", ")}`);

  for (const file of files) {
    const [previous] = await db.select().from(contractImports).where(eq(contractImports.year, file.year));
    if (previous?.sourceModified === file.modified && !args.includes("--refresh")) {
      console.log(`${file.year}: unchanged since ${file.modified}, skipped`);
      continue;
    }
    const started = Date.now();
    let stats;
    const downloaded: { file?: ImportedFile } = {};
    try {
      stats = await importContracts(db, contractFileRecords(file.url, (f) => (downloaded.file = f)), {
        onProgress: (s) => s.imported % 50_000 === 0 && console.log(`${file.year}: ${s.imported} contracts`),
      });
    } catch (error) {
      // One year failing (the download, usually) shouldn't stop the others; next week retries it.
      console.error(`${file.year}: failed`, error);
      process.exitCode = 1;
      continue;
    }
    await db
      .insert(contractImports)
      .values({ year: file.year, sourceModified: file.modified, contracts: stats.imported })
      .onConflictDoUpdate({
        target: contractImports.year,
        // importedAt is the API cache's version: moved only when a contract changed.
        set: { sourceModified: file.modified, contracts: stats.imported, ...(stats.changed > 0 && { importedAt: new Date() }) },
      });
    // The zip as downloaded, in the import log (src/sources/importLog.ts).
    if (downloaded.file) await recordImport(db, { source: "contracts", dataset: String(file.year), file: downloaded.file, records: stats.imported });
    if (stats.changed > 0) imported.push(file.year);
    console.log(JSON.stringify({ year: file.year, ...stats, seconds: Math.round((Date.now() - started) / 1000) }));
  }

  const empty = async (table: string) => (await db.execute(sql`select 1 from ${sql.identifier(table)} limit 1`)).rows.length === 0;
  // Also when nothing changed but the stored totals are missing or from before a new column (a deploy).
  const incomplete = (await db.execute(sql`select 1 from contract_party_stats where name is null limit 1`)).rows.length > 0;
  if (imported.length > 0 || incomplete || (await empty("contract_party_stats")) || (await empty("contract_answers"))) {
    const started = Date.now();
    const rows = await refreshPartyStats(db);
    const answers = await refreshContractAnswers(db, { log: console.log });
    // The API keeps contract answers until contract_imports changes: touch it again, so the
    // totals cached while this ran are recomputed with the new ones.
    if (imported.length > 0) await db.update(contractImports).set({ importedAt: new Date() }).where(inArray(contractImports.year, imported));
    console.log(JSON.stringify({ partyStats: rows, answers, seconds: Math.round((Date.now() - started) / 1000) }));
    // Fresh statistics for the planner after a bulk write (autovacuum may take hours to get there).
    await db.execute(sql`analyze contracts, contract_parties, contract_party_stats, contract_answers`);
    // The site keeps /contracts (and the interests linked to contracts) for a day: tell it.
    await createRevalidator()(["contracts", "records"]);
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await run.finish();
  await pool.end();
}
