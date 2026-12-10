import { loadDatabaseConfig } from "../config.js";
import { createDb } from "../db/client.js";
import { linkStoredArticles, pruneArticleLinks } from "../parliament/linkNews.js";

/**
 * Links stored articles to deputies and initiatives. Only adds links, unless run with
 * --replace, which recomputes automatic links (after changing matching rules).
 *
 * --prune re-judges every automatic link with today's rules and drops the ones that fail;
 * add --dry-run to only see what would go: per party, deputy and member of the Government
 * (the 20 most linked of each), links before, links dropped, and a few dropped headlines.
 */
const { db, pool } = createDb(loadDatabaseConfig().DATABASE_URL);
try {
  if (process.argv.includes("--prune")) {
    const dryRun = process.argv.includes("--dry-run");
    const report = await pruneArticleLinks(db, { dryRun });
    console.log(JSON.stringify({ dryRun, articles: report.articles, kept: report.kept, dropped: report.dropped }));
    for (const kind of ["parties", "deputies", "government"]) {
      const top = Object.entries(report.byTarget)
        .filter(([key]) => key.startsWith(`${kind}:`))
        .sort(([, a], [, b]) => b.before - a.before)
        .slice(0, 20);
      for (const [key, t] of top) console.log(JSON.stringify({ target: key, before: t.before, dropped: t.dropped, examples: t.examples }));
    }
  } else {
    console.log(JSON.stringify(await linkStoredArticles(db, { replace: process.argv.includes("--replace") })));
  }
} catch (error) {
  console.error("Linking failed:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
