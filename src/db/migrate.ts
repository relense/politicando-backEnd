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
try {
  await migrate(db, { migrationsFolder: "drizzle" });
  console.log("Migrations applied");
  await seed(db);
} finally {
  await pool.end();
}
