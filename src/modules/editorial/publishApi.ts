import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { audit } from "../../admin/sessions.js";
import type { Db } from "../../db/client.js";
import { budgetProposals, budgetSummaries, editorialPosts, parties, podcastFeedEpisodes } from "../../db/schema.js";
import { TOPICS } from "../../parliament/plain.js";
import { assignSlug, episodePageUrl, FEED_URL } from "../../podcast/feed.js";
import { parseMarkdownPost, saveMarkdownPosts } from "../../editorial/markdownFiles.js";
import { ApiError, notFound } from "../../errors.js";
import multipart from "@fastify/multipart";
import { MAX_IMAGE_BYTES, imageType, storeImage } from "../../media/images.js";
import type { Revalidate } from "../../revalidate.js";
import type { ObjectStore } from "../../storage/objectStore.js";
import { errorSchema } from "../shared.js";

/*
 * Publishing by API key, for the team until the admin screens exist: send an article.md (front
 * matter + Markdown, see src/editorial/markdownFiles.ts) with `Authorization: Bearer <key>` and
 * it's live. The keys are PUBLISH_API_KEYS on the API; without any, these routes answer 404.
 * From a terminal: `npm run editorial:publish -- article.md`.
 */

const digest = (value: string) => createHash("sha256").update(value).digest();

export const publishRoutes =
  (
    db: Db,
    keys: readonly string[],
    { apiUrl = "http://localhost:4000", revalidate = async () => {}, store = null }: { apiUrl?: string; revalidate?: Revalidate; store?: ObjectStore | null } = {},
  ): FastifyPluginAsyncZod =>
  async (app) => {
    if (keys.length === 0) return;
    // A cover image as the request body (image/png or image/jpeg), or as a multipart file.
    app.addContentTypeParser(["image/png", "image/jpeg"], { parseAs: "buffer", bodyLimit: MAX_IMAGE_BYTES }, (_request, body, done) => done(null, body));
    await app.register(multipart, { limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0 } });
    const expected = keys.map(digest);

    const requireKey = (request: FastifyRequest) => {
      const sent = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
      // Compares every key, in constant time, so the answer's timing says nothing.
      const ok = sent !== undefined && expected.map((key) => timingSafeEqual(digest(sent), key)).some(Boolean);
      if (!ok) throw new ApiError(401, "invalid_key", "Missing or wrong API key");
    };
    // Every route here needs the key, checked first: without it, nothing is read, parsed or validated.
    app.addHook("onRequest", async (request) => requireKey(request));

    const result = z.object({
      slug: z.string(),
      status: z.enum(["published", "draft"]),
      created: z.boolean().describe("A new post (false: an existing one, matched by slug)"),
      changed: z.boolean().describe("False when the post was already exactly this"),
      url: z.string().describe("Where it is on the site"),
    });
    const siteUrl = (slug: string) => `https://www.politicando.pt/editorial/${slug}`;

    app.post(
      "/publish",
      {
        config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
        // The longest article.md (every character up to 4 bytes of UTF-8) plus the other fields.
        bodyLimit: 200_000 * 4 + 64 * 1024,
        schema: {
          tags: ["editorial"],
          summary: "Publish (or update) a blog post from its article.md, with the team's API key",
          description:
            "Matched by the front matter's `slug`: a new slug creates the post, an existing one replaces its text and keeps its first publication date. A new post is a front-page pick (featured) unless the front matter says `featured: false`; on an update, `featured: true|false` changes it and leaving it out keeps it.",
          headers: z.object({ authorization: z.string().optional() }),
          body: z.strictObject({
            markdown: z.string().min(1).max(200_000).describe("The whole file: the front matter between --- lines, then the body"),
            draft: z.boolean().default(false).describe("Store it without publishing"),
            author: z.string().trim().min(1).max(100).default("Redação Politicando"),
            sources: z
              .array(z.strictObject({ outlet: z.string().trim().min(1).max(100), title: z.string().trim().min(1).max(300), url: z.url({ protocol: /^https?$/ }).max(1000) }))
              .max(50)
              .optional()
              .describe("The outlet reports the post relies on (outlet, headline, link). Without it, the outlet links in the body"),
            aiGenerated: z.boolean().optional().describe("Written by an AI model. Default: the front matter's ai_generated, else true"),
            humanReviewed: z.boolean().optional().describe("A person checked it before publication. Default: the front matter's human_reviewed, else false"),
          }),
          response: { 200: result, 400: errorSchema, 401: errorSchema, 409: errorSchema, 429: errorSchema },
        },
      },
      async (request) => {
        const { markdown, draft, author, sources, aiGenerated, humanReviewed } = request.body;
        let post;
        try {
          post = parseMarkdownPost(markdown);
        } catch (error) {
          throw new ApiError(400, "invalid_article", error instanceof Error ? error.message : String(error));
        }
        if (!post) throw new ApiError(400, "invalid_article", "The front matter needs a slug");
        if (sources) post.sources = sources;
        if (aiGenerated !== undefined) post.aiGenerated = aiGenerated;
        if (humanReviewed !== undefined) {
          post.humanReviewed = humanReviewed;
          post.reviewedAt = humanReviewed ? (post.reviewedAt ?? new Date().toISOString()) : null;
        }
        if (draft) {
          const [live] = await db.select({ status: editorialPosts.status }).from(editorialPosts).where(eq(editorialPosts.slug, post.slug));
          if (live?.status === "published") throw new ApiError(409, "already_published", "This post is live: a draft would replace it at once. Unpublish it first, or publish the change");
        }
        const [saved] = await saveMarkdownPosts(db, [post], { authorName: author, publish: !draft });
        if (saved!.changed) await audit(db, null, draft ? "editorial.api_draft" : "editorial.api_publish", "editorial", post.slug);
        // Not awaited: the site refreshing never slows or fails the publish.
        if (saved!.changed && !draft) void revalidate(["blog"]);
        return { slug: post.slug, status: draft ? ("draft" as const) : ("published" as const), created: saved!.created, changed: saved!.changed, url: siteUrl(post.slug) };
      },
    );

    app.post(
      "/publish/image",
      {
        config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
        bodyLimit: MAX_IMAGE_BYTES + 64 * 1024,
        schema: {
          tags: ["publish"],
          summary: "Upload a cover image (PNG or JPG, up to 2 MB): returns a permanent public URL for the cover: field",
          description:
            "Send the file as the body (Content-Type image/png or image/jpeg) or as one multipart file. The same file always gets the same URL, so sending it again doesn't duplicate.",
          response: { 200: z.object({ url: z.string(), created: z.boolean().describe("False when this exact image was already stored") }), 400: errorSchema, 401: errorSchema, 413: errorSchema, 429: errorSchema },
        },
      },
      async (request) => {
        let bytes: Buffer | undefined;
        if (request.isMultipart()) {
          const file = await request.file();
          if (file) {
            bytes = await file.toBuffer().catch((error: unknown) => {
              if ((error as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE") throw new ApiError(413, "too_large", "Images can be up to 2 MB");
              throw error;
            });
          }
        } else if (Buffer.isBuffer(request.body)) bytes = request.body;
        if (!bytes || bytes.length === 0) throw new ApiError(400, "invalid_image", "Send a PNG or JPG, as the body or a multipart file");
        if (bytes.length > MAX_IMAGE_BYTES) throw new ApiError(413, "too_large", "Images can be up to 2 MB");
        const type = imageType(bytes);
        if (!type) throw new ApiError(400, "invalid_image", "Only PNG and JPG images");
        const { file, created, url } = await storeImage(db, bytes, type, store);
        if (created) await audit(db, null, "media.api_upload", "media", file);
        return { url: url ?? `${apiUrl.replace(/\/$/, "")}/media/${file}`, created };
      },
    );

    // Studio's social videos: uploaded straight to the CDN's tmp/ folder, which the bucket empties
    // after 2 days. Instagram and Facebook fetch the video from `url` when it's published.
    const VIDEO_TYPES = { "video/mp4": "mp4", "video/quicktime": "mov" } as const;
    const UPLOAD_SECONDS = 60 * 60;
    const KEPT_SECONDS = 2 * 24 * 60 * 60;
    app.post(
      "/publish/video",
      {
        config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
        schema: {
          tags: ["publish"],
          summary: "Get an address to upload a social video to, and its public URL (deleted after 2 days)",
          description:
            "PUT the file to `uploadUrl` within an hour, with the same Content-Type, as the raw body (no form). It's then public at `url` until `deleteAfter`: long enough for the networks to fetch it, not an archive.",
          headers: z.object({ authorization: z.string().optional() }),
          body: z.strictObject({ contentType: z.enum(Object.keys(VIDEO_TYPES) as [keyof typeof VIDEO_TYPES, ...(keyof typeof VIDEO_TYPES)[]]) }),
          response: {
            200: z.object({
              uploadUrl: z.string().describe("Signed address: PUT the file here, with this Content-Type"),
              url: z.string().describe("Where the video is public once uploaded"),
              uploadBefore: z.string().describe("When uploadUrl stops working"),
              deleteAfter: z.string().describe("When the video is deleted, about 2 days after upload"),
            }),
            400: errorSchema,
            401: errorSchema,
            429: errorSchema,
            503: errorSchema,
          },
        },
      },
      async (request) => {
        if (!store) throw new ApiError(503, "storage_unavailable", "Video uploads need the CDN (the R2_* settings)");
        const { contentType } = request.body;
        const key = `tmp/videos/${randomUUID()}.${VIDEO_TYPES[contentType]}`;
        const now = Date.now();
        const uploadUrl = await store.presignPut(key, contentType, UPLOAD_SECONDS);
        await audit(db, null, "media.api_video", "media", key);
        return {
          uploadUrl,
          url: store.publicUrl(key),
          uploadBefore: new Date(now + UPLOAD_SECONDS * 1000).toISOString(),
          deleteAfter: new Date(now + UPLOAD_SECONDS * 1000 + KEPT_SECONDS * 1000).toISOString(),
        };
      },
    );

    // The podcast's own feed (GET /podcast.xml): Studio uploads each mp3 straight to the CDN, then
    // publishes the episode. Files under podcast/ are kept for good.
    const episodeSchema = z.object({
      guid: z.string(),
      title: z.string(),
      description: z.string(),
      publishedAt: z.string(),
      durationSeconds: z.number(),
      episodeNumber: z.number().nullable(),
      audioUrl: z.string(),
      audioBytes: z.number(),
      imageUrl: z.string().nullable(),
      parties: z.array(z.string()),
      topics: z.array(z.string()),
      chapters: z.array(z.object({ start: z.number(), title: z.string() })),
      scriptHtml: z.string().nullable(),
      relatedPostSlug: z.string().nullable(),
    });
    const presentEpisode = (e: typeof podcastFeedEpisodes.$inferSelect) => ({
      guid: e.guid, title: e.title, description: e.description, publishedAt: e.publishedAt.toISOString(), durationSeconds: e.durationSeconds,
      episodeNumber: e.episodeNumber, audioUrl: e.audioUrl, audioBytes: e.audioBytes, imageUrl: e.imageUrl,
      parties: e.parties, topics: e.topics, chapters: e.chapters, scriptHtml: e.scriptHtml, relatedPostSlug: e.relatedPostSlug,
    });
    const topicSlugs = new Set(TOPICS.map((t) => t.slug));
    const needStore = () => {
      if (!store) throw new ApiError(503, "storage_unavailable", "The podcast needs the CDN (the R2_* settings)");
      return store;
    };

    app.post(
      "/publish/podcast/upload",
      {
        config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
        schema: {
          tags: ["publish"],
          summary: "Get an address to upload an episode's mp3 to (kept for good), and its public URL",
          description: "PUT the mp3 to `uploadUrl` within an hour (Content-Type audio/mpeg, raw body), then POST /publish/podcast with `audioUrl: url`.",
          headers: z.object({ authorization: z.string().optional() }),
          body: z.strictObject({ contentType: z.literal("audio/mpeg") }),
          response: {
            200: z.object({ uploadUrl: z.string(), url: z.string(), uploadBefore: z.string() }),
            400: errorSchema, 401: errorSchema, 429: errorSchema, 503: errorSchema,
          },
        },
      },
      async () => {
        const cdn = needStore();
        const key = `podcast/episodes/${randomUUID()}.mp3`;
        const uploadUrl = await cdn.presignPut(key, "audio/mpeg", UPLOAD_SECONDS);
        return { uploadUrl, url: cdn.publicUrl(key), uploadBefore: new Date(Date.now() + UPLOAD_SECONDS * 1000).toISOString() };
      },
    );

    app.post(
      "/publish/podcast",
      {
        config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
        schema: {
          tags: ["publish"],
          summary: "Publish (or update) an episode in the podcast feed, once its mp3 is uploaded",
          description:
            "Matched by `guid`: a new guid adds the episode, an existing one replaces its details (podcast apps keep it as the same episode). Without `guid`, a new one is made. `publishedAt` in the future holds it back until then; default now. For importing the old feed, send its guid and pubDate.",
          headers: z.object({ authorization: z.string().optional() }),
          body: z.strictObject({
            audioUrl: z.url({ protocol: /^https$/ }).max(1000).describe("The `url` from POST /publish/podcast/upload, after the PUT"),
            title: z.string().trim().min(1).max(300),
            description: z.string().trim().min(1).max(20_000).describe("HTML allowed (paragraphs, links to the sources)"),
            durationSeconds: z.number().int().min(1).max(24 * 60 * 60),
            episodeNumber: z.number().int().min(1).max(100_000).optional(),
            guid: z.string().trim().min(1).max(200).optional(),
            publishedAt: z.iso.datetime({ offset: true }).optional(),
            imageUrl: z.url({ protocol: /^https$/ }).max(1000).optional().describe("The episode's own square cover, if not the show's"),
            parties: z.array(z.string().trim().min(1).max(60)).max(20).default([]).describe("Slugs of the parties it covers (as on GET /parties), in the order to show"),
            topics: z.array(z.string().trim().min(1).max(60)).max(10).default([]).describe("Topic slugs, as on initiatives (habitacao, saude, educacao…)"),
            chapters: z
              .array(z.strictObject({ start: z.number().int().min(0), title: z.string().trim().min(1).max(200) }))
              .max(100)
              .default([])
              .describe("In order; the first at 0; each before the end of the episode"),
            scriptHtml: z.string().trim().min(1).max(200_000).optional().describe("The script as read: HTML with p, a, ul, ol, li, strong, em, br"),
            relatedPostSlug: z
              .string()
              .regex(/^[a-z0-9-]{1,80}$/)
              .optional()
              .describe("A blog post (editorial) about the episode's main story; shown once that post is published"),
          }),
          response: {
            200: z.object({
              created: z.boolean(),
              feedUrl: z.string(),
              pageUrl: z.string().describe("The episode's page on the site (www.politicando.pt/podcast/<slug>); never changes"),
              episode: episodeSchema,
            }),
            400: errorSchema, 401: errorSchema, 429: errorSchema, 503: errorSchema,
          },
        },
      },
      async (request) => {
        const cdn = needStore();
        const body = request.body;
        const key = cdn.keyOf(body.audioUrl);
        if (!key || !/^podcast\/.+\.mp3$/.test(key)) throw new ApiError(400, "invalid_audio", "audioUrl must be an mp3 uploaded through POST /publish/podcast/upload");
        const known = body.parties.length ? new Set((await db.select({ slug: parties.slug }).from(parties)).map((p) => p.slug)) : new Set<string>();
        const unknownParties = body.parties.filter((slug) => !known.has(slug));
        if (unknownParties.length) throw new ApiError(400, "unknown_party", `No party with the slug ${unknownParties.join(", ")} (see GET /parties)`);
        const unknownTopics = body.topics.filter((slug) => !topicSlugs.has(slug));
        if (unknownTopics.length) throw new ApiError(400, "unknown_topic", `No topic ${unknownTopics.join(", ")}: one of ${[...topicSlugs].join(", ")}`);
        const chapters = body.chapters;
        if (
          chapters.length &&
          (chapters[0]!.start !== 0 || chapters.some((c, i) => i > 0 && c.start <= chapters[i - 1]!.start) || chapters.at(-1)!.start >= body.durationSeconds)
        ) {
          throw new ApiError(400, "invalid_chapters", "Chapters go in order, the first at 0, each starting before the episode ends");
        }
        if (body.relatedPostSlug) {
          const [post] = await db.select({ id: editorialPosts.id }).from(editorialPosts).where(eq(editorialPosts.slug, body.relatedPostSlug));
          if (!post) throw new ApiError(400, "unknown_post", `No blog post with the slug ${body.relatedPostSlug}`);
        }
        const file = await cdn.head(key);
        if (!file || file.size === 0) throw new ApiError(400, "audio_missing", "The mp3 isn't uploaded yet: PUT it to uploadUrl first");
        const guid = body.guid ?? randomUUID();
        const values = {
          guid,
          title: body.title,
          description: body.description,
          publishedAt: body.publishedAt ? new Date(body.publishedAt) : new Date(),
          durationSeconds: body.durationSeconds,
          episodeNumber: body.episodeNumber ?? null,
          audioUrl: body.audioUrl,
          audioBytes: file.size,
          imageUrl: body.imageUrl ?? null,
          parties: [...new Set(body.parties)],
          topics: [...new Set(body.topics)],
          chapters,
          scriptHtml: body.scriptHtml ?? null,
          relatedPostSlug: body.relatedPostSlug ?? null,
        };
        const [existing] = await db.select({ guid: podcastFeedEpisodes.guid }).from(podcastFeedEpisodes).where(eq(podcastFeedEpisodes.guid, guid));
        const [saved] = await db
          .insert(podcastFeedEpisodes)
          .values(values)
          .onConflictDoUpdate({ target: podcastFeedEpisodes.guid, set: { ...values, updatedAt: new Date() } })
          .returning();
        const slug = await assignSlug(db, guid);
        await audit(db, null, existing ? "podcast.api_update" : "podcast.api_publish", "podcast", guid);
        void revalidate(["podcast"]);
        return { created: !existing, feedUrl: FEED_URL, pageUrl: episodePageUrl(slug!), episode: presentEpisode(saved!) };
      },
    );

    app.get(
      "/publish/podcast",
      {
        schema: {
          tags: ["publish"],
          summary: "The feed's episodes, newest first, scheduled ones included: to check an import",
          headers: z.object({ authorization: z.string().optional() }),
          response: { 200: z.object({ items: z.array(episodeSchema) }), 401: errorSchema },
        },
      },
      async () => ({ items: (await db.select().from(podcastFeedEpisodes).orderBy(desc(podcastFeedEpisodes.publishedAt))).map(presentEpisode) }),
    );

    app.delete(
      "/publish/podcast/:guid",
      {
        schema: {
          tags: ["publish"],
          summary: "Take an episode out of the feed (its mp3 stays on the CDN)",
          headers: z.object({ authorization: z.string().optional() }),
          params: z.object({ guid: z.string().min(1).max(200) }),
          response: { 200: z.object({ removed: z.literal(true) }), 401: errorSchema, 404: errorSchema },
        },
      },
      async (request) => {
        const removed = await db.delete(podcastFeedEpisodes).where(eq(podcastFeedEpisodes.guid, request.params.guid)).returning({ guid: podcastFeedEpisodes.guid });
        if (removed.length === 0) throw notFound("Episode");
        await audit(db, null, "podcast.api_remove", "podcast", request.params.guid);
        void revalidate(["podcast"]);
        return { removed: true as const };
      },
    );

    // "O que muda" for State Budget proposals, written from each official PDF by the studio.
    const proposalId = z.object({ id: z.coerce.number().int().min(1).max(2_147_483_647) });
    const proposalExists = async (id: number) =>
      (await db.select({ id: budgetProposals.id }).from(budgetProposals).where(eq(budgetProposals.id, id))).length > 0;

    app.get(
      "/publish/budget/missing",
      {
        schema: {
          tags: ["publish"],
          summary: "Budget proposals without a plain summary yet, latest votes first: the studio's to-do list",
          headers: z.object({ authorization: z.string().optional() }),
          querystring: z.object({
            year: z.coerce.number().int().min(2000).max(2100).optional(),
            voted: z.enum(["true", "false"]).optional().describe("true: only proposals already voted; false: only those still waiting"),
            limit: z.coerce.number().int().min(1).max(200).default(50),
          }),
          response: {
            200: z.object({
              items: z.array(
                z.object({
                  id: z.number(), year: z.number(), number: z.string(), title: z.string(), article: z.string().nullable(),
                  topics: z.array(z.string()), result: z.string(), lastVotedOn: z.string().nullable(), documentUrl: z.string().nullable(),
                }),
              ),
              total: z.number(),
            }),
            401: errorSchema,
          },
        },
      },
      async (request) => {
        const { year, voted, limit } = request.query;
        const where = and(
          isNull(budgetSummaries.proposalId),
          year ? eq(budgetProposals.year, year) : undefined,
          voted === "true" ? sql`${budgetProposals.lastVotedOn} is not null` : voted === "false" ? isNull(budgetProposals.lastVotedOn) : undefined,
        );
        const from = () => db.select().from(budgetProposals).leftJoin(budgetSummaries, eq(budgetSummaries.proposalId, budgetProposals.id));
        const [rows, [{ total } = { total: 0 }]] = await Promise.all([
          from().where(where).orderBy(sql`${budgetProposals.year} desc, ${budgetProposals.lastVotedOn} desc nulls last, ${budgetProposals.id}`).limit(limit),
          db.select({ total: sql<number>`count(*)::int` }).from(budgetProposals).leftJoin(budgetSummaries, eq(budgetSummaries.proposalId, budgetProposals.id)).where(where),
        ]);
        return {
          items: rows.map(({ budget_proposals: p }) => ({
            id: p.id, year: p.year, number: p.number, title: p.title, article: p.article, topics: p.topics,
            result: p.result, lastVotedOn: p.lastVotedOn, documentUrl: p.documentUrl,
          })),
          total,
        };
      },
    );

    app.put(
      "/publish/budget/:id/summary",
      {
        config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
        schema: {
          tags: ["publish"],
          summary: "Set a Budget proposal's plain summary (\"O que muda\"), written from its official PDF",
          headers: z.object({ authorization: z.string().optional() }),
          params: proposalId,
          body: z.strictObject({
            summary: z.string().trim().min(10).max(600).describe("One or two neutral sentences: what the proposal changes"),
            automatic: z.boolean().default(true).describe("True when a model wrote it; the site labels it as an automatic summary"),
          }),
          response: { 200: z.object({ id: z.number(), summary: z.string(), automatic: z.boolean(), changed: z.boolean() }), 400: errorSchema, 401: errorSchema, 404: errorSchema },
        },
      },
      async (request) => {
        const { id } = request.params;
        const { summary, automatic } = request.body;
        if (!(await proposalExists(id))) throw notFound("Proposal");
        const changed = await db
          .insert(budgetSummaries)
          .values({ proposalId: id, summary, automatic, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: budgetSummaries.proposalId,
            set: { summary, automatic, updatedAt: new Date() },
            setWhere: sql`(${budgetSummaries.summary}, ${budgetSummaries.automatic}) is distinct from (${summary}, ${automatic})`,
          })
          .returning({ id: budgetSummaries.proposalId });
        if (changed.length > 0) void revalidate(["budget"]);
        return { id, summary, automatic, changed: changed.length > 0 };
      },
    );

    app.delete(
      "/publish/budget/:id/summary",
      {
        schema: {
          tags: ["publish"],
          summary: "Remove a Budget proposal's plain summary",
          headers: z.object({ authorization: z.string().optional() }),
          params: proposalId,
          response: { 204: z.null(), 401: errorSchema, 404: errorSchema },
        },
      },
      async (request, reply) => {
        const removed = await db.delete(budgetSummaries).where(eq(budgetSummaries.proposalId, request.params.id)).returning({ id: budgetSummaries.proposalId });
        if (removed.length === 0) throw notFound("Summary");
        void revalidate(["budget"]);
        return reply.status(204).send(null);
      },
    );

    app.post(
      "/publish/:slug/unpublish",
      {
        config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
        schema: {
          tags: ["editorial"],
          summary: "Take a post off the site (back to draft), with the team's API key",
          headers: z.object({ authorization: z.string().optional() }),
          params: z.object({ slug: z.string().regex(/^[a-z0-9-]{1,80}$/) }),
          response: { 204: z.null(), 400: errorSchema, 401: errorSchema, 404: errorSchema },
        },
      },
      async (request, reply) => {
        const [row] = await db
          .update(editorialPosts)
          .set({ status: "draft", featured: false, updatedAt: new Date() })
          .where(and(eq(editorialPosts.slug, request.params.slug)))
          .returning({ slug: editorialPosts.slug });
        if (!row) throw notFound("Post");
        await audit(db, null, "editorial.api_unpublish", "editorial", row.slug);
        void revalidate(["blog"]);
        return reply.status(204).send(null);
      },
    );
  };
