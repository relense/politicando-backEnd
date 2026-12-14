import { z } from "zod";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { sql } from "drizzle-orm";
import Fastify, { type FastifyError } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { type Participation, participantFor } from "./accounts/participant.js";
import { READER_COOKIE, readerCookieOptions, sessionReader } from "./accounts/sessions.js";
import type { Db } from "./db/client.js";
import { accountRoutes } from "./modules/accounts/routes.js";
import { notificationRoutes } from "./modules/notifications/routes.js";
import { predictionRoutes } from "./modules/predictions/routes.js";
import { ApiError } from "./errors.js";
import { adminForumRoutes } from "./modules/admin/forums.js";
import { adminRecordRoutes } from "./modules/admin/records.js";
import { adminRoutes } from "./modules/admin/routes.js";
import { adminReaderRoutes } from "./modules/admin/readers.js";
import { adminUserRoutes } from "./modules/admin/users.js";
import { caseRoutes } from "./modules/cases/routes.js";
import { forumRoutes } from "./modules/forums/routes.js";
import { agendaRoutes } from "./modules/agenda/routes.js";
import { editorialRoutes } from "./modules/editorial/routes.js";
import { publishRoutes } from "./modules/editorial/publishApi.js";
import { budgetRoutes } from "./modules/budget/routes.js";
import { loadImage, mediaKey } from "./media/images.js";
import { buildFeed } from "./podcast/feed.js";
import type { ObjectStore } from "./storage/objectStore.js";
import type { Revalidate } from "./revalidate.js";
import { feedbackRoutes } from "./modules/feedback/routes.js";
import { seoRoutes } from "./modules/seo/routes.js";
import { placeRoutes } from "./modules/places/routes.js";
import { localOfficialRoutes } from "./modules/localOfficials/routes.js";
import { articleRoutes } from "./modules/articles/routes.js";
import { storyRoutes } from "./modules/stories/routes.js";
import type { RecaptchaVerifier } from "./modules/comments/recaptcha.js";
import { commentRoutes } from "./modules/comments/routes.js";
import { type NewsletterSettings, newsletterRoutes } from "./modules/newsletter/routes.js";
import type { Mailer } from "./newsletter/mailer.js";
import type { GoogleSettings } from "./accounts/google.js";
import { contractRoutes } from "./modules/contracts/routes.js";
import { historyRoutes } from "./modules/history/routes.js";
import { legislatureRoutes } from "./modules/legislatures/routes.js";
import { explainerRoutes } from "./modules/explainers/routes.js";
import { peopleRoutes } from "./modules/people/routes.js";
import { electionRoutes } from "./modules/elections/routes.js";
import { governmentRoutes } from "./modules/government/routes.js";
import { parliamentRoutes } from "./modules/parliament/routes.js";
import { podcastRoutes } from "./modules/podcast/routes.js";
import { presidencyRoutes } from "./modules/presidency/routes.js";
import { partyRoutes } from "./modules/parties/routes.js";

export interface AppOptions {
  db: Db;
  corsOrigins: string[];
  verifyRecaptcha: RecaptchaVerifier;
  trustProxy?: boolean;
  /**
   * A header our proxy sets to the client's IP and clients can't forge (Render, behind
   * Cloudflare: "true-client-ip"). When set, it's the only source of request.ip: rate limits,
   * reCAPTCHA and forum poster IDs never see a client-sent X-Forwarded-For.
   */
  clientIpHeader?: string;
  logger?: boolean;
  commentLimitPerMinute?: number;
  /** Admin session cookie over HTTPS only (default true; turn off for local HTTP). */
  secureCookies?: boolean;
  loginLimitPerMinute?: number;
  /** Keys anonymous poster IDs. Keep it stable: changing it changes everyone's IDs. */
  forumSecret?: string;
  /** Mail and links for the newsletter; without it, sign-ups answer 503. */
  newsletter?: NewsletterSettings | null;
  /** Precompute the contracts page's totals at start and after imports (the server, not tests). */
  warmCaches?: boolean;
  /**
   * Shared with the frontend's server. Its page renders all come from one address, so with the
   * key it says whose page it is rendering (X-Reader-IP) and limits apply to each reader, not
   * to the frontend as a whole. Without the key, those headers are ignored.
   */
  frontendKey?: string;
  /** Sends the team's answers to feedback; without it, answers are only noted. */
  mailer?: Mailer | null;
  feedbackLimitPerHour?: number;
  /** What needs a reader account (LOGIN_REQUIRED). Default none: anonymous, keyed by IP. */
  loginRequired?: readonly Participation[];
  /** "Passa ou chumba": fewest picks before percentages are shown (PREDICTION_SPLIT_MIN). Default 5. */
  predictionSplitMin?: number;
  /** "Entrar com Google"; without it, those routes answer 503 google_unavailable. */
  google?: GoogleSettings | null;
  registerLimitPerHour?: number;
  /** Keys that may publish blog posts through POST /publish. None: the route doesn't exist. */
  publishKeys?: readonly string[];
  /** This API's public address, for the URLs of uploaded images. */
  publicApiUrl?: string;
  /** Cloudflare R2 (cdn.politicando.pt) for uploads and Studio's videos; without it, images stay in Postgres. */
  store?: ObjectStore | null;
  /** Tells the website a post went live or came off (see src/revalidate.ts). */
  revalidate?: Revalidate;
}

const errorBody = (code: string, message: string) => ({ error: { code, message } });

export const buildApp = async ({
  db,
  corsOrigins,
  verifyRecaptcha,
  trustProxy = false,
  clientIpHeader,
  logger = false,
  commentLimitPerMinute = 5,
  secureCookies = true,
  loginLimitPerMinute = 5,
  forumSecret = randomBytes(32).toString("hex"),
  newsletter = null,
  warmCaches = false,
  frontendKey,
  mailer = null,
  feedbackLimitPerHour = 10,
  loginRequired = [],
  predictionSplitMin = 5,
  google = null,
  registerLimitPerHour = 3,
  publishKeys = [],
  publicApiUrl,
  revalidate,
  store = null,
}: AppOptions) => {
  const proxied = trustProxy || clientIpHeader !== undefined;
  const app = Fastify({ logger, trustProxy: proxied || frontendKey !== undefined, bodyLimit: 64 * 1024 });
  if (clientIpHeader !== undefined) {
    const header = clientIpHeader.toLowerCase();
    // Registered first, so the rate limiter already sees the real address.
    app.addHook("onRequest", async (request) => {
      const value = request.headers[header];
      const ip = (Array.isArray(value) ? value[0] : value)?.split(",")[0]?.trim();
      // Without the header, fall back to the connection's address rather than anything sent.
      if (ip) request.raw.headers["x-forwarded-for"] = ip;
      else delete request.raw.headers["x-forwarded-for"];
    });
  }
  // Frontend renders without a reader (background revalidation) skip the general limit.
  const fromFrontend = new WeakSet<object>();
  if (frontendKey !== undefined) {
    const expected = createHash("sha256").update(frontendKey).digest();
    app.addHook("onRequest", async (request) => {
      const sentKey = request.headers["x-frontend-key"];
      const reader = request.headers["x-reader-ip"];
      delete request.raw.headers["x-frontend-key"];
      delete request.raw.headers["x-reader-ip"];
      // trustProxy is on only for the key's sake: never take a client's own X-Forwarded-For.
      if (!proxied) delete request.raw.headers["x-forwarded-for"];
      if (typeof sentKey !== "string" || !timingSafeEqual(createHash("sha256").update(sentKey).digest(), expected)) return;
      const ip = typeof reader === "string" ? reader.trim() : "";
      if (isIP(ip)) request.raw.headers["x-forwarded-for"] = ip;
      else if (request.method === "GET" || request.method === "HEAD") fromFrontend.add(request.raw);
    });
  }
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof ApiError) {
      return reply.status(error.statusCode).send(errorBody(error.code, error.message));
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.status(400).send(errorBody("invalid_request", error.message));
    }
    // Postgres errors (drizzle wraps them: the original is the cause).
    const cause = (error as { cause?: unknown }).cause;
    const pgCode = (cause && typeof cause === "object" && "code" in cause ? cause.code : undefined) ?? (error as { code?: unknown }).code;
    // A date Postgres can't hold (year 0000 passes the ISO date check): the request's fault.
    if (pgCode === "22008") return reply.status(400).send(errorBody("invalid_date", "A date in the request is out of range"));
    // Overloaded: a query hit the statement timeout, or no connection came free in time.
    if (pgCode === "57014" || /timeout exceeded when trying to connect/i.test(String((cause as Error | undefined)?.message ?? error.message))) {
      request.log.warn({ err: error }, "Database busy");
      return reply.status(503).header("Retry-After", "5").send(errorBody("busy", "The server is busy; try again shortly"));
    }
    const status = error.statusCode ?? 500;
    if (status === 429) {
      return reply.status(429).send(errorBody("rate_limited", "Too many requests"));
    }
    if (status === 413) {
      // The image upload has its own code for "too big", whichever way the body came.
      if (request.url.startsWith("/api/v2/publish/image")) return reply.status(413).send(errorBody("too_large", "Images can be up to 2 MB"));
      return reply.status(413).send(errorBody("payload_too_large", "The request body is too large"));
    }
    if (status >= 500) {
      request.log.error(error);
      return reply.status(status).send(errorBody("internal_error", "Something went wrong"));
    }
    return reply.status(status).send(errorBody("bad_request", error.message));
  });
  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send(errorBody("not_found", "Route not found")),
  );

  // The API serves JSON only; the Swagger UI sets its own policy for /docs.
  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: "cross-origin" },
  });
  await app.register(cookie);
  // The logged-in reader, before the rate limits (those on what readers do count per account).
  app.decorateRequest("reader", null);
  app.decorate("participant", participantFor(loginRequired));
  app.addHook("onRequest", async (request, reply) => {
    const token = request.cookies[READER_COOKIE];
    if (!token) return;
    const session = await sessionReader(db, token);
    request.reader = session?.reader ?? null;
    if (session?.renewedUntil) reply.setCookie(READER_COOKIE, token, { ...readerCookieOptions(secureCookies), expires: session.renewedUntil });
  });
  // Never cached by anyone else: what depends on the reader or admin (/me, /admin), what needs
  // the publish key, and any response that sets a cookie (a renewed session can ride on a
  // public, cacheable page, and a shared cache would hand it to the next reader).
  // Registered after the cookie plugin, so its onSend has already written Set-Cookie.
  const privatePath = /^\/api\/v2\/(?:me|admin|publish)(?:[/?]|$)/;
  app.addHook("onSend", async (request, reply, payload) => {
    if (privatePath.test(request.url) || reply.hasHeader("set-cookie")) reply.header("Cache-Control", "private, no-store");
    return payload;
  });
  // credentials: the website's server forwards the session cookies; only the listed origins may.
  await app.register(cors, { origin: corsOrigins, methods: ["GET", "POST", "PUT", "PATCH", "DELETE"], credentials: true });
  await app.register(rateLimit, {
    max: 300,
    timeWindow: "1 minute",
    keyGenerator: (request) => request.ip,
    allowList: (request) => fromFrontend.has(request.raw),
  });
  await app.register(swagger, {
    openapi: { info: { title: "Politicando API", version: "2.0.0", contact: { name: "Politicando", email: "info@politicando.pt", url: "https://www.politicando.pt" } } },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: "/docs", staticCSP: true });

  const typed = app.withTypeProvider<ZodTypeProvider>();

  // Uploaded images (blog covers): permanent, so cached for a year by browsers and CDNs.
  typed.get(
    "/media/:file",
    { schema: { tags: ["publish"], summary: "An uploaded image, by the URL POST /publish/image returned", params: z.object({ file: z.string().max(80) }) } },
    async (request, reply) => {
      const image = await loadImage(db, request.params.file);
      if (!image) throw new ApiError(404, "not_found", "Image not found");
      // On the CDN: send readers there for good (old posts link here).
      if (image.uploaded) {
        if (store) return reply.header("Cache-Control", "public, max-age=31536000, immutable").redirect(store.publicUrl(mediaKey(request.params.file)), 301);
        throw new ApiError(404, "not_found", "Image not found");
      }
      return reply
        .header("Content-Type", image.contentType)
        .header("Cache-Control", "public, max-age=31536000, immutable")
        .header("Content-Disposition", "inline")
        .send(image.bytes);
    },
  );

  // The podcast's own feed, for every podcast app. Its address must never change (src/podcast/feed.ts).
  typed.get("/podcast.xml", { schema: { tags: ["podcast"], summary: "The podcast's RSS feed (Apple and Podcasting 2.0 tags)" } }, async (_request, reply) => {
    if (!store) throw new ApiError(503, "storage_unavailable", "The podcast feed needs the CDN");
    return reply
      .header("Content-Type", "application/rss+xml; charset=utf-8")
      .header("Cache-Control", "public, max-age=300")
      .send(await buildFeed(db, store));
  });

  // Render's health check: whether this process answers. It doesn't ask the database: when the
  // connections are all busy, a check that waits for one fails, Render restarts the API, and the
  // restart (with every request it had in flight lost) makes things worse, not better.
  // GET /health?db=1 also runs `select 1`, for checking the database by hand.
  typed.get("/health", { schema: { hide: true, querystring: z.object({ db: z.literal("1").optional() }) } }, async (request, reply) => {
    if (!request.query.db) return { status: "ok" };
    try {
      await db.execute(sql`select 1`);
      return { status: "ok" };
    } catch (error) {
      request.log.error(error);
      return reply.status(503).send({ status: "unavailable" });
    }
  });

  await typed.register(
    async (api) => {
      await api.register(partyRoutes(db));
      await api.register(articleRoutes(db, { voteSecret: forumSecret }));
      await api.register(storyRoutes(db, { voteSecret: forumSecret }));
      await api.register(parliamentRoutes(db));
      await api.register(governmentRoutes(db));
      await api.register(presidencyRoutes(db));
      await api.register(electionRoutes(db));
      await api.register(peopleRoutes(db));
      await api.register(explainerRoutes(db));
      await api.register(historyRoutes(db));
      await api.register(legislatureRoutes(db));
      await api.register(contractRoutes(db, { warm: warmCaches, recheckMs: warmCaches ? 60_000 : 0 }));
      await api.register(adminRoutes({ db, secureCookies, loginLimitPerMinute }));
      await api.register(accountRoutes({ db, verifyRecaptcha, secureCookies, loginLimitPerMinute, registerLimitPerHour, mail: newsletter, google }));
      await api.register(notificationRoutes(db));
      await api.register(predictionRoutes(db, { minForPercent: predictionSplitMin }));
      await api.register(adminRecordRoutes(db));
      await api.register(adminForumRoutes(db, forumSecret));
      await api.register(adminUserRoutes(db));
      await api.register(adminReaderRoutes(db));
      await api.register(editorialRoutes(db, { voteSecret: forumSecret, revalidate }));
      await api.register(publishRoutes(db, publishKeys, { apiUrl: publicApiUrl, revalidate, store }));
      await api.register(agendaRoutes(db));
      await api.register(feedbackRoutes({ db, verifyRecaptcha, mailer, siteUrl: newsletter?.siteUrl, limitPerHour: feedbackLimitPerHour }));
      await api.register(seoRoutes(db, { cacheMs: warmCaches ? 10 * 60_000 : 0 }));
      await api.register(placeRoutes(db));
      await api.register(localOfficialRoutes(db));
      await api.register(podcastRoutes(db, store));
      await api.register(budgetRoutes(db));
      await api.register(forumRoutes({ db, verifyRecaptcha, forumSecret, createLimitPerMinute: commentLimitPerMinute }));
      await api.register(caseRoutes(db));
      await api.register(
        newsletterRoutes({ db, verifyRecaptcha, createLimitPerMinute: commentLimitPerMinute, settings: newsletter }),
      );
      await api.register(
        commentRoutes({ db, verifyRecaptcha, createLimitPerMinute: commentLimitPerMinute, voteSecret: forumSecret }),
      );
    },
    { prefix: "/api/v2" },
  );

  return app;
};
