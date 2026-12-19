import { and, asc, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { archiveSchema } from "../../archive/api.js";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../../db/client.js";
import { agendaEvents, articles, deputies, editorialPosts, initiatives, parties, stories, storyVotes } from "../../db/schema.js";
import { ApiError, notFound } from "../../errors.js";
import { storyVoterKey } from "../../forums/identity.js";
import { resolveStoryId, resolveStoryIds } from "../../stories/merge.js";
import { stemsOf } from "../../stories/similarity.js";
import { editorialTagWords, textHasTag, type StoryTag } from "../../stories/tags.js";
import {
  articleColumns,
  articleDeputySchema,
  articleGovernmentSchema,
  articleInitiativeSchema,
  articlePersonSchema,
  articlePartySchema,
  articleSchema,
  commaList,
  decodeOffset,
  encodeOffset,
  escapeLike,
  FOLDED_TEXT,
  idList,
  lisbonMidnight,
  searchWords,
  visibleArticle,
} from "../articles/routes.js";
import { ARTICLE_KINDS } from "../../ingestion/kind.js";
import { errorSchema } from "../shared.js";

/*
 * Stories: the same news told by several outlets, as one card. Grouped in src/stories after
 * each ingest. A story's card comes from its visible articles; readers mark it "Importa" and
 * comment on the story, not on each outlet's version.
 */

const MAX_INT = 2_147_483_647;
const idParams = z.object({ id: z.coerce.number().int().positive().max(MAX_INT) });

const storySourceSchema = z.object({
  name: z.string().describe("The outlet's domain, as article.source"),
  articleId: z.number(),
  title: z.string().describe("How this outlet headlined it"),
  url: z.string(),
  archive: archiveSchema.nullable(),
  publishedAt: z.string(),
  imageUrl: z.string().nullable().describe("This outlet's own photo for its article, or null"),
});

const storyTagSchema = z.object({
  slug: z.string(),
  label: z.string().describe('Short, for a hashtag: "OE2027", "Habitação"'),
  name: z.string().describe('In full: "Orçamento do Estado para 2027"'),
  kind: z.enum(["event", "topic"]).describe("event: a specific subject (curated); topic: a broad one"),
});

const debateCommentSchema = z.object({
  id: z.number(),
  username: z.string().nullable(),
  body: z.string(),
  likes: z.number(),
  createdAt: z.string(),
});

export const storySchema = z.object({
  id: z.number(),
  title: z.string().describe("The headline most like the others (what most outlets said)"),
  excerpt: z.string().describe("The excerpt of the version whose headline is the title"),
  kind: z
    .enum(ARTICLE_KINDS)
    .describe('"news", or "opinion", "podcast" or "newsletter": a piece the outlet marks as such, always alone on its card. Tag anything but news'),
  tags: z.array(storyTagSchema).describe("Events first, then at most 2 topics"),
  imageUrl: z.string().nullable(),
  firstPublishedAt: z.string(),
  lastPublishedAt: z.string().describe("The latest version: newest sorts by it"),
  articleCount: z.number(),
  sourceCount: z.number().describe('Outlets that told it: "7 jornais contaram isto"'),
  sources: z.array(storySourceSchema).describe("One per outlet, first to publish first"),
  parties: z.array(articlePartySchema).describe("Named across its articles, most often first"),
  deputies: z.array(articleDeputySchema),
  government: z.array(articleGovernmentSchema),
  president: z.object({ id: z.string(), name: z.string() }).nullable(),
  people: z.array(articlePersonSchema).describe("Everyone with a page named across its versions, most often first (as on articles)"),
  initiatives: z.array(articleInitiativeSchema),
  importa: z.number().describe('Readers who marked it "Importa"'),
  importance: z
    .number()
    .describe("0 to 1: how its Importa marks compare with the stories of the last 24 hours (the share it ties or beats). 0 with no marks"),
  commentCount: z.number(),
  debate: z
    .object({ agree: debateCommentSchema.nullable(), disagree: debateCommentSchema.nullable() })
    .describe('The most liked comment that agrees, and that disagrees (at least 1 like each). Show the pair ("A favor" / "Contra") only when both exist'),
  mergedFrom: z
    .array(z.number())
    .describe("Ids of stories joined into this one (the same news grouped apart at first); asking for one of them returns this story"),
});

const storyDetailSchema = storySchema.extend({
  context: z
    .object({
      explainers: z
        .array(z.object({ slug: z.string(), title: z.string(), kind: z.string(), publishedAt: z.string().nullable() }))
        .describe('Our own posts about its tags ("Explica"), newest first, up to 3'),
      agenda: z
        .array(z.object({ id: z.string(), title: z.string(), kind: z.string(), startsAt: z.string(), allDay: z.boolean() }))
        .describe("Coming events (next 14 days), up to 3: about its tags first, then of its main parties; soonest first within each"),
    })
    .describe('For the "Contexto" box, with its parties ("Partido")'),
  articles: z.array(articleSchema).describe("Every outlet's version, first published first"),
});

type Story = z.infer<typeof storySchema>;
type ArticleRow = Awaited<ReturnType<ReturnType<typeof selectArticles>["execute"]>>[number];

const selectArticles = (db: Db, storyIds: number[]) =>
  db
    .select(articleColumns)
    .from(articles)
    .where(and(inArray(articles.storyId, storyIds), visibleArticle))
    .orderBy(asc(articles.publishedAt), asc(articles.id));

/**
 * Each story's numbers, over its visible articles: kept on the story by a trigger on articles
 * (migration 0049). Given `lastAtLeast`, only stories with a version since then.
 */
const storyStatsSince = (lastAtLeast?: SQL) => sql`(
  select id, article_count, source_count, first_at, last_at from stories
  where article_count > 0 ${lastAtLeast ? sql`and last_at >= ${lastAtLeast}` : sql``}
)`;
const storyStats = storyStatsSince();

interface StatsRow extends Record<string, unknown> {
  id: number;
  tags: StoryTag[] | null;
  article_count: number;
  source_count: number;
  first_at: Date | string;
  last_at: Date | string;
  importa: number;
}

/** Items named across a story's articles, most often first (then first seen). */
const byFrequency = <T>(lists: T[][], key: (item: T) => string | number) => {
  const seen = new Map<string | number, { item: T; count: number; first: number }>();
  let order = 0;
  for (const list of lists) {
    for (const item of list) {
      const k = key(item);
      const entry = seen.get(k);
      if (entry) entry.count++;
      else seen.set(k, { item, count: 1, first: order++ });
    }
  }
  return [...seen.values()].sort((a, b) => b.count - a.count || a.first - b.first).map((e) => e.item);
};

/**
 * The headline most like the others, so the card reads as what most outlets said (the first
 * one can be written before the news happened: "Ventura vai a votos" before "Ventura
 * reeleito"). Ties go to the later headline.
 */
const representative = (titles: string[]) => {
  const stems = titles.map((t) => stemsOf(t));
  let best = 0;
  let bestScore = -1;
  stems.forEach((mine, i) => {
    let score = 0;
    stems.forEach((other, j) => {
      if (i === j) return;
      const shared = [...mine].filter((w) => other.has(w)).length;
      score += shared / Math.max(new Set([...mine, ...other]).size, 1);
    });
    if (score >= bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
};

/** Visible comments on a story, counting those made on its articles (for sort=comments). */
// Two counts, each by an index (a comment has one target, so none is counted twice); one count with
// "story or article's story" read every comment for every story.
const storyCommentsSql = sql`((select count(*)::int from comments c where c.hidden_at is null and c.story_id = st.id)
  + (select count(*)::int from articles ca join comments c on c.article_id = ca.id
     where ca.story_id = st.id and ca.hidden_at is null and c.hidden_at is null))`;

/** "Hoje em 5": outlets that told it, plus half a point per Importa mark (up to 5 points). */
/** "Hoje em 5" favours fresh coverage: a story's score halves every this many hours without a new article. */
const TODAY_HALF_LIFE_HOURS = 6;

export const storyRoutes =
  (db: Db, { voteSecret }: { voteSecret: string }): FastifyPluginAsyncZod =>
  async (app) => {
    /** Importa marks of the stories with news in the last 24 hours, to place each story among them. */
    const importanceScale = async () => {
      const rows = await db.execute<{ importa: number }>(sql`
        select s.importa from stories s
        where exists (select 1 from articles a where a.story_id = s.id and a.hidden_at is null and a.published_at >= now() - interval '24 hours')`);
      const marks = rows.rows.map((r) => r.importa);
      return (importa: number) => (importa === 0 || marks.length === 0 ? 0 : Math.min(1, marks.filter((m) => m <= importa).length / marks.length));
    };

    /** Visible comments per story, counting those made on its articles too. */
    const commentCounts = async (ids: number[]) => {
      if (ids.length === 0) return new Map<number, number>();
      const list = sql.join(ids.map((id) => sql`${id}`), sql`, `);
      // On the story, and on its articles: each part by an index, not every comment.
      const rows = await db.execute<{ id: number; n: number }>(sql`
        select id, sum(n)::int as n from (
          select c.story_id as id, count(*) as n from comments c
          where c.hidden_at is null and c.story_id in (${list}) group by 1
          union all
          select a.story_id, count(*) from articles a join comments c on c.article_id = a.id
          where a.hidden_at is null and c.hidden_at is null and a.story_id in (${list}) group by 1
        ) parts
        group by 1`);
      return new Map(rows.rows.map((r) => [r.id, r.n]));
    };

    /**
     * Per story, the most liked comment on each side ("A favor" / "Contra"), counting those made on
     * its articles too. It needs a like besides its author's own (every comment starts with that one).
     */
    const debates = async (ids: number[]) => {
      type Side = z.infer<typeof debateCommentSchema>;
      const result = new Map<number, { agree: Side | null; disagree: Side | null }>();
      if (ids.length === 0) return result;
      const list = sql.join(ids.map((id) => sql`${id}`), sql`, `);
      const rows = await db.execute<{
        sid: number;
        stance: "agree" | "disagree";
        id: number;
        username: string | null;
        body: string;
        likes: number;
        created_at: string | Date;
      }>(sql`
        select distinct on (sid, c.stance) sid, c.stance, c.id, c.username, c.body, c.likes, c.created_at
        from (
          select c.story_id as sid, c.id from comments c where c.story_id in (${list})
          union all
          select a.story_id, c.id from articles a join comments c on c.article_id = a.id where a.hidden_at is null and a.story_id in (${list})
        ) found join comments c on c.id = found.id
        where c.hidden_at is null and c.stance is not null and c.likes > 1
        order by sid, c.stance, c.likes desc, c.created_at asc, c.id asc`);
      for (const r of rows.rows) {
        const debate = result.get(r.sid) ?? { agree: null, disagree: null };
        debate[r.stance] = { id: r.id, username: r.username, body: r.body, likes: r.likes, createdAt: new Date(r.created_at).toISOString() };
        result.set(r.sid, debate);
      }
      return result;
    };

    /** Cards for these stories, in the order given, with their articles. */
    const hydrate = async (rows: StatsRow[]) => {
      const ids = rows.map((r) => r.id);
      if (ids.length === 0) return [];
      const [all, counts, importance, debateOf, merges] = await Promise.all([
        selectArticles(db, ids),
        commentCounts(ids),
        importanceScale(),
        debates(ids),
        db.execute<{ from_id: number; into_id: number }>(sql`
          select from_id, into_id from story_merges where into_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)}) order by from_id`),
      ]);
      const mergedFrom = new Map<number, number[]>();
      for (const m of merges.rows) mergedFrom.set(m.into_id, [...(mergedFrom.get(m.into_id) ?? []), m.from_id]);
      const byStory = new Map<number, ArticleRow[]>();
      for (const article of all) byStory.set(article.storyId!, [...(byStory.get(article.storyId!) ?? []), article]);
      return rows
        .filter((r) => byStory.has(r.id))
        .map((r) => {
          const list = byStory.get(r.id)!;
          const outlets = new Map<string, ArticleRow>();
          for (const a of list) if (!outlets.has(a.source)) outlets.set(a.source, a);
          const presidents = byFrequency(list.map((a) => (a.president ? [a.president] : [])), (p) => p.id);
          const lead = list[representative(list.map((a) => a.title))]!;
          const card: Story = {
            id: r.id,
            title: lead.title,
            excerpt: lead.excerpt,
            kind: lead.kind,
            tags: r.tags ?? [],
            imageUrl: list.find((a) => a.imageUrl)?.imageUrl ?? null,
            firstPublishedAt: new Date(r.first_at).toISOString(),
            lastPublishedAt: new Date(r.last_at).toISOString(),
            articleCount: r.article_count,
            sourceCount: r.source_count,
            sources: [...outlets.values()].map((a) => ({
              name: a.source,
              articleId: a.id,
              title: a.title,
              url: a.url,
              archive: a.archive,
              publishedAt: a.publishedAt.toISOString(),
              imageUrl: a.imageUrl ?? null,
            })),
            parties: byFrequency(list.map((a) => a.parties), (p) => p.slug),
            deputies: byFrequency(list.map((a) => a.deputies), (d) => d.id),
            government: byFrequency(list.map((a) => a.government), (g) => g.id),
            president: presidents[0] ?? null,
            people: byFrequency(list.map((a) => a.people), (p) => `${p.kind}:${p.id}`),
            initiatives: byFrequency(list.map((a) => a.initiatives), (i) => i.id),
            importa: r.importa,
            importance: importance(r.importa),
            commentCount: counts.get(r.id) ?? 0,
            debate: debateOf.get(r.id) ?? { agree: null, disagree: null },
            mergedFrom: mergedFrom.get(r.id) ?? [],
          };
          return { card, articles: list };
        });
    };

    app.get(
      "/stories",
      {
        schema: {
          tags: ["stories"],
          summary: "The news as stories: one card per story, with every outlet that told it",
          querystring: z.object({
            q: z.string().trim().max(200).optional().describe("Words in any version's title or excerpt"),
            party: commaList(30).optional().describe("Party slug(s): stories about any of them"),
            deputy: z.coerce.number().int().positive().max(MAX_INT).optional(),
            initiative: z.coerce.number().int().positive().max(MAX_INT).optional(),
            governmentMember: z.string().regex(/^[0-9a-f]{32}$/).optional(),
            president: z.string().regex(/^[a-z-]+$/).optional(),
            source: commaList(30).optional().describe("Stories told by any of these outlets"),
            ids: idList(100).optional().describe("Only these stories (saved ones)"),
            exclude: idList(500).optional().describe("Leave these stories out (hidden ones)"),
            excludeSource: commaList(30).optional().describe("Leave out stories told only by these outlets"),
            kind: commaList(4)
              .pipe(z.array(z.enum(ARTICLE_KINDS)))
              .optional()
              .describe('Only these kinds ("news", or "opinion,podcast"). All kinds by default'),
            excludeParty: commaList(30).optional().describe("Leave out stories about any of these parties. Unknown slugs are ignored"),
            tag: z.string().regex(/^[a-z0-9-]{1,40}$/).optional().describe('A tag slug from the story\'s tags, e.g. "oe2027" or "habitacao"'),
            sort: z
              .enum(["newest", "top", "coverage", "comments"])
              .default("newest")
              .describe("newest: latest version first. top: most Importa marks. coverage: most outlets. comments: most comments, only stories with some. Ties: newest"),
            period: z
              .enum(["today", "yesterday", "week", "month"])
              .optional()
              .describe("Stories with a version published then, in Lisbon days (as on /articles)"),
            since: z
              .string()
              .regex(/^\d{1,4}h?$/)
              .transform((value) => Number.parseInt(value, 10))
              .pipe(z.number().int().min(1).max(8760))
              .optional()
              .describe('Stories with a version in the last N hours, e.g. "24h"'),
            cursor: z.string().optional(),
            limit: z.coerce.number().int().min(1).max(50).default(10),
          }),
          response: {
            200: z.object({ items: z.array(storySchema), nextCursor: z.string().nullable(), total: z.number() }),
            400: errorSchema,
            404: errorSchema,
          },
        },
      },
      async (request) => {
        const query = request.query;
        const offset = query.cursor === undefined ? 0 : decodeOffset(query.cursor);

        // What one of the story's versions must match. Written against "articles" so the shared search SQL fits.
        const versions: SQL[] = [sql`articles.hidden_at is null`];
        for (const word of searchWords(query.q ?? "")) versions.push(sql`${FOLDED_TEXT} like ${`%${escapeLike(word)}%`}`);
        if (query.source) versions.push(sql`articles.source in (${sql.join(query.source.map((s) => sql`${s}`), sql`, `)})`);
        if (query.kind) versions.push(sql`articles.kind in (${sql.join(query.kind.map((k) => sql`${k}`), sql`, `)})`);
        if (query.excludeSource) versions.push(sql`articles.source not in (${sql.join(query.excludeSource.map((s) => sql`${s}`), sql`, `)})`);
        if (query.party) {
          const found = await db.select({ id: parties.id, slug: parties.slug }).from(parties).where(inArray(parties.slug, query.party));
          const unknown = query.party.filter((slug) => !found.some((p) => p.slug === slug));
          if (unknown.length > 0) throw new ApiError(404, "not_found", `Party not found: ${unknown.join(", ")}`);
          versions.push(sql`exists (select 1 from article_parties ap where ap.article_id = articles.id
            and ap.party_id in (${sql.join(found.map((p) => sql`${p.id}`), sql`, `)}))`);
        }
        if (query.deputy !== undefined) {
          const [found] = await db.select({ id: deputies.id }).from(deputies).where(eq(deputies.id, query.deputy));
          if (!found) throw notFound("Deputy");
          versions.push(sql`exists (select 1 from article_deputies ad where ad.article_id = articles.id and ad.deputy_id = ${found.id})`);
        }
        if (query.initiative !== undefined) {
          const [found] = await db.select({ id: initiatives.id }).from(initiatives).where(eq(initiatives.id, query.initiative));
          if (!found) throw notFound("Initiative");
          versions.push(sql`exists (select 1 from article_initiatives ai where ai.article_id = articles.id and ai.initiative_id = ${found.id})`);
        }
        if (query.governmentMember) {
          versions.push(sql`exists (select 1 from article_government_members agm
            where agm.article_id = articles.id and agm.member_id = ${query.governmentMember})`);
        }
        if (query.president) {
          versions.push(sql`exists (select 1 from article_presidents ap where ap.article_id = articles.id and ap.president_id = ${query.president})`);
        }

        const conditions: SQL[] = [sql`exists (select 1 from articles where articles.story_id = st.id and ${sql.join(versions, sql` and `)})`];
        // Saved or hidden ids of stories since joined into others count as those.
        if (query.ids) conditions.push(sql`st.id in (${sql.join((await resolveStoryIds(db, query.ids)).map((id) => sql`${id}`), sql`, `)})`);
        if (query.exclude) conditions.push(sql`st.id not in (${sql.join((await resolveStoryIds(db, query.exclude)).map((id) => sql`${id}`), sql`, `)})`);
        if (query.excludeParty) {
          conditions.push(sql`not exists (
            select 1 from articles x join article_parties ap on ap.article_id = x.id join parties p on p.id = ap.party_id
            where x.story_id = st.id and x.hidden_at is null and p.slug in (${sql.join(query.excludeParty.map((s) => sql`${s}`), sql`, `)}))`);
        }
        // The earliest last_at a time filter allows, to bound the stats to recent stories.
        const bounds: SQL[] = [];
        if (query.since !== undefined) bounds.push(sql`now() - make_interval(hours => ${query.since})`);
        if (query.tag) conditions.push(sql`s.tags @> ${JSON.stringify([{ slug: query.tag }])}::jsonb`);
        if (query.sort === "comments") conditions.push(sql`${storyCommentsSql} > 0`);
        if (query.period === "today") bounds.push(sql`${lisbonMidnight(0)}`);
        if (query.period === "week") bounds.push(sql`${lisbonMidnight(6)}`);
        if (query.period === "month") bounds.push(sql`${lisbonMidnight(29)}`);
        if (query.period === "yesterday") {
          bounds.push(sql`${lisbonMidnight(1)}`);
          // A version published yesterday, whenever the others came out.
          conditions.push(sql`exists (select 1 from articles y where y.story_id = st.id and y.hidden_at is null
            and y.published_at >= ${lisbonMidnight(1)} and y.published_at < ${lisbonMidnight(0)})`);
        }

        for (const bound of bounds) conditions.push(sql`st.last_at >= ${bound}`);
        const lastAtLeast = bounds.length ? sql`greatest(${sql.join(bounds, sql`, `)})` : undefined;
        const stats = storyStatsSince(lastAtLeast);
        const where = sql.join(conditions, sql` and `);
        const order = {
          newest: sql`st.last_at desc, st.id desc`,
          top: sql`s.importa desc, st.last_at desc, st.id desc`,
          coverage: sql`st.source_count desc, st.article_count desc, st.last_at desc, st.id desc`,
          comments: sql`${storyCommentsSql} desc, st.last_at desc, st.id desc`,
        }[query.sort];
        const [page, total] = await Promise.all([
          db.execute<StatsRow>(sql`
            select st.*, s.importa, s.tags from ${stats} st join stories s on s.id = st.id
            where ${where} order by ${order} limit ${query.limit + 1} offset ${offset}`),
          db.execute<{ n: number }>(sql`select count(*)::int as n from ${stats} st join stories s on s.id = st.id where ${where}`),
        ]);
        const rows = page.rows.slice(0, query.limit);
        return {
          items: (await hydrate(rows)).map((s) => s.card),
          nextCursor: page.rows.length > query.limit ? encodeOffset(offset + query.limit) : null,
          total: total.rows[0]?.n ?? 0,
        };
      },
    );

    /** "Contexto": our posts about the story's tags, and coming agenda events about its tags or main parties. */
    const contextOf = async (story: Story) => {
      const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
      const words = new Set(story.tags.flatMap(editorialTagWords));
      const posts =
        words.size === 0
          ? []
          : await db
              .select({ slug: editorialPosts.slug, title: editorialPosts.title, kind: editorialPosts.kind, tags: editorialPosts.tags, publishedAt: editorialPosts.publishedAt })
              .from(editorialPosts)
              .where(and(eq(editorialPosts.status, "published"), sql`cardinality(${editorialPosts.tags}) > 0`))
              .orderBy(desc(editorialPosts.publishedAt))
              .limit(200);
      const explainers = posts
        .filter((p) => p.tags.some((t) => words.has(fold(t))))
        .slice(0, 3)
        .map((p) => ({ slug: p.slug, title: p.title, kind: p.kind, publishedAt: p.publishedAt?.toISOString() ?? null }));

      const mainParties = new Set(story.parties.slice(0, 2).map((p) => p.slug));
      const events = await db
        .select({
          id: agendaEvents.id, title: agendaEvents.title, summary: agendaEvents.summary, kind: agendaEvents.kind,
          startsAt: agendaEvents.startsAt, allDay: agendaEvents.allDay, partySlugs: agendaEvents.partySlugs,
        })
        .from(agendaEvents)
        .where(
          and(
            eq(agendaEvents.hidden, false),
            eq(agendaEvents.status, "scheduled"),
            sql`${agendaEvents.startsAt} >= now() and ${agendaEvents.startsAt} < now() + interval '14 days'`,
          ),
        )
        .orderBy(asc(agendaEvents.startsAt))
        .limit(300);
      // Events about the story's subject first, then those of its main parties; soonest first within each.
      const aboutSubject = (e: (typeof events)[number]) => story.tags.some((t) => textHasTag(`${e.title} ${e.summary ?? ""}`, t));
      const agenda = [...events.filter(aboutSubject), ...events.filter((e) => !aboutSubject(e) && e.partySlugs.some((p) => mainParties.has(p)))]
        .slice(0, 3)
        .map((e) => ({ id: e.id, title: e.title, kind: e.kind, startsAt: e.startsAt.toISOString(), allDay: e.allDay }));
      return { explainers, agenda };
    };

    app.get(
      "/stories/tags",
      {
        schema: {
          tags: ["stories"],
          summary: '"Em debate": the tags of recent stories, most commented first (#OE2027 · 214 comentários)',
          querystring: z.object({
            days: z.coerce.number().int().min(1).max(30).default(7).describe("Stories with a version in the last N Lisbon days, today included"),
            kind: z.enum(["event", "topic"]).optional(),
            limit: z.coerce.number().int().min(1).max(20).default(8),
          }),
          response: {
            200: z.object({
              items: z.array(storyTagSchema.extend({ stories: z.number(), comments: z.number(), importa: z.number() })),
            }),
            400: errorSchema,
          },
        },
      },
      async (request) => {
        const { days, kind, limit } = request.query;
        const rows = await db.execute<{ slug: string; label: string; name: string; kind: "event" | "topic"; stories: number; comments: number; importa: number }>(sql`
          select t->>'slug' as slug, t->>'label' as label, t->>'name' as name, t->>'kind' as kind,
            count(*)::int as stories, sum(x.comments)::int as comments, sum(x.importa)::int as importa
          from (
            select s.tags, s.importa, ${storyCommentsSql} as comments
            from ${storyStatsSince(sql`${lisbonMidnight(days - 1)}`)} st join stories s on s.id = st.id
            where st.last_at >= ${lisbonMidnight(days - 1)} and s.tags is not null
          ) x, jsonb_array_elements(x.tags) t
          where ${kind ? sql`t->>'kind' = ${kind}` : sql`true`}
          group by 1, 2, 3, 4
          order by comments desc, stories desc, slug
          limit ${limit}`);
        return { items: rows.rows };
      },
    );

    app.get(
      "/stories/counts",
      {
        config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
        schema: {
          tags: ["stories"],
          summary: "The live Importa and comment counts of the stories on screen, for pages served from a cache",
          querystring: z.object({
            ids: z
              .string()
              // 9 digits at most: ids are int4, and a bigger number would fail in Postgres (a 500).
              .regex(/^\d{1,9}(,\d{1,9}){0,49}$/)
              .describe("Story ids, comma-separated, up to 50"),
          }),
          response: {
            200: z.object({
              items: z.array(
                z.object({
                  id: z.number().describe("As asked"),
                  storyId: z.number().describe("The story it is now: a different id when it was joined into another"),
                  importa: z.number(),
                  importance: z.number(),
                  comments: z.number(),
                }),
              ),
            }),
            400: errorSchema,
            429: errorSchema,
          },
        },
      },
      async (request, reply) => {
        const asked = [...new Set(request.query.ids.split(",").map(Number))];
        const merged = await db.execute<{ from_id: number; into_id: number }>(
          sql`select from_id, into_id from story_merges where from_id in (${sql.join(asked.map((id) => sql`${id}`), sql`, `)})`,
        );
        const into = new Map(merged.rows.map((r) => [r.from_id, r.into_id]));
        const current = [...new Set(asked.map((id) => into.get(id) ?? id))];
        const [rows, comments, scale] = await Promise.all([
          db.execute<{ id: number; importa: number }>(sql`
            select s.id, s.importa from stories s
            where s.id in (${sql.join(current.map((id) => sql`${id}`), sql`, `)})
              and exists (select 1 from articles a where a.story_id = s.id and a.hidden_at is null)`),
          commentCounts(current),
          importanceScale(),
        ]);
        const found = new Map(rows.rows.map((r) => [r.id, r.importa]));
        // Short, so a reader's reload shows a new mark; Cloudflare doesn't keep API answers.
        reply.header("Cache-Control", "public, max-age=10");
        return {
          items: asked.flatMap((id) => {
            const storyId = into.get(id) ?? id;
            const importa = found.get(storyId);
            return importa === undefined ? [] : [{ id, storyId, importa, importance: scale(importa), comments: comments.get(storyId) ?? 0 }];
          }),
        };
      },
    );

    app.get(
      "/stories/:id",
      {
        schema: {
          tags: ["stories"],
          summary: "One story, with every outlet's version and the debate in its comments",
          params: idParams,
          response: { 200: storyDetailSchema, 400: errorSchema, 404: errorSchema },
        },
      },
      async (request) => {
        // A story joined into another answers as that one: `id` then differs from the one asked for.
        const id = await resolveStoryId(db, request.params.id);
        const stats = await db.execute<StatsRow>(sql`
          select st.*, s.importa, s.tags from ${storyStats} st join stories s on s.id = st.id where st.id = ${id}`);
        const [story] = await hydrate(stats.rows);
        if (!story) throw notFound("Story");
        const context = await contextOf(story.card);
        return {
          ...story.card,
          context,
          articles: story.articles.map((a) => ({ ...a, publishedAt: a.publishedAt.toISOString() })),
        };
      },
    );

    app.post(
      "/stories/:id/vote",
      {
        config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
        schema: {
          tags: ["stories"],
          summary: 'Mark a story "Importa" (1) or take the mark back (0). One per reader',
          params: idParams,
          body: z.strictObject({ value: z.union([z.literal(1), z.literal(0)]) }),
          response: {
            200: z.object({ importa: z.number(), importance: z.number(), mine: z.union([z.literal(1), z.literal(0)]) }),
            400: errorSchema,
            404: errorSchema,
            429: errorSchema,
          },
        },
      },
      async (request) => {
        const { value } = request.body;
        const who = app.participant(request, "votes");
        const vote = async (storyId: number) =>
          db.transaction(async (tx) => {
            // Locks the story, so marks on it count one at a time and the total stays exact.
            const [story] = await tx
              .select({ id: stories.id })
              .from(stories)
              .where(and(eq(stories.id, storyId), sql`exists (select 1 from articles a where a.story_id = ${storyId} and a.hidden_at is null)`))
              .for("update");
            if (!story) return null;
            // A mark made on a story joined into this one keeps that story's key (see moveStory):
            // the reader's mark is any of those, or, logged in, any of theirs. Joins since moved to a
            // story split off this one (split.ts) count too: their marks stayed here.
            const merged = await tx.execute<{ from_id: number }>(sql`
              select from_id from story_merges where into_id = ${storyId}
                or into_id in (select case when low_id = ${storyId} then high_id else low_id end from story_apart where ${storyId} in (low_id, high_id))`);
            const keys = [storyId, ...merged.rows.map((r) => r.from_id)].map((id) => storyVoterKey(voteSecret, who.key, id));
            const mine = or(
              inArray(storyVotes.voter, keys),
              who.userId === null ? undefined : eq(storyVotes.userId, who.userId),
            );
            if (value === 0) await tx.delete(storyVotes).where(and(eq(storyVotes.storyId, storyId), mine));
            else {
              const [already] = await tx.select({ voter: storyVotes.voter }).from(storyVotes).where(and(eq(storyVotes.storyId, storyId), mine)).limit(1);
              if (!already) await tx.insert(storyVotes).values({ storyId, voter: keys[0]!, userId: who.userId }).onConflictDoNothing();
            }
            const [row] = await tx
              .update(stories)
              .set({ importa: sql`(select count(*)::int from story_votes v where v.story_id = ${storyId})` })
              .where(eq(stories.id, storyId))
              .returning({ importa: stories.importa });
            return row!.importa;
          });
        // The story may be joined into another while this waits for its lock: then mark that one.
        const asked = request.params.id;
        const first = await resolveStoryId(db, asked);
        let importa = await vote(first);
        if (importa === null) {
          const now = await resolveStoryId(db, asked);
          if (now !== first) importa = await vote(now);
        }
        if (importa === null) throw notFound("Story");
        return { importa, importance: (await importanceScale())(importa), mine: value };
      },
    );

    app.get(
      "/today",
      {
        schema: {
          tags: ["stories"],
          summary: '"Hoje em 5": the 5 news stories that matter most in the last 24 hours (no opinion or podcasts)',
          description: `Stories with an article in the last 24 hours. Each outlet that covered it in those 24 hours counts 0.5^(hours since that outlet's latest article on it / ${TODAY_HALF_LIFE_HOURS}), and Importa adds min(0.5 × importa, 5) faded by the story's latest article: fresh coverage beats yesterday's big story, and one follow-up in the night refreshes only its own outlet. Ties: the newest, then the id.`,
          querystring: z.object({ limit: z.coerce.number().int().min(1).max(10).default(5) }),
          response: {
            200: z.object({
              items: z.array(storySchema.extend({ recentSourceCount: z.number().describe("Outlets with an article about it in the window (since)") })),
              since: z.string(),
            }),
          },
        },
      },
      async (request) => {
        const now = new Date();
        const since = new Date(now.getTime() - 24 * 3_600_000);
        // Only the window's coverage counts, and each outlet's fades with its own latest article: one
        // follow-up in the night refreshes that one outlet, not yesterday's whole story. Everything
        // fades at the same rate, so the order only changes when new articles arrive.
        const rows = await db.execute<StatsRow & { recent_sources: number }>(sql`
          select st.*, s.importa, s.tags, recent.sources as recent_sources
          from ${storyStatsSince(sql`${since.toISOString()}::timestamptz`)} st
          join stories s on s.id = st.id
          join lateral (
            select count(*)::int as sources,
              coalesce(sum(power(0.5, extract(epoch from (${now.toISOString()}::timestamptz - outlet.latest)) / 3600.0 / ${TODAY_HALF_LIFE_HOURS})), 0) as fresh
            from (
              select a.source, max(a.published_at) as latest from articles a
              where a.story_id = st.id and a.hidden_at is null and a.published_at >= ${since.toISOString()}::timestamptz
              group by a.source
            ) outlet
          ) recent on true
          where st.last_at >= ${since.toISOString()}::timestamptz
            -- The day's news: opinion pieces and podcasts are in the feed, not here.
            and not exists (select 1 from articles k where k.story_id = st.id and k.kind <> 'news')
          order by recent.fresh
              + least(s.importa * 0.5, 5) * power(0.5, extract(epoch from (${now.toISOString()}::timestamptz - st.last_at)) / 3600.0 / ${TODAY_HALF_LIFE_HOURS}) desc,
            st.last_at desc, st.id desc
          limit ${request.query.limit}`);
        const recent = new Map(rows.rows.map((r) => [r.id, r.recent_sources]));
        return {
          items: (await hydrate(rows.rows)).map((s) => ({ ...s.card, recentSourceCount: recent.get(s.card.id) ?? 0 })),
          since: since.toISOString(),
        };
      },
    );
  };
