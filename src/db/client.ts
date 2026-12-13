import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

export interface DbOptions {
  /** Cancel any query running longer than this, in ms (the API: a slow query mustn't hold a connection for minutes). */
  statementTimeoutMs?: number;
  /** Give up waiting for a free connection after this, in ms, instead of queueing forever. */
  connectionTimeoutMs?: number;
  /** Connections at most. */
  max?: number;
  /** Give up waiting for a lock after this, in ms (migrations: fail the deploy rather than stall the API behind it). */
  lockTimeoutMs?: number;
}

/** The script's name ("ingest", "server"), so pg_stat_activity shows who holds each connection. */
const scriptName = () => (process.argv[1] ?? "node").split("/").pop()!.replace(/\.[jt]s$/, "");

export const createDb = (databaseUrl: string, { statementTimeoutMs, connectionTimeoutMs, max = 3, lockTimeoutMs }: DbOptions = {}) => {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    // Jobs default to 3: they share a 1 GB database with the API and each other.
    max,
    application_name: `politicando-${scriptName()}`,
    // A transaction left open (a crashed step, a hung await) mustn't hold locks and a connection forever.
    idle_in_transaction_session_timeout: 5 * 60_000,
    ...(lockTimeoutMs && { lock_timeout: lockTimeoutMs }),
    ...(statementTimeoutMs && { statement_timeout: statementTimeoutMs }),
    ...(connectionTimeoutMs && { connectionTimeoutMillis: connectionTimeoutMs }),
  });
  // An idle connection the database dropped (a restart, maintenance, a network blip) is reported
  // here: without a listener the 'error' event would crash the whole process.
  pool.on("error", (error) => console.error("Postgres connection lost (the pool replaces it):", error.message));
  return { db: drizzle(pool, { schema }), pool };
};

export type Db = ReturnType<typeof createDb>["db"];
