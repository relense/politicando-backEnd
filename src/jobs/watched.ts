import { eq, gte } from "drizzle-orm";
import {
  agendaEvents, articles, budgetAfterVote, budgetBills, budgetImplementations, budgetNews, budgetProposals, budgetSchedule,
  budgetScheduleDocuments, budgetSources, budgetStatements, budgetSummaries, budgetVotes, contractImports, deputies,
  governmentDelegations, governmentMembers, governmentMinistryTexts, governmentPositions, governmentPostRoles,
  governmentPracticeItems, governments, initiativeDeputies, initiativeParties, initiatives, initiativeSummaries,
  leadershipClaims, partyLeadershipChecks, podcastFeedEpisodes, presidents, stories,
} from "../db/schema.js";
import type { Watched } from "./runLog.js";

/*
 * What each scheduled job keeps, for the run log (src/jobs/runLog.ts): the tables whose change
 * means the source said something new. Not what a job derives as it goes (news links, photos
 * copied to the CDN, prediction results) nor readers' own data.
 */

export const WATCHED = {
  agenda: (): Watched[] =>
    // Per source: the parliament, the President and the European Parliament update at different paces.
    (["parliament", "president", "europarl"] as const).map((source) => ({ label: `agenda_events:${source}`, table: agendaEvents, where: eq(agendaEvents.source, source) })),
  "parliament-sync": (): Watched[] => [deputies, initiatives, initiativeParties, initiativeDeputies, initiativeSummaries],
  budget: (): Watched[] => [
    budgetBills, budgetProposals, budgetVotes, budgetSources, budgetSchedule, budgetScheduleDocuments, budgetSummaries,
    budgetAfterVote, budgetImplementations, budgetNews, budgetStatements,
  ],
  "government-sync": (): Watched[] => [
    governments, governmentMembers, governmentPositions, governmentMinistryTexts, governmentPostRoles, governmentDelegations,
    governmentPracticeItems, presidents,
  ],
  // The contracts themselves are millions of rows: each year's file, as last imported, says enough.
  contracts: (): Watched[] => [contractImports],
  leaders: (): Watched[] => [partyLeadershipChecks, leadershipClaims],
  /**
   * Only the last two days' news, from a cutoff fixed when the run starts (so before and after
   * compare the same rows): the whole archive every 15 minutes would cost more than it tells.
   * Readers' votes aren't the news changing.
   */
  ingest: (now = new Date()): Watched[] => {
    const recent = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
    return [
      { label: "articles", table: articles, where: gte(articles.publishedAt, recent), ignore: ["upvotes", "downvotes", "link_id"] },
      { label: "stories", table: stories, where: gte(stories.lastAt, recent), ignore: ["importa"] },
      podcastFeedEpisodes,
    ];
  },
};

export type WatchedJob = keyof typeof WATCHED;
