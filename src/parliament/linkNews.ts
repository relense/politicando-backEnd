import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import {
  articleDeputies,
  articleGovernmentMembers,
  articleInitiatives,
  articleLocalOfficials,
  articlePresidents,
  articles,
  initiatives,
} from "../db/schema.js";
import {
  loadMatchableDeputies,
  loadMatchableGovernment,
  loadMatchableParties,
  loadMatchablePresident,
} from "../ingestion/ingest.js";
import { buildInitiativeIndex, matchInitiatives } from "../matching/matchInitiatives.js";
import { storedArticleLinks, type LinkMatchables } from "../matching/storedLinks.js";
import { loadMatchableLocalOfficials } from "../places/localOfficials.js";

const BATCH = 500;

export const loadLinkMatchables = async (db: Db): Promise<LinkMatchables> => ({
  parties: await loadMatchableParties(db),
  deputies: await loadMatchableDeputies(db),
  government: await loadMatchableGovernment(db),
  president: await loadMatchablePresident(db),
  local: await loadMatchableLocalOfficials(db),
});

/**
 * Links stored articles to the deputies, members of the Government, mayors and initiatives they mention. The full text isn't
 * kept, so this only sees the headline and excerpt; new articles are linked by the scanner
 * with more text. By default it only adds links, so it never undoes the scanner's better
 * ones. With `replace`, automatic links are recomputed from scratch (use after changing
 * matching rules). Manual links are never touched.
 */
export const linkStoredArticles = async (
  db: Db,
  { since, replace = false }: { since?: Date; replace?: boolean } = {},
) => {
  const matchables = await loadLinkMatchables(db);
  const index = buildInitiativeIndex(
    await db
      .select({
        id: initiatives.id,
        title: initiatives.title,
        activityDate: initiatives.phaseDate,
        submittedAt: initiatives.submittedAt,
      })
      .from(initiatives),
  );
  const totals = { scanned: 0, deputyLinks: 0, governmentLinks: 0, presidentLinks: 0, localLinks: 0, initiativeLinks: 0 };
  let lastId = 0;

  for (;;) {
    const rows = await db
      .select({ id: articles.id, title: articles.title, excerpt: articles.excerpt, url: articles.url, kind: articles.kind, publishedAt: articles.publishedAt })
      .from(articles)
      .where(and(gt(articles.id, lastId), since ? gt(articles.publishedAt, since) : undefined))
      .orderBy(asc(articles.id))
      .limit(BATCH);
    if (rows.length === 0) break;
    lastId = rows.at(-1)!.id;
    totals.scanned += rows.length;

    const judged = rows.map((row) => ({ row, links: storedArticleLinks(row, matchables) }));
    const deputyLinks = judged.flatMap(({ row, links }) =>
      [...links.deputies].map(([deputyId, l]) => ({ articleId: row.id, deputyId, mentionCount: l.mentions, matchedOn: l.matchedOn })),
    );
    const governmentLinks = judged.flatMap(({ row, links }) =>
      [...links.government].map(([memberId, l]) => ({ articleId: row.id, memberId, mentionCount: l.mentions, matchedOn: l.matchedOn })),
    );
    const presidentLinks = judged.flatMap(({ row, links }) =>
      [...links.president].map(([presidentId, l]) => ({ articleId: row.id, presidentId, mentionCount: l.mentions, matchedOn: l.matchedOn })),
    );
    const localLinks = judged.flatMap(({ row, links }) =>
      [...links.local].map(([officialId, l]) => ({ articleId: row.id, officialId, mentionCount: l.mentions, matchedOn: l.matchedOn })),
    );
    const initiativeLinks = rows.flatMap((row) =>
      matchInitiatives(index, { text: `${row.title}\n${row.excerpt}`, publishedAt: row.publishedAt }).map((m) => ({
        articleId: row.id,
        initiativeId: m.initiativeId,
        score: m.score,
      })),
    );

    await db.transaction(async (tx) => {
      const ids = rows.map((r) => r.id);
      if (replace) {
        await tx.delete(articleDeputies).where(and(inArray(articleDeputies.articleId, ids), eq(articleDeputies.linkedBy, "auto")));
        await tx
          .delete(articleGovernmentMembers)
          .where(and(inArray(articleGovernmentMembers.articleId, ids), eq(articleGovernmentMembers.linkedBy, "auto")));
        await tx
          .delete(articlePresidents)
          .where(and(inArray(articlePresidents.articleId, ids), eq(articlePresidents.linkedBy, "auto")));
        await tx
          .delete(articleLocalOfficials)
          .where(and(inArray(articleLocalOfficials.articleId, ids), eq(articleLocalOfficials.linkedBy, "auto")));
        await tx
          .delete(articleInitiatives)
          .where(and(inArray(articleInitiatives.articleId, ids), eq(articleInitiatives.linkedBy, "auto")));
      }
      if (deputyLinks.length > 0) {
        const added = await tx.insert(articleDeputies).values(deputyLinks).onConflictDoNothing().returning();
        totals.deputyLinks += added.length;
      }
      if (governmentLinks.length > 0) {
        const added = await tx.insert(articleGovernmentMembers).values(governmentLinks).onConflictDoNothing().returning();
        totals.governmentLinks += added.length;
      }
      if (presidentLinks.length > 0) {
        const added = await tx.insert(articlePresidents).values(presidentLinks).onConflictDoNothing().returning();
        totals.presidentLinks += added.length;
      }
      if (localLinks.length > 0) {
        const added = await tx.insert(articleLocalOfficials).values(localLinks).onConflictDoNothing().returning();
        totals.localLinks += added.length;
      }
      if (initiativeLinks.length > 0) {
        const added = await tx.insert(articleInitiatives).values(initiativeLinks).onConflictDoNothing().returning();
        totals.initiativeLinks += added.length;
      }
    });
  }
  return totals;
};

type LinkTable = "parties" | "deputies" | "government" | "president" | "local";
const LINK_TABLES: Record<LinkTable, { table: string; column: string; auto: boolean }> = {
  // Party links are only ever made by the scanner, so they have no linked_by.
  parties: { table: "article_parties", column: "party_id", auto: false },
  deputies: { table: "article_deputies", column: "deputy_id", auto: true },
  government: { table: "article_government_members", column: "member_id", auto: true },
  president: { table: "article_presidents", column: "president_id", auto: true },
  local: { table: "article_local_officials", column: "official_id", auto: true },
};

export interface PruneReport {
  articles: number;
  kept: Record<LinkTable, number>;
  dropped: Record<LinkTable, number>;
  /** Per party, deputy and member of the Government: links before, links dropped, a few dropped headlines. */
  byTarget: Record<string, { before: number; dropped: number; examples: { id: number; title: string }[] }>;
}

/**
 * Re-judges the automatic links of stored articles with today's rules (named in the headline or
 * excerpt, never from a roundup; see storedArticleLinks), dropping the ones that fail and
 * recording where the rest were found (matched_on). Links made by hand are never touched.
 * With `dryRun`, nothing is written: it only reports what would go. Safe to run twice.
 */
export const pruneArticleLinks = async (db: Db, { dryRun = false }: { dryRun?: boolean } = {}): Promise<PruneReport> => {
  const matchables = await loadLinkMatchables(db);
  const zero = (): Record<LinkTable, number> => ({ parties: 0, deputies: 0, government: 0, president: 0, local: 0 });
  const report: PruneReport = { articles: 0, kept: zero(), dropped: zero(), byTarget: {} };
  let lastId = 0;
  for (;;) {
    const rows = await db
      .select({ id: articles.id, title: articles.title, excerpt: articles.excerpt, url: articles.url, kind: articles.kind })
      .from(articles)
      .where(gt(articles.id, lastId))
      .orderBy(asc(articles.id))
      .limit(BATCH);
    if (rows.length === 0) break;
    lastId = rows.at(-1)!.id;
    report.articles += rows.length;
    const judged = new Map(rows.map((row) => [row.id, { row, links: storedArticleLinks(row, matchables) }]));
    const ids = sql.join(rows.map((r) => sql`${r.id}`), sql`, `);

    for (const [kind, { table, column, auto }] of Object.entries(LINK_TABLES) as [LinkTable, (typeof LINK_TABLES)[LinkTable]][]) {
      const existing = await db.execute<{ article_id: number; target: string }>(sql`
        select article_id, ${sql.identifier(column)}::text as target from ${sql.identifier(table)}
        where article_id in (${ids}) ${auto ? sql`and linked_by = 'auto'` : sql``}`);
      const drop: { article_id: number; target: string }[] = [];
      const keep: { article_id: number; target: string; matchedOn: string }[] = [];
      for (const link of existing.rows) {
        const { row, links } = judged.get(link.article_id)!;
        const map = links[kind] as Map<string | number, { matchedOn: string }>;
        const found = map.get(kind === "parties" || kind === "deputies" ? Number(link.target) : link.target);
        const key = `${kind}:${link.target}`;
        const target = (report.byTarget[key] ??= { before: 0, dropped: 0, examples: [] });
        target.before++;
        if (found) keep.push({ ...link, matchedOn: found.matchedOn });
        else {
          drop.push(link);
          target.dropped++;
          if (target.examples.length < 5) target.examples.push({ id: row.id, title: row.title });
        }
      }
      report.kept[kind] += keep.length;
      report.dropped[kind] += drop.length;
      if (dryRun) continue;
      const pairs = (list: { article_id: number; target: string }[]) =>
        sql.join(list.map((l) => sql`(${l.article_id}::int, ${l.target}::text)`), sql`, `);
      if (drop.length > 0) {
        await db.execute(sql`
          delete from ${sql.identifier(table)} t using (values ${pairs(drop)}) v(article_id, target)
          where t.article_id = v.article_id and t.${sql.identifier(column)}::text = v.target ${auto ? sql`and t.linked_by = 'auto'` : sql``}`);
      }
      if (keep.length > 0) {
        await db.execute(sql`
          update ${sql.identifier(table)} t set matched_on = v.matched_on
          from (values ${sql.join(keep.map((l) => sql`(${l.article_id}::int, ${l.target}::text, ${l.matchedOn}::text)`), sql`, `)}) v(article_id, target, matched_on)
          where t.article_id = v.article_id and t.${sql.identifier(column)}::text = v.target`);
      }
    }
  }
  return report;
};
