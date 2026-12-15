import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq, gte } from "drizzle-orm";
import { articles, contractImports, jobRuns } from "../src/db/schema.js";
import { contentColumns, startRun } from "../src/jobs/runLog.js";
import { createTestDb, insertArticle, resetDb } from "./helpers.js";

const { db, pool } = createTestDb();

beforeEach(async () => {
  await resetDb(db);
  process.exitCode = undefined;
});
afterEach(() => {
  process.exitCode = undefined;
});
afterAll(async () => {
  await pool.end();
});

const lastRun = async () => (await db.select().from(jobRuns).orderBy(jobRuns.id)).at(-1)!;

describe("run log", () => {
  it("leaves out generated ids and bookkeeping timestamps", () => {
    expect(contentColumns(contractImports)).toEqual(["year", "source_modified", "contracts"]);
    expect(contentColumns(articles, ["upvotes", "downvotes"])).not.toContain("id");
    expect(contentColumns(articles, ["upvotes", "downvotes"])).not.toContain("upvotes");
    expect(contentColumns(articles)).toContain("published_at");
  });

  it("logs a run that changed nothing, then one that changed a table", async () => {
    await db.insert(contractImports).values({ year: 2026, sourceModified: "2026-12-01", contracts: 10 });

    // Saved again as it was, only the bookkeeping moved: no change.
    let run = await startRun(db, "contracts", [contractImports]);
    await db.update(contractImports).set({ importedAt: new Date(Date.now() + 60_000) }).where(eq(contractImports.year, 2026));
    await run.finish();
    expect(await lastRun()).toMatchObject({ job: "contracts", changed: false, failed: false, changedTables: [] });

    run = await startRun(db, "contracts", [contractImports]);
    await db.insert(contractImports).values({ year: 2025, sourceModified: "2026-12-01", contracts: 99 });
    await db.update(contractImports).set({ contracts: 11 }).where(eq(contractImports.year, 2026));
    process.exitCode = 1;
    await run.finish();
    expect(await lastRun()).toMatchObject({
      changed: true,
      failed: true,
      changedTables: [{ table: "contract_imports", rowsBefore: 1, rowsAfter: 2 }],
    });
  });

  it("watches part of a table, and ignores columns readers change", async () => {
    const recent = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const watched = [{ label: "articles", table: articles, where: gte(articles.publishedAt, recent), ignore: ["upvotes", "downvotes"] }];
    const fresh = await insertArticle(db, { sourceUri: "fresh", publishedAt: new Date() });
    const old = await insertArticle(db, { sourceUri: "old", publishedAt: new Date("2020-01-01") });

    // Votes on a fresh article, and an edit to one outside the window: not a change.
    let run = await startRun(db, "ingest", watched);
    await db.update(articles).set({ upvotes: 5 }).where(eq(articles.id, fresh.id));
    await db.update(articles).set({ title: "Edited" }).where(eq(articles.id, old.id));
    await run.finish();
    expect((await lastRun()).changed).toBe(false);

    run = await startRun(db, "ingest", watched);
    await insertArticle(db, { sourceUri: "new", publishedAt: new Date() });
    await run.finish();
    expect(await lastRun()).toMatchObject({ changed: true, changedTables: [{ table: "articles", rowsBefore: 1, rowsAfter: 2 }] });
  });
});
