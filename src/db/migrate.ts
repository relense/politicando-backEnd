import { migrate } from "drizzle-orm/node-postgres/migrator";
import { loadDatabaseConfig } from "../config.js";
import { createDb } from "./client.js";
import { seed } from "./seed.js";

/*
 * Runs on every deploy (Render's pre-deploy command). The seed runs here too, so parties and
 * local officials follow each deploy even when the dashboard's command is only this script.
 */
// A migration that has to wait for a lock (a long job holding the table) fails after 10 s and the
// deploy with it, instead of queueing every API read of that table behind it.
const { db, pool } = createDb(loadDatabaseConfig().DATABASE_URL, { lockTimeoutMs: 10_000 });
// A long job (the weekly contracts import rebuilds its tables in one transaction) can hold a lock
// for minutes: wait for it and try again, a few times, rather than fail the deploy at once.
const ATTEMPTS = 12;
const WAIT_MS = 30_000;
const isLockTimeout = (error: unknown) =>
  (error as { cause?: { code?: string } } | null)?.cause?.code === "55P03" || (error as { code?: string } | null)?.code === "55P03";
try {
  for (let attempt = 1; ; attempt++) {
    try {
      // All pending migrations in one transaction: a failed attempt leaves nothing half-applied.
      await migrate(db, { migrationsFolder: "drizzle" });
      break;
    } catch (error) {
      if (!isLockTimeout(error) || attempt >= ATTEMPTS) throw error;
      console.warn(`A table is busy (a running job holds it); trying again in ${WAIT_MS / 1000} s (attempt ${attempt} of ${ATTEMPTS})`);
      await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
    }
  }
  console.log("Migrations applied");
  await seed(db);
} finally {
  await pool.end();
}
