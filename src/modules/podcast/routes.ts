import { and, asc, desc, eq, gt, isNotNull, lt, lte, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../../db/client.js";
import { podcastEpisodes, podcastFeedEpisodes } from "../../db/schema.js";
import { notFound } from "../../errors.js";
import { matchesText } from "../search.js";
import { errorSchema } from "../shared.js";
import { episodeEmbedUrl, episodeUrl, showEmbedUrl, showUrl } from "../../podcast/spotify.js";
import { cdnImages } from "../../storage/mirrorImages.js";
import { coverKey, episodePageUrl, FEED_URL, plainSummary } from "../../podcast/feed.js";
import type { ObjectStore } from "../../storage/objectStore.js";

/*
 * Our podcast: the newest episode for the home page's bar, and the ones before it. Episodes are
 * read from Spotify every hour by the ingest job, so a new one appears with no deploy.
 */

/**
 * How every episode of our show is made: the script is written by an AI model and read by a
 * synthetic voice, with no review step for now. Disclosed to listeners (EU AI Act, art. 50).
 * Change it here if that changes.
 */
export const EPISODE_PRODUCTION = { aiGenerated: true, syntheticVoice: true, humanReviewed: false } as const;

const productionSchema = {
  aiGenerated: z.boolean().describe("The script is written by an AI model: say so"),
  syntheticVoice: z.boolean().describe("The narration is a synthetic (AI) voice: say so"),
  humanReviewed: z.boolean().describe("A person checked it before publication"),
};

const episodeSchema = z.object({
  ...productionSchema,
  id: z.string().describe("Spotify's episode id"),
  title: z.string().describe('As on Spotify: "18 nov. · Orçamento chega às votações, …"'),
  publishedAt: z.string(),
  durationSeconds: z.number().nullable(),
  imageUrl: z.string().nullable().describe("The cover: our CDN copy (cdn.politicando.pt), else Spotify's 640px image"),
  url: z.string().describe("The episode on Spotify (opens the app on a phone that has it)"),
  embedUrl: z.string().describe("Spotify's player on this episode: load it only when the reader presses play (it sets cookies)"),
});

const pageEpisodeSchema = z.object({
  slug: z.string().describe("The page's address: www.politicando.pt/podcast/<slug>. Never changes"),
  url: z.string().describe("The page's full address (canonical)"),
  title: z.string(),
  summary: z.string().describe("The description as plain text, up to ~300 characters"),
  publishedAt: z.string(),
  durationSeconds: z.number(),
  episodeNumber: z.number().nullable(),
  imageUrl: z.string().nullable().describe("The episode's own cover, else the show's (cdn.politicando.pt)"),
  audioUrl: z.string().describe("The mp3 on our CDN, for an <audio> player (byte ranges supported)"),
  audioBytes: z.number(),
  ...productionSchema,
});
const neighbourSchema = z.object({ slug: z.string(), title: z.string() }).nullable();

export const podcastRoutes =
  (db: Db, store: ObjectStore | null = null): FastifyPluginAsyncZod =>
  async (app) => {
    // Our own feed's episodes (GET /podcast.xml), for the site's /podcast pages. Only those
    // already out and with a page address.
    const listed = () => and(isNotNull(podcastFeedEpisodes.slug), lte(podcastFeedEpisodes.publishedAt, new Date()));
    const presentPage = async (e: typeof podcastFeedEpisodes.$inferSelect) => ({
      slug: e.slug!,
      url: episodePageUrl(e.slug!),
      title: e.title,
      summary: plainSummary(e.description),
      publishedAt: e.publishedAt.toISOString(),
      durationSeconds: e.durationSeconds,
      episodeNumber: e.episodeNumber,
      imageUrl: e.imageUrl ?? (store ? store.publicUrl(await coverKey()) : null),
      audioUrl: e.audioUrl,
      audioBytes: e.audioBytes,
      ...EPISODE_PRODUCTION,
    });

    app.get(
      "/podcast/episodes",
      {
        schema: {
          tags: ["editorial"],
          summary: "Every episode of our feed, newest first, for the /podcast page",
          querystring: z.object({
            page: z.coerce.number().int().min(1).max(1000).default(1),
            limit: z.coerce.number().int().min(1).max(100).default(20),
          }),
          response: {
            200: z.object({
              feedUrl: z.string().describe("The RSS feed, for a «Subscrever» link"),
              items: z.array(pageEpisodeSchema),
              total: z.number(),
              page: z.number(),
              limit: z.number(),
            }),
          },
        },
      },
      async (request, reply) => {
        const { page, limit } = request.query;
        const [rows, [{ total } = { total: 0 }]] = await Promise.all([
          db.select().from(podcastFeedEpisodes).where(listed()).orderBy(desc(podcastFeedEpisodes.publishedAt)).limit(limit).offset((page - 1) * limit),
          db.select({ total: sql<number>`count(*)::int` }).from(podcastFeedEpisodes).where(listed()),
        ]);
        reply.header("Cache-Control", "public, max-age=60");
        return { feedUrl: FEED_URL, items: await Promise.all(rows.map(presentPage)), total, page, limit };
      },
    );

    app.get(
      "/podcast/episodes/:slug",
      {
        schema: {
          tags: ["editorial"],
          summary: "One episode of our feed, for its page /podcast/<slug>",
          params: z.object({ slug: z.string().min(1).max(200) }),
          response: {
            200: pageEpisodeSchema.extend({
              descriptionHtml: z.string().describe("The show notes with links to the sources: HTML, sanitize before rendering"),
              previous: neighbourSchema.describe("The episode before this one"),
              next: neighbourSchema.describe("The episode after this one"),
            }),
            404: errorSchema,
          },
        },
      },
      async (request, reply) => {
        const [e] = await db.select().from(podcastFeedEpisodes).where(and(listed(), eq(podcastFeedEpisodes.slug, request.params.slug)));
        if (!e) throw notFound("Podcast episode");
        const neighbour = { slug: podcastFeedEpisodes.slug, title: podcastFeedEpisodes.title };
        const [[before], [after]] = await Promise.all([
          db.select(neighbour).from(podcastFeedEpisodes).where(and(listed(), lt(podcastFeedEpisodes.publishedAt, e.publishedAt))).orderBy(desc(podcastFeedEpisodes.publishedAt)).limit(1),
          db.select(neighbour).from(podcastFeedEpisodes).where(and(listed(), gt(podcastFeedEpisodes.publishedAt, e.publishedAt))).orderBy(asc(podcastFeedEpisodes.publishedAt)).limit(1),
        ]);
        reply.header("Cache-Control", "public, max-age=60");
        return {
          ...(await presentPage(e)),
          descriptionHtml: e.description,
          previous: before ? { slug: before.slug!, title: before.title } : null,
          next: after ? { slug: after.slug!, title: after.title } : null,
        };
      },
    );

    app.get(
      "/podcast",
      {
        schema: {
          tags: ["editorial"],
          summary: "Our podcast: the newest episode (for the play bar) and the ones before it",
          querystring: z.object({
            limit: z.coerce.number().int().min(1).max(50).default(10),
            q: z
              .string()
              .trim()
              .min(2)
              .max(200)
              .optional()
              .describe("Words in the episode's title, across every episode we have (Portuguese stemming; case and accents ignored). Filters `episodes` only: `latest` is still the newest episode"),
          }),
          response: {
            200: z.object({
              show: z.object({ url: z.string(), embedUrl: z.string() }),
              latest: episodeSchema.nullable().describe("Null until the first episode is read"),
              episodes: z
                .array(episodeSchema)
                .describe("Newest first, latest included (unless q leaves it out); only those seen since we started reading"),
            }),
          },
        },
      },
      async (request) => {
        const { limit, q } = request.query;
        const newest = () => db.select().from(podcastEpisodes).orderBy(desc(podcastEpisodes.publishedAt));
        const [rows, [latestRow]] = await Promise.all([
          q ? newest().where(matchesText(sql`${podcastEpisodes.title}`, q)).limit(limit) : newest().limit(limit),
          q ? newest().limit(1) : Promise.resolve([undefined]),
        ]);
        const photos = await cdnImages(db);
        const present = (r: typeof podcastEpisodes.$inferSelect) => ({
          id: r.id,
          title: r.title,
          publishedAt: r.publishedAt.toISOString(),
          durationSeconds: r.durationSeconds,
          imageUrl: photos(r.imageUrl),
          url: episodeUrl(r.id),
          embedUrl: episodeEmbedUrl(r.id),
          ...EPISODE_PRODUCTION,
        });
        const episodes = rows.map(present);
        const latest = q ? (latestRow ? present(latestRow) : null) : (episodes[0] ?? null);
        return { show: { url: showUrl, embedUrl: showEmbedUrl }, latest, episodes };
      },
    );

    app.get(
      "/podcast/latest",
      {
        schema: {
          tags: ["editorial"],
          summary: "The newest episode, for the home page's play bar. 404 until the first one is read",
          response: {
            200: z.object({
              title: z.string(),
              publishedAt: z.string().nullable(),
              durationSeconds: z.number().nullable(),
              episodeNumber: z.number().nullable().describe("Spotify doesn't number episodes: null for now"),
              imageUrl: z.string().nullable().describe("The cover: our CDN copy (cdn.politicando.pt), else Spotify's 640px image"),
              spotifyUrl: z.string().nullable().describe("The episode on open.spotify.com"),
              ...productionSchema,
            }),
            404: errorSchema,
          },
        },
      },
      async () => {
        const [r] = await db.select().from(podcastEpisodes).orderBy(desc(podcastEpisodes.publishedAt)).limit(1);
        if (!r) throw notFound("Podcast episode");
        return {
          title: r.title,
          publishedAt: r.publishedAt.toISOString(),
          durationSeconds: r.durationSeconds,
          episodeNumber: null,
          imageUrl: (await cdnImages(db))(r.imageUrl),
          spotifyUrl: episodeUrl(r.id),
          ...EPISODE_PRODUCTION,
        };
      },
    );
  };
