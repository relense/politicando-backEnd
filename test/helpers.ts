import { sql } from "drizzle-orm";
import { createDb, type Db } from "../src/db/client.js";
import { articleParties, articles, parties } from "../src/db/schema.js";
import { seedParties } from "../src/db/seed.js";
import { testDatabaseUrl } from "./globalSetup.js";

export const createTestDb = () => createDb(testDatabaseUrl(), { max: 10 });

export const resetDb = async (db: Db) => {
  await db.execute(
    sql`truncate job_runs, leadership_article_checks, leadership_claims, party_leadership_checks, user_identities, source_imports, budget_vote_notices, budget_schedule, budget_schedule_documents, budget_statements, budget_news, budget_summary_attempts, budget_summaries, budget_bills, budget_votes, budget_proposals, budget_sources, media, mirrored_images, initiative_summaries, initiative_summary_attempts, podcast_feed_episodes, article_views, editorial_votes, comment_likes, story_votes, article_votes, editorial_views, corrections, feedback_messages, story_merge_checks, story_article_checks, story_apart, story_merges, forum_votes, forum_post_votes, forum_status_changes, agenda_events, past_initiatives, comments, article_parties, article_deputies, article_initiatives, articles, link_archives, seen_source_uris,
      initiative_parties, initiative_deputies, initiatives, article_government_members, government_practice_members, government_practice_items, government_post_roles, government_delegations, government_ministry_texts, government_positions,
      government_members, governments, article_presidents, presidents, budget_after_vote, budget_implementations, local_elected, local_elected_sources, election_results, election_turnout,
      election_lists, elections, contract_parties, contract_party_stats, contract_answers, contracts, contract_imports, places, deputies, audit_log,
      admin_sessions, admins, case_people, case_events, case_sources, cases, interests, reports, forum_posts,
      forum_threads, editorial_posts, newsletter_subscribers, stories, podcast_episodes, user_sessions, user_saves, user_hidden, user_mutes, user_reads, notifications, user_follows, predictions, users restart identity cascade`,
  );
  // Parties aren't truncated (ids stay put): forget seat counts a parliament sync left, so the seed sets them again.
  await db.execute(sql`update parties set seats_as_of = null`);
  await seedParties(db);
};

type NewArticle = typeof articles.$inferInsert;

export const sourceArticle = (overrides: Partial<NewArticle> = {}): NewArticle => ({
  sourceUri: "uri-1",
  title: "O PS e o PSD",
  excerpt: "O PS criticou o Governo.",
  url: "https://example.pt/1",
  source: "publico.pt",
  imageUrl: null,
  publishedAt: new Date("2026-10-01T10:00:00.000Z"),
  ...overrides,
});

export const insertArticle = async (
  db: Db,
  overrides: Partial<NewArticle> = {},
  partySlugs: string[] = ["ps"],
) => {
  const [article] = await db.insert(articles).values(sourceArticle(overrides)).returning();
  if (!article) throw new Error("Insert returned no row");
  const rows = await db.select().from(parties);
  for (const [index, slug] of partySlugs.entries()) {
    const party = rows.find((row) => row.slug === slug);
    if (!party) throw new Error(`Unknown party ${slug}`);
    await db.insert(articleParties).values({
      articleId: article.id,
      partyId: party.id,
      mentionCount: partySlugs.length - index,
    });
  }
  return article;
};

/** The run log's fingerprints (src/jobs/runLog.ts) of a job's tables, to check a re-run changes nothing. */
export const watchedFingerprints = async (db: Db, watched: import("../src/jobs/runLog.js").Watched[]) => {
  const { fingerprint } = await import("../src/jobs/runLog.js");
  return Promise.all(watched.map((w) => fingerprint(db, w)));
};
