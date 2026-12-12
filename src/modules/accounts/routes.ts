import { limitKey } from "../../accounts/participant.js";
import { RESERVED, looksLikeTeam } from "../../accounts/reserved.js";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { z } from "zod";
import { DUMMY_HASH, hashPassword, verifyPassword } from "../../admin/password.js";
import {
  READER_COOKIE,
  type Reader,
  createReaderSession,
  endReaderSession,
  endReaderSessions,
  readerCookieOptions,
  restrictionOf,
} from "../../accounts/sessions.js";
import { restrictedError } from "../../accounts/participant.js";
import { GoogleError, authorizationUrl, decodeAttempt, encodeAttempt, exchangeCode, newAttempt, randomUsername, sameState, type GoogleSettings } from "../../accounts/google.js";
import { readResetToken, readVerifyToken, passwordFingerprint, resetToken, verifyToken, RESET_TTL_HOURS, VERIFY_TTL_HOURS } from "../../accounts/emailTokens.js";
import type { Db } from "../../db/client.js";
import { type NewsletterSettings, normalEmail } from "../../newsletter/subscribe.js";
import {
  newsletterSubscribers,
  SAVE_KINDS,
  type SaveKind,
  articleVotes,
  commentLikes,
  comments,
  editorialPosts,
  editorialVotes,
  forumPosts,
  forumPostVotes,
  forumThreads,
  forumVotes,
  reports,
  storyVotes,
  userHidden,
  userMutes,
  userReads,
  userIdentities,
  userSaves,
  users,
} from "../../db/schema.js";
import { ApiError } from "../../errors.js";
import { renderEmail } from "../../mail/layout.js";
import { assertPublishable } from "../../moderation/screen.js";
import { followsOf } from "../../notifications/index.js";
import { resolveStoryId, resolveStoryIds, withStory } from "../../stories/merge.js";
import type { RecaptchaVerifier } from "../comments/recaptcha.js";
import { errorSchema } from "../shared.js";
import { inTurn } from "../../db/inTurn.js";

/*
 * Reader accounts: a public username, a password (or a linked Google account), and an optional
 * private email that recovers it. The session is an httpOnly cookie scoped to /api/v2. /me/* syncs what the site used to keep only
 * in the browser: saved, hidden and muted items, stories read, and the reader's own votes.
 */

const MAX_INT = 2_147_483_647;
/** The same caps the site keeps in the browser. */
export const CAPS = { saved: 500, hidden: 500, muted: 50, read: 200 } as const;
/** Failed logins for one username before it's locked for a while. */
const LOCK_AFTER = 10;
const LOCK_MINUTES = 15;

const usernameSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_]{3,20}$/, "3 to 20 letters, digits or _");
const passwordSchema = z.string().min(8).max(200);
const userSchema = z.object({
  id: z.number(),
  username: z.string(),
  createdAt: z.string(),
  email: z.string().nullable().describe("Private: only ever shown to the reader themselves"),
  emailConfirmed: z.boolean().describe("Confirmed by the link we emailed; only then does it recover the password"),
  newsletter: z
    .enum(["none", "pending", "confirmed"])
    .describe("The weekly newsletter for this email: pending until the email (or the newsletter's own link) is confirmed"),
  askForEmail: z
    .boolean()
    .describe("Show the \"add an email so you don't lose the account\" prompt: no confirmed email, and not dismissed in the last 30 days"),
  hasPassword: z
    .boolean()
    .describe("False for accounts made with Google that haven't set one: PUT /me/password then needs no `current`, and DELETE /me takes `username` instead"),
  google: z.boolean().describe("A Google account is linked: \"Entrar com Google\" logs into this account"),
});
/** How long "Agora não" quiets the add-an-email prompt. */
const REMIND_AFTER_DAYS = 30;
/** One reset email per account this often, so the form can't flood an inbox. */
const RESET_EVERY_MINUTES = 10;
const idSchema = z.coerce.number().int().positive().max(MAX_INT);
const muteValue = { source: /^[a-z0-9.-]{1,100}$/, party: /^[a-z0-9-]{1,40}$/ } as const;

/** Where each kind of save goes in /me/state and /me/merge. */
const SAVED_LISTS = { article: "articles", story: "stories", editorial: "editorial", comment: "comments", thread: "threads", reply: "replies" } as const;

const stateSchema = z.object({
  saved: z
    .object({
      articles: z.array(z.number()),
      stories: z.array(z.number()),
      editorial: z.array(z.number()).describe("Blog post ids"),
      comments: z.array(z.number()),
      threads: z.array(z.number()).describe("Forum threads"),
      replies: z.array(z.number()).describe("Forum replies (posts in a thread)"),
    })
    .describe("Ids, newest first. GET /me/saved has the details"),
  hidden: z.array(z.number()).describe("Article ids, newest first"),
  muted: z.object({ sources: z.array(z.string()), parties: z.array(z.string()) }),
  read: z.array(z.number()).describe("Story ids, newest first"),
  follows: z.object({ stories: z.array(z.number()), threads: z.array(z.number()), budgetProposals: z.array(z.number()) }).describe('What the reader follows ("Seguir"), newest first'),
  votes: z.object({
    articles: z.record(z.string(), z.union([z.literal(1), z.literal(-1)])).describe("Article id → 1 or -1"),
    editorial: z.record(z.string(), z.literal(1)).describe('Blog posts marked "Importa": slug → 1'),
    stories: z.array(z.number()).describe('Stories marked "Importa"'),
    comments: z.array(z.number()).describe("Comments liked"),
    forum: z.array(z.number()).describe("Forum threads upvoted"),
    forumPosts: z.array(z.number()).describe("Replies voted for (ideas board)"),
  }),
});

const mergeSchema = z.strictObject({
  saved: z
    .strictObject(Object.fromEntries(Object.values(SAVED_LISTS).map((list) => [list, z.array(idSchema).max(CAPS.saved).default([])])) as Record<(typeof SAVED_LISTS)[SaveKind], z.ZodDefault<z.ZodArray<typeof idSchema>>>)
    .default({ articles: [], stories: [], editorial: [], comments: [], threads: [], replies: [] }),
  hidden: z.array(idSchema).max(CAPS.hidden).default([]),
  muted: z
    .strictObject({
      sources: z.array(z.string().regex(muteValue.source)).max(CAPS.muted).default([]),
      parties: z.array(z.string().regex(muteValue.party)).max(CAPS.muted).default([]),
    })
    .default({ sources: [], parties: [] }),
  read: z.array(idSchema).max(CAPS.read).default([]),
});

const errors = { 400: errorSchema, 401: errorSchema };
const pgCode = (error: unknown) => (error as { cause?: { code?: string }; code?: string })?.cause?.code ?? (error as { code?: string })?.code;
const pgConstraint = (error: unknown) =>
  (error as { cause?: { constraint?: string }; constraint?: string })?.cause?.constraint ?? (error as { constraint?: string })?.constraint;
/** Holds "Entrar com Google"'s state, nonce and PKCE verifier between the two steps (ten minutes). */
const GOOGLE_COOKIE = "politicando_google";

export interface AccountRouteOptions {
  db: Db;
  verifyRecaptcha: RecaptchaVerifier;
  secureCookies: boolean;
  loginLimitPerMinute?: number;
  registerLimitPerHour?: number;
  /** Mail and the signing secret (the newsletter's): without it, account emails answer 503. */
  mail?: NewsletterSettings | null;
  /** "Entrar com Google": without it, /auth/google/* answer 503 google_unavailable. */
  google?: GoogleSettings | null;
}

export const accountRoutes =
  ({ db, verifyRecaptcha, secureCookies, loginLimitPerMinute = 5, registerLimitPerHour = 3, mail = null, google = null }: AccountRouteOptions): FastifyPluginAsyncZod =>
  async (app) => {
    const cookie = readerCookieOptions(secureCookies);
    // Everything here is about the reader (and now their email): never cached by anyone else.
    app.addHook("onSend", async (_request, reply) => {
      reply.header("Cache-Control", "private, no-store");
    });
    const failures = new Map<string, { count: number; until: number }>();

    const requireReader = (request: FastifyRequest): Reader => {
      if (!request.reader) throw new ApiError(401, "unauthenticated", "Log in first");
      return request.reader;
    };

    const startSession = async (reply: FastifyReply, userId: number) => {
      const { token, expiresAt } = await createReaderSession(db, userId);
      reply.setCookie(READER_COOKIE, token, { ...cookie, expires: expiresAt });
    };

    const checkHuman = async (token: string, request: FastifyRequest) => {
      let human: boolean;
      try {
        human = await verifyRecaptcha(token, request.ip);
      } catch (error) {
        request.log.error(error, "reCAPTCHA verification unavailable");
        throw new ApiError(503, "recaptcha_unavailable", "Accounts are temporarily unavailable");
      }
      if (!human) throw new ApiError(403, "recaptcha_failed", "reCAPTCHA verification failed");
    };

    /**
     * The newsletter for the account's email: subscribed, waiting for the newsletter's own
     * confirmation, or not. Only for a confirmed email: anyone can type someone else's address,
     * and the account mustn't learn whether that person reads the newsletter.
     */
    const newsletterOf = async (email: string | null, emailConfirmedAt: Date | null, wanted: boolean): Promise<"none" | "pending" | "confirmed"> => {
      // Unconfirmed: only the account's own wish, never the address's state.
      if (!email || !emailConfirmedAt) return email && wanted ? "pending" : "none";
      const [row] = await db.select({ confirmedAt: newsletterSubscribers.confirmedAt }).from(newsletterSubscribers).where(eq(newsletterSubscribers.email, email));
      return !row ? "none" : row.confirmedAt ? "confirmed" : "pending";
    };

    const publicUser = async (u: typeof users.$inferSelect) => ({
      id: u.id,
      username: u.username,
      createdAt: u.createdAt.toISOString(),
      email: u.email,
      emailConfirmed: u.emailConfirmedAt !== null,
      askForEmail: u.emailConfirmedAt === null && (u.emailRemindedAt === null || Date.now() - u.emailRemindedAt.getTime() > REMIND_AFTER_DAYS * 86_400_000),
      newsletter: await newsletterOf(u.email, u.emailConfirmedAt, u.newsletterWanted),
      hasPassword: u.passwordHash !== null,
      google: (await db.select({ userId: userIdentities.userId }).from(userIdentities).where(and(eq(userIdentities.userId, u.id), eq(userIdentities.provider, "google"))).limit(1)).length > 0,
    });

    // --- Account emails ---------------------------------------------------------------
    // Links open pages on the website, where a button does the work: mail scanners open every link.

    const sitePage = (path: string, token: string) => `${mail!.siteUrl.replace(/\/$/, "")}${path}?token=${encodeURIComponent(token)}`;
    const requireMail = () => {
      if (!mail) throw new ApiError(503, "mail_unavailable", "Email isn't available right now");
      return mail;
    };

    /** Emails the link that confirms the address; `newsletter` only changes its text (the account's choice decides). False when it couldn't be sent. */
    const sendVerification = async (request: FastifyRequest, user: { id: number; username: string }, email: string, newsletter: boolean) => {
      const settings = requireMail();
      try {
        await settings.mailer({
          to: email,
          subject: "Confirma o teu email no Politicando",
          ...renderEmail(
            {
              preheader: `Um clique para confirmares o email da conta «${user.username}».`,
              heading: "Confirma o teu email",
              paragraphs: [
                `Este endereço foi indicado para a conta «${user.username}» no Politicando.`,
                newsletter
                  ? "Confirma-o para poderes recuperar a conta se te esqueceres da palavra-passe. Ao confirmares, ficas também inscrito na newsletter semanal."
                  : "Confirma-o para poderes recuperar a conta se te esqueceres da palavra-passe.",
              ],
              button: { label: "Confirmar email", url: sitePage("/conta/confirmar-email", verifyToken(settings.secret, user.id, email, Date.now(), newsletter)) },
              notes: [
                `A ligação é válida durante ${VERIFY_TTL_HOURS / 24} dias. Abre a página e carrega em «Confirmar».`,
                "Se não foste tu, ignora este email: sem confirmação, não acontece nada.",
              ],
            },
            settings.siteUrl,
          ),
        });
        return true;
      } catch (error) {
        request.log.error(error, "Account email confirmation failed");
        return false;
      }
    };

    /**
     * Refuses an address another account has already confirmed. An unconfirmed one doesn't count:
     * typing someone else's address mustn't block them (the confirmation link settles it).
     */
    const assertEmailFree = async (email: string, exceptUserId?: number) => {
      const [owner] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, email), sql`${users.emailConfirmedAt} is not null`))
        .limit(1);
      if (owner && owner.id !== exceptUserId) throw new ApiError(409, "email_taken", "Another account already uses this email");
    };

    /** Subscribes a confirmed address (or confirms its pending sign-up). */
    const subscribeConfirmed = (email: string) =>
      db
        .insert(newsletterSubscribers)
        .values({ email, confirmedAt: new Date() })
        .onConflictDoUpdate({ target: newsletterSubscribers.email, set: { confirmedAt: sql`coalesce(${newsletterSubscribers.confirmedAt}, now())` } });
    const lastReset = new Map<number, number>();
    /** When PUT /me/newsletter last sent a confirmation, per account (id and creation time) and address. */
    const lastVerification = new Map<string, number>();
    const RESEND_MINUTES = 10;

    /** Keeps the newest `cap` rows of one list. */
    const trim = async (table: "user_saves" | "user_hidden" | "user_mutes" | "user_reads", userId: number, cap: number, kind?: string) => {
      const byKind = kind ? sql`and kind = ${kind}` : sql``;
      await db.execute(sql`
        delete from ${sql.raw(table)} where user_id = ${userId} ${byKind} and ctid in (
          select ctid from ${sql.raw(table)} where user_id = ${userId} ${byKind} order by created_at desc offset ${cap})`);
    };

    const state = async (userId: number): Promise<z.infer<typeof stateSchema>> => {
      const [saves, hidden, mutes, reads, aVotes, eVotes, sVotes, likes, fVotes, pVotes] = await db.transaction(async (tx) =>
        // One connection for all ten, one after another: in parallel they'd take the whole pool.
        inTurn(
          () => tx.select({ kind: userSaves.kind, id: userSaves.targetId }).from(userSaves).where(eq(userSaves.userId, userId)).orderBy(desc(userSaves.createdAt)),
          () => tx.select({ id: userHidden.articleId }).from(userHidden).where(eq(userHidden.userId, userId)).orderBy(desc(userHidden.createdAt)),
          () => tx.select({ kind: userMutes.kind, value: userMutes.value }).from(userMutes).where(eq(userMutes.userId, userId)).orderBy(desc(userMutes.createdAt)),
          () => tx.select({ id: userReads.storyId }).from(userReads).where(eq(userReads.userId, userId)).orderBy(desc(userReads.createdAt)),
          () => tx.select({ id: articleVotes.articleId, value: articleVotes.value }).from(articleVotes).where(eq(articleVotes.userId, userId)),
          () => tx
            .select({ slug: editorialPosts.slug })
            .from(editorialVotes)
            .innerJoin(editorialPosts, eq(editorialPosts.id, editorialVotes.postId))
            .where(eq(editorialVotes.userId, userId)),
          () => tx.select({ id: storyVotes.storyId }).from(storyVotes).where(eq(storyVotes.userId, userId)),
          () => tx.select({ id: commentLikes.commentId }).from(commentLikes).where(eq(commentLikes.userId, userId)),
          // The reader's own votes only: one carried from a duplicate isn't shown on the original, so
          // they can still vote there themselves (which makes it theirs, kept if the duplicate is unmarked).
          () => tx.select({ id: forumVotes.threadId }).from(forumVotes).where(and(eq(forumVotes.userId, userId), isNull(forumVotes.fromThreadId))),
          () => tx.select({ id: forumPostVotes.postId }).from(forumPostVotes).where(eq(forumPostVotes.userId, userId)),
        ),
      );
      const vote = (v: number) => (v > 0 ? 1 : -1) as 1 | -1;
      return {
        saved: Object.fromEntries(SAVE_KINDS.map((kind) => [SAVED_LISTS[kind], saves.filter((s) => s.kind === kind).map((s) => s.id)])) as z.infer<typeof stateSchema>["saved"],
        hidden: hidden.map((h) => h.id),
        muted: { sources: mutes.filter((m) => m.kind === "source").map((m) => m.value), parties: mutes.filter((m) => m.kind === "party").map((m) => m.value) },
        read: reads.map((r) => r.id),
        follows: await followsOf(db, userId),
        votes: {
          articles: Object.fromEntries(aVotes.map((v) => [String(v.id), vote(v.value)])),
          editorial: Object.fromEntries(eVotes.map((v) => [v.slug, 1 as const])),
          stories: sVotes.map((v) => v.id),
          comments: likes.map((v) => v.id),
          forum: fVotes.map((v) => v.id),
          forumPosts: pVotes.map((v) => v.id),
        },
      };
    };

    // --- Logging in ---------------------------------------------------------------------

    app.post(
      "/auth/register",
      {
        config: { rateLimit: { max: registerLimitPerHour, timeWindow: "1 hour" } },
        schema: {
          tags: ["accounts"],
          summary: "Create an account and log in (sets an httpOnly session cookie scoped to /api/v2)",
          description:
            "`email` is optional (private; confirmed by a link, then it recovers the password). One another account has confirmed: 409 `email_taken`. `newsletter: true` needs it and subscribes the same address once confirmed.",
          body: z.strictObject({
            username: usernameSchema,
            password: passwordSchema,
            recaptchaToken: z.string().min(1).max(4_096),
            email: z.string().max(320).nullish(),
            newsletter: z.boolean().default(false),
            signupFrom: z.unknown().optional().describe("The site page they signed up from: a path starting with /, at most 300 characters. Anything else is ignored"),
          }),
          response: {
            201: z.object({
              user: userSchema,
              emailSent: z.boolean().optional().describe("Present when an email was given: whether the confirmation went out"),
              newsletter: z.literal("pending").optional().describe("Asked for: subscribed once the email is confirmed"),
            }),
            400: errorSchema,
            403: errorSchema,
            409: errorSchema,
            429: errorSchema,
            503: errorSchema,
          },
        },
      },
      async (request, reply) => {
        const { username, password, recaptchaToken, newsletter } = request.body;
        // The team's names, and anything that reads like the team ("Admin_PT", "EquipaPoliticando").
        if (RESERVED.has(username.toLowerCase()) || looksLikeTeam(username)) throw new ApiError(409, "username_taken", "That username is taken");
        assertPublishable(username);
        const given = request.body.email?.trim() ? normalEmail(request.body.email) : null;
        if ((request.body.email?.trim() && !given) || (newsletter && !given)) throw new ApiError(400, "invalid_email", "That is not a valid email address");
        if (given) requireMail();
        // After the reCAPTCHA, so finding out which addresses have accounts costs a solved challenge each.
        await checkHuman(recaptchaToken, request);
        if (given) await assertEmailFree(given);
        let created;
        try {
          [created] = await db
            .insert(users)
            .values({
              username, passwordHash: await hashPassword(password), lastLoginAt: new Date(), lastSeenAt: new Date(), email: given,
              newsletterWanted: newsletter && given !== null, signupFrom: sitePath(request.body.signupFrom),
            })
            .returning();
        } catch (error) {
          if (pgCode(error) === "23505") throw new ApiError(409, "username_taken", "That username is taken");
          throw error;
        }
        await startSession(reply, created!.id);
        if (!given) return reply.status(201).send({ user: (await publicUser(created!)) });
        const emailSent = await sendVerification(request, created!, given, newsletter);
        return reply.status(201).send({ user: (await publicUser(created!)), emailSent, ...(newsletter && { newsletter: "pending" as const }) });
      },
    );

    app.post(
      "/auth/login",
      {
        config: { rateLimit: { max: loginLimitPerMinute, timeWindow: "1 minute" } },
        schema: {
          tags: ["accounts"],
          summary: "Log in (sets an httpOnly session cookie scoped to /api/v2)",
          body: z.strictObject({ username: z.string().trim().max(40), password: z.string().max(200), recaptchaToken: z.string().min(1).max(4_096) }),
          description: "A banned or suspended account gets 403 `account_banned` / `account_suspended` (with the right password only).",
          response: { 200: z.object({ user: userSchema }), 400: errorSchema, 401: errorSchema, 403: errorSchema, 429: errorSchema, 503: errorSchema },
        },
      },
      async (request, reply) => {
        const { username, password, recaptchaToken } = request.body;
        const name = username.toLowerCase();
        const lock = failures.get(name);
        if (lock && lock.count >= LOCK_AFTER && lock.until > Date.now()) {
          throw new ApiError(429, "too_many_attempts", "Too many failed attempts: try again in a few minutes");
        }
        await checkHuman(recaptchaToken, request);
        const [user] = await db.select().from(users).where(sql`lower(${users.username}) = ${name}`);
        // Unknown names are checked against a dummy hash, so the time doesn't tell them apart.
        const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
        if (!user || !ok) {
          const count = (lock && lock.until > Date.now() ? lock.count : 0) + 1;
          // Bounded: drop the oldest names, never everyone's lock at once.
          if (failures.size > 10_000) for (const old of [...failures.keys()].slice(0, 1_000)) failures.delete(old);
          failures.set(name, { count, until: Date.now() + LOCK_MINUTES * 60_000 });
          throw new ApiError(401, "invalid_credentials", "Wrong username or password");
        }
        failures.delete(name);
        // Told only once the password is right: banned or suspended, and until when.
        const restriction = restrictionOf(user);
        if (restriction) throw restrictedError(restriction);
        await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
        await startSession(reply, user.id);
        return { user: (await publicUser(user)) };
      },
    );

    app.post(
      "/auth/logout",
      { schema: { tags: ["accounts"], summary: "Log out (ends this session)", response: { 204: z.null() } } },
      async (request, reply) => {
        const token = request.cookies[READER_COOKIE];
        if (token) await endReaderSession(db, token);
        reply.clearCookie(READER_COOKIE, cookie);
        return reply.status(204).send(null);
      },
    );


    // --- Entrar com Google (src/accounts/google.ts) ---------------------------------------

    const googleCookie = { path: "/api/v2/auth/google", httpOnly: true, sameSite: "lax" as const, secure: secureCookies };
    const requireGoogle = () => {
      if (!google) throw new ApiError(503, "google_unavailable", "Signing in with Google isn't available right now");
      return google;
    };

    /** The account a Google identity logs into: linked already, or the one with that confirmed email (then linked), or a new one. */
    const googleAccount = async (subject: string, email: string, signupFrom: string | null) => {
      const linked = async () =>
        (await db.select({ user: users }).from(userIdentities).innerJoin(users, eq(users.id, userIdentities.userId))
          .where(and(eq(userIdentities.provider, "google"), eq(userIdentities.subject, subject))))[0]?.user;
      const byEmail = async () => (await db.select().from(users).where(and(eq(users.email, email), sql`${users.emailConfirmedAt} is not null`)))[0];
      const link = async (userId: number) => {
        await db.insert(userIdentities).values({ provider: "google", subject, userId, email }).onConflictDoNothing();
        return linked();
      };

      const known = await linked();
      if (known) return { user: known, created: false };
      // An account that confirmed this address is the same person: Google has verified it too.
      // Never one that hasn't confirmed it (anyone can type an address).
      const owner = await byEmail();
      if (owner) return { user: (await link(owner.id))!, created: false };

      for (let attempt = 0; attempt < 10; attempt++) {
        try {
          const user = await db.transaction(async (tx) => {
            const [created] = await tx
              .insert(users)
              .values({
                username: randomUsername(attempt < 5 ? 6 : 9), passwordHash: null, email, emailConfirmedAt: new Date(),
                lastLoginAt: new Date(), lastSeenAt: new Date(), signupFrom,
              })
              .returning();
            await tx.insert(userIdentities).values({ provider: "google", subject, userId: created!.id, email });
            return created!;
          });
          return { user, created: true };
        } catch (error) {
          if (pgCode(error) !== "23505") throw error;
          // Two tabs finishing at once: the other one made the account, or confirmed the address. Use it.
          const raced = (await linked()) ?? (await byEmail().then((u) => (u ? link(u.id) : undefined)));
          if (raced) return { user: raced, created: false };
          if (pgConstraint(error) !== "users_username_idx") throw error;
          // The random username was taken: draw another.
        }
      }
      throw new ApiError(503, "google_unavailable", "Couldn't create the account: try again");
    };

    app.post(
      "/auth/google/start",
      {
        config: { rateLimit: { max: loginLimitPerMinute * 4, timeWindow: "1 minute" } },
        schema: {
          tags: ["accounts"],
          summary: "\"Entrar com Google\", step 1: the Google address to send the reader to",
          description:
            "Sets a short-lived httpOnly cookie (ten minutes, Path=/api/v2/auth/google) that step 2 checks, so call it through the site's server like every /auth route. " +
            "Then navigate the browser to `url`. Google sends the reader back to <site>/conta/google?code=…&state=…",
          body: z.strictObject({
            returnTo: z.unknown().optional().describe("The site page to go back to afterwards: a path starting with /, at most 300 characters. Anything else is ignored"),
          }),
          response: { 200: z.object({ url: z.string() }), 400: errorSchema, 429: errorSchema, 503: errorSchema },
        },
      },
      async (request, reply) => {
        const settings = requireGoogle();
        const attempt = newAttempt(sitePath(request.body.returnTo));
        reply.setCookie(GOOGLE_COOKIE, encodeAttempt(attempt), { ...googleCookie, maxAge: 600 });
        return { url: authorizationUrl(settings, attempt) };
      },
    );

    app.post(
      "/auth/google/callback",
      {
        config: { rateLimit: { max: loginLimitPerMinute * 4, timeWindow: "1 minute" } },
        schema: {
          tags: ["accounts"],
          summary: "\"Entrar com Google\", step 2: log in with the code Google returned (sets the session cookie)",
          description:
            "The /conta/google page posts the `code` and `state` from its address. Logs into the account linked to that Google account, or the one that confirmed the same email, " +
            "or creates one with a random username (`leitor_482913`) that the reader can change (PATCH /me/username). `created` says which, for the welcome step. Nothing subscribes the newsletter. " +
            "400 `google_failed`: expired, already used, or not started in this browser (start again). 400 `google_email_unverified`: the Google account has no verified email. " +
            "403 `account_banned` / `account_suspended` as on /auth/login. 503 `google_unavailable`: not set up, or Google didn't answer.",
          body: z.strictObject({ code: z.string().min(1).max(2_000), state: z.string().min(1).max(200) }),
          response: {
            200: z.object({
              user: userSchema,
              created: z.boolean().describe("A new account was made: show its username, a way to change it, and the (unticked) newsletter box"),
              returnTo: z.string().nullable().describe("The page step 1 was given, to go back to"),
            }),
            400: errorSchema,
            403: errorSchema,
            429: errorSchema,
            503: errorSchema,
          },
        },
      },
      async (request, reply) => {
        const settings = requireGoogle();
        const attempt = decodeAttempt(request.cookies[GOOGLE_COOKIE]);
        // One use: whatever happens next, this attempt is over.
        reply.clearCookie(GOOGLE_COOKIE, googleCookie);
        if (!attempt || !sameState(attempt, request.body.state)) {
          throw new ApiError(400, "google_failed", "This sign-in expired or didn't start in this browser: try again");
        }
        let identity: Awaited<ReturnType<typeof exchangeCode>>;
        try {
          identity = await exchangeCode(settings, request.body.code, attempt);
        } catch (error) {
          if (!(error instanceof GoogleError)) throw error;
          request.log.warn({ reason: error.reason }, error.message);
          if (error.reason === "unavailable") throw new ApiError(503, "google_unavailable", "Google didn't answer: try again");
          throw new ApiError(400, "google_failed", "Google didn't confirm this sign-in: try again");
        }
        const email = identity.email ? normalEmail(identity.email) : null;
        if (!email) throw new ApiError(400, "google_email_unverified", "This Google account has no verified email");

        const { user, created } = await googleAccount(identity.subject, email, attempt.returnTo);
        const restriction = restrictionOf(user);
        if (restriction) throw restrictedError(restriction);
        await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
        await db.update(userIdentities).set({ lastUsedAt: new Date() }).where(and(eq(userIdentities.provider, "google"), eq(userIdentities.subject, identity.subject)));
        await startSession(reply, user.id);
        return { user: await publicUser(user), created, returnTo: attempt.returnTo };
      },
    );

    app.post(
      "/auth/email/confirm",
      {
        config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
        schema: {
          tags: ["accounts"],
          summary: "The «Confirmar» button on /conta/confirmar-email: confirms the account's email (and the newsletter, if asked for)",
          description: "Works logged out too (the link may be opened on another device). Call it on the button press, never on page load.",
          body: z.strictObject({ token: z.string().max(1_000) }),
          response: { 200: z.object({ status: z.literal("confirmed"), newsletter: z.boolean() }), 400: errorSchema, 409: errorSchema },
        },
      },
      async (request) => {
        const read = mail ? readVerifyToken(mail.secret, request.body.token) : null;
        if (!read) throw new ApiError(400, "invalid_token", "The link is not valid or has expired");
        let confirmed;
        try {
          [confirmed] = await db
            .update(users)
            .set({ emailConfirmedAt: sql`coalesce(${users.emailConfirmedAt}, now())` })
            .where(and(eq(users.id, read.userId), eq(users.email, read.email), sql`${users.disabledAt} is null`))
            .returning({ id: users.id });
        } catch (error) {
          if (pgCode(error) === "23505") throw new ApiError(409, "email_taken", "Another account already uses this email");
          throw error;
        }
        // No row: the account changed its email since, or is gone.
        if (!confirmed) throw new ApiError(400, "invalid_token", "The link is no longer valid");
        // The newsletter if the account wants it now (its latest choice, whichever link this is).
        // Taken and cleared in one statement, for this same address, so a change made meanwhile isn't lost.
        const [wanted] = await db
          .update(users)
          .set({ newsletterWanted: false })
          .where(and(eq(users.id, read.userId), eq(users.email, read.email), eq(users.newsletterWanted, true)))
          .returning({ id: users.id });
        const subscribed = wanted !== undefined;
        if (subscribed) await subscribeConfirmed(read.email);
        return { status: "confirmed" as const, newsletter: subscribed };
      },
    );

    app.post(
      "/auth/password/forgot",
      {
        config: { rateLimit: { max: loginLimitPerMinute, timeWindow: "1 minute" } },
        schema: {
          tags: ["accounts"],
          summary: "\"Esqueci-me da palavra-passe\": emails a reset link to the account with this confirmed email",
          description: `Always 202, so it never tells whether an address has an account. The link (with the username, in case that's what was forgotten) is valid for ${RESET_TTL_HOURS} hour and works once.`,
          body: z.strictObject({ email: z.string().max(320), recaptchaToken: z.string().min(1).max(4_096) }),
          response: { 202: z.object({ status: z.literal("sent") }), 400: errorSchema, 403: errorSchema, 429: errorSchema, 503: errorSchema },
        },
      },
      async (request, reply) => {
        const email = normalEmail(request.body.email);
        if (!email) throw new ApiError(400, "invalid_email", "That is not a valid email address");
        const settings = requireMail();
        await checkHuman(request.body.recaptchaToken, request);
        const [user] = await db
          .select()
          .from(users)
          .where(and(eq(users.email, email), sql`${users.emailConfirmedAt} is not null and ${users.disabledAt} is null`));
        const last = user ? lastReset.get(user.id) : undefined;
        if (user && (last === undefined || Date.now() - last > RESET_EVERY_MINUTES * 60_000)) {
          if (lastReset.size > 10_000) lastReset.clear();
          lastReset.set(user.id, Date.now());
          // Not awaited: the answer comes as fast whether or not the address has an account, and a
          // failure mustn't tell either.
          void settings
            .mailer({
              to: email,
              subject: "Recuperar a tua conta no Politicando",
              ...renderEmail(
                {
                  preheader: `Escolhe uma nova palavra-passe para a conta «${user.username}».`,
                  heading: "Escolhe uma nova palavra-passe",
                  paragraphs: [`Pediram para mudar a palavra-passe da conta «${user.username}» no Politicando.`],
                  button: { label: "Escolher palavra-passe", url: sitePage("/conta/nova-palavra-passe", resetToken(settings.secret, user.id, user.passwordHash)) },
                  notes: [
                    `A ligação é válida durante ${RESET_TTL_HOURS} hora e só funciona uma vez.`,
                    "Se não foste tu, ignora este email: a palavra-passe fica igual.",
                  ],
                },
                settings.siteUrl,
              ),
            })
            .catch((error: unknown) => request.log.error(error, "Password reset email failed"));
        }
        return reply.status(202).send({ status: "sent" as const });
      },
    );

    app.post(
      "/auth/password/reset",
      {
        config: { rateLimit: { max: loginLimitPerMinute, timeWindow: "1 minute" } },
        schema: {
          tags: ["accounts"],
          summary: "Sets a new password from the reset link (/conta/nova-palavra-passe), logs out everywhere else and logs in here",
          body: z.strictObject({ token: z.string().max(1_000), password: passwordSchema }),
          response: { 200: z.object({ user: userSchema }), 400: errorSchema, 429: errorSchema },
        },
      },
      async (request, reply) => {
        const read = mail ? readResetToken(mail.secret, request.body.token) : null;
        const [user] = read ? await db.select().from(users).where(eq(users.id, read.userId)) : [];
        if (!read || !user || user.disabledAt || passwordFingerprint(user.passwordHash) !== read.fingerprint) {
          throw new ApiError(400, "invalid_token", "The link is not valid, has expired or was already used");
        }
        const [updated] = await db
          .update(users)
          .set({ passwordHash: await hashPassword(request.body.password), lastLoginAt: new Date() })
          .where(and(eq(users.id, user.id), user.passwordHash === null ? isNull(users.passwordHash) : eq(users.passwordHash, user.passwordHash)))
          .returning();
        if (!updated) throw new ApiError(400, "invalid_token", "The link was already used");
        await endReaderSessions(db, user.id);
        failures.delete(user.username.toLowerCase());
        lastReset.delete(user.id);
        await startSession(reply, user.id);
        return { user: (await publicUser(updated)) };
      },
    );

    // --- The account -------------------------------------------------------------------

    app.get(
      "/me",
      { schema: { tags: ["accounts"], summary: "The logged-in reader, or 401", response: { 200: userSchema, 401: errorSchema } } },
      async (request) => {
        const reader = requireReader(request);
        const [user] = await db.select().from(users).where(eq(users.id, reader.id));
        return (await publicUser(user!));
      },
    );

    app.put(
      "/me/email",
      {
        config: { rateLimit: { max: 5, timeWindow: "1 hour", keyGenerator: limitKey } },
        schema: {
          tags: ["accounts"],
          summary: "Add or change the account's email: stored unconfirmed and a confirmation link is emailed",
          description: "The same confirmed address again changes nothing. An address another account has confirmed: 409 `email_taken`. `newsletter: true` also subscribes it, once confirmed.",
          body: z.strictObject({
            email: z.string().max(320),
            newsletter: z
              .boolean()
              .optional()
              .describe("Subscribe this address too, once confirmed. Left out: kept as chosen before for the same address (\"Reenviar\"), off for a new one"),
          }),
          response: { 200: z.object({ user: userSchema, emailSent: z.boolean() }), ...errors, 409: errorSchema, 429: errorSchema, 503: errorSchema },
        },
      },
      async (request, reply) => {
        const reader = requireReader(request);
        const email = normalEmail(request.body.email);
        if (!email) throw new ApiError(400, "invalid_email", "That is not a valid email address");
        requireMail();
        reply.header("Cache-Control", "private, no-store");
        const [current] = await db.select().from(users).where(eq(users.id, reader.id));
        if (current!.email === email && current!.emailConfirmedAt) {
          if (request.body.newsletter) await subscribeConfirmed(email);
          return { user: (await publicUser(current!)), emailSent: false };
        }
        await assertEmailFree(email, reader.id);
        // The wish for the newsletter: as given; left out, kept for the same address (a resend) and
        // off for a new one.
        const wanted = request.body.newsletter ?? (current!.email === email ? current!.newsletterWanted : false);
        const [updated] = await db.update(users).set({ email, emailConfirmedAt: null, newsletterWanted: wanted }).where(eq(users.id, reader.id)).returning();
        return { user: (await publicUser(updated!)), emailSent: await sendVerification(request, updated!, email, wanted) };
      },
    );

    app.delete(
      "/me/email",
      {
        schema: {
          tags: ["accounts"],
          summary: "Remove the account's email (the newsletter, if subscribed, is separate: its emails carry their own unsubscribe link)",
          response: { 204: z.null(), 401: errorSchema },
        },
      },
      async (request, reply) => {
        const reader = requireReader(request);
        await db.update(users).set({ email: null, emailConfirmedAt: null, newsletterWanted: false }).where(eq(users.id, reader.id));
        return reply.status(204).send(null);
      },
    );

    app.post(
      "/me/email/remind-later",
      {
        schema: {
          tags: ["accounts"],
          summary: `"Agora não" on the add-an-email prompt: askForEmail stays false for ${REMIND_AFTER_DAYS} days`,
          response: { 204: z.null(), 401: errorSchema },
        },
      },
      async (request, reply) => {
        const reader = requireReader(request);
        await db.update(users).set({ emailRemindedAt: new Date() }).where(eq(users.id, reader.id));
        return reply.status(204).send(null);
      },
    );

    app.put(
      "/me/newsletter",
      {
        config: { rateLimit: { max: 10, timeWindow: "1 hour", keyGenerator: limitKey } },
        schema: {
          tags: ["accounts"],
          summary: "The profile's newsletter switch, on: subscribes the account's email",
          description:
            "With a confirmed email it's subscribed at once (confirmed). With an unconfirmed one it's pending (GET /me says so too), and the confirmation email is sent again (at most every 10 minutes): confirming the email subscribes it. 409 no_email without an email (ask for one first).",
          response: { 200: z.object({ newsletter: z.enum(["pending", "confirmed"]), emailSent: z.boolean() }), ...errors, 409: errorSchema, 429: errorSchema, 503: errorSchema },
        },
      },
      async (request) => {
        const reader = requireReader(request);
        const [user] = await db.select().from(users).where(eq(users.id, reader.id));
        if (!user!.email) throw new ApiError(409, "no_email", "Add an email to the account first");
        if (user!.emailConfirmedAt) {
          await subscribeConfirmed(user!.email);
          return { newsletter: "confirmed" as const, emailSent: false };
        }
        // Unconfirmed: the wish is kept on the account and applied when the email is confirmed; the
        // address's own subscription (it may be someone else's) is never read or touched.
        requireMail();
        await db.update(users).set({ newsletterWanted: true }).where(eq(users.id, user!.id));
        // The confirmation goes again (it now mentions the newsletter), at most every RESEND_MINUTES.
        const throttleKey = `${user!.id}:${+user!.createdAt}:${user!.email.toLowerCase()}`;
        const last = lastVerification.get(throttleKey) ?? 0;
        if (Date.now() - last < RESEND_MINUTES * 60_000) return { newsletter: "pending" as const, emailSent: false };
        const emailSent = await sendVerification(request, user!, user!.email, true);
        if (emailSent) {
          if (lastVerification.size > 10_000) lastVerification.clear();
          lastVerification.set(throttleKey, Date.now());
        }
        return { newsletter: "pending" as const, emailSent };
      },
    );

    app.delete(
      "/me/newsletter",
      {
        schema: {
          tags: ["accounts"],
          summary: "The profile's newsletter switch, off: unsubscribes the account's email",
          description: "With a confirmed email, unsubscribes it. With an unconfirmed one, cancels the wish, so confirming the email later doesn't subscribe it (the address's own subscription, maybe someone else's, is left alone).",
          response: { 204: z.null(), 401: errorSchema },
        },
      },
      async (request, reply) => {
        const reader = requireReader(request);
        const [user] = await db.select({ email: users.email, emailConfirmedAt: users.emailConfirmedAt }).from(users).where(eq(users.id, reader.id));
        // The wish goes either way; only a confirmed address (proven the reader's) is unsubscribed.
        await db.update(users).set({ newsletterWanted: false }).where(eq(users.id, reader.id));
        if (user?.email && user.emailConfirmedAt) await db.delete(newsletterSubscribers).where(eq(newsletterSubscribers.email, user.email));
        return reply.status(204).send(null);
      },
    );

    app.patch(
      "/me/username",
      {
        config: { rateLimit: { max: loginLimitPerMinute, timeWindow: "1 minute", keyGenerator: limitKey } },
        schema: {
          tags: ["accounts"],
          summary: "Change the public username (accounts made with Google start with a random one)",
          description: "It changes on everything the reader has posted. 409 `username_taken` when another account has it (ignoring case) or it's reserved for the team.",
          body: z.strictObject({ username: usernameSchema }),
          response: { 200: userSchema, ...errors, 403: errorSchema, 409: errorSchema, 429: errorSchema },
        },
      },
      async (request) => {
        const reader = requireReader(request);
        if (reader.restriction) throw restrictedError(reader.restriction);
        const { username } = request.body;
        if (RESERVED.has(username.toLowerCase()) || looksLikeTeam(username)) throw new ApiError(409, "username_taken", "That username is taken");
        assertPublishable(username);
        try {
          const [user] = await db.update(users).set({ username }).where(eq(users.id, reader.id)).returning();
          return await publicUser(user!);
        } catch (error) {
          if (pgCode(error) === "23505") throw new ApiError(409, "username_taken", "That username is taken");
          throw error;
        }
      },
    );

    app.put(
      "/me/password",
      {
        config: { rateLimit: { max: loginLimitPerMinute, timeWindow: "1 minute", keyGenerator: limitKey } },
        schema: {
          tags: ["accounts"],
          summary: "Change the password (or set one, for an account made with Google); every other session is logged out",
          description: "`current` is required when the account has a password (`hasPassword`), and ignored when it has none.",
          body: z.strictObject({ current: z.string().max(200).optional(), new: passwordSchema }),
          response: { 204: z.null(), ...errors, 429: errorSchema },
        },
      },
      async (request, reply) => {
        const reader = requireReader(request);
        const [user] = await db.select().from(users).where(eq(users.id, reader.id));
        if (user!.passwordHash !== null && !(await verifyPassword(request.body.current ?? "", user!.passwordHash))) throw new ApiError(401, "invalid_credentials", "Wrong password");
        await db.update(users).set({ passwordHash: await hashPassword(request.body.new) }).where(eq(users.id, reader.id));
        await endReaderSessions(db, reader.id, request.cookies[READER_COOKIE]);
        return reply.status(204).send(null);
      },
    );

    app.get(
      "/me/state",
      { schema: { tags: ["accounts"], summary: "Everything to sync: saved, hidden, muted, read, and the reader's own votes", response: { 200: stateSchema, 401: errorSchema } } },
      async (request) => state(requireReader(request).id),
    );

    app.post(
      "/me/merge",
      {
        schema: {
          tags: ["accounts"],
          summary: "Add what this browser kept before logging in (saved, hidden, muted, read). Returns the merged state",
          description: "Votes aren't merged: an anonymous vote already counts, so adding it to the account would count it twice.",
          body: mergeSchema,
          response: { 200: stateSchema, ...errors },
        },
      },
      async (request) => {
        const { id: userId } = requireReader(request);
        const { saved, hidden, muted } = request.body;
        // Stories merged since the browser kept them live on under the story they went into.
        saved.stories = await resolveStoryIds(db, saved.stories);
        const read = await resolveStoryIds(db, request.body.read);
        // The browser's lists are newest first: keep that order in the stored dates.
        const at = (index: number) => new Date(Date.now() - index * 1000);
        const saves = SAVE_KINDS.flatMap((kind) => saved[SAVED_LISTS[kind]].map((targetId, i) => ({ userId, kind, targetId, createdAt: at(i) })));
        if (saves.length) await db.insert(userSaves).values(saves).onConflictDoNothing();
        if (hidden.length) await db.insert(userHidden).values(hidden.map((articleId, i) => ({ userId, articleId, createdAt: at(i) }))).onConflictDoNothing();
        const mutes = [
          ...muted.sources.map((value, i) => ({ userId, kind: "source" as const, value, createdAt: at(i) })),
          ...muted.parties.map((value, i) => ({ userId, kind: "party" as const, value, createdAt: at(i) })),
        ];
        if (mutes.length) await db.insert(userMutes).values(mutes).onConflictDoNothing();
        if (read.length) await db.insert(userReads).values(read.map((storyId, i) => ({ userId, storyId, createdAt: at(i) }))).onConflictDoNothing();
        for (const kind of SAVE_KINDS) await trim("user_saves", userId, CAPS.saved, kind);
        await trim("user_hidden", userId, CAPS.hidden);
        await trim("user_mutes", userId, CAPS.muted, "source");
        await trim("user_mutes", userId, CAPS.muted, "party");
        await trim("user_reads", userId, CAPS.read);
        return state(userId);
      },
    );

    // One endpoint per list; PUT adds (idempotent), DELETE removes.
    const savedParams = z.object({ kind: z.enum(SAVE_KINDS), id: idSchema });
    /** Only things readers can see can be saved. */
    const visible = (kind: SaveKind, id: number) =>
      ({
        article: sql`select 1 from articles where id = ${id} and hidden_at is null`,
        story: sql`select 1 from stories where id = ${id}`,
        editorial: sql`select 1 from editorial_posts where id = ${id} and status = 'published'`,
        comment: sql`select 1 from comments where id = ${id} and hidden_at is null`,
        thread: sql`select 1 from forum_threads where id = ${id} and hidden_at is null`,
        reply: sql`select 1 from forum_posts where id = ${id} and hidden_at is null`,
      })[kind];
    app.put(
      "/me/saved/:kind/:id",
      {
        schema: {
          tags: ["accounts"],
          summary: "Save a news article, a story, a blog post (by id), a comment, a forum thread or a forum reply",
          params: savedParams,
          response: { 204: z.null(), ...errors, 404: errorSchema },
        },
      },
      async (request, reply) => {
        const { id: userId } = requireReader(request);
        const { kind } = request.params;
        if (kind === "story") {
          // A merged story's old id stands for the story it went into; held so a merge can't
          // delete it between the check and the save.
          const done = await withStory(db, request.params.id, async (tx, id) => {
            await tx.insert(userSaves).values({ userId, kind, targetId: id }).onConflictDoNothing();
          });
          if (!done) throw new ApiError(404, "not_found", "Nothing to save there");
        } else {
          const id = request.params.id;
          if ((await db.execute(visible(kind, id))).rows.length === 0) throw new ApiError(404, "not_found", "Nothing to save there");
          await db.insert(userSaves).values({ userId, kind, targetId: id }).onConflictDoNothing();
        }
        await trim("user_saves", userId, CAPS.saved, kind);
        return reply.status(204).send(null);
      },
    );
    app.delete(
      "/me/saved/:kind/:id",
      { schema: { tags: ["accounts"], summary: "Unsave", params: savedParams, response: { 204: z.null(), ...errors } } },
      async (request, reply) => {
        const { id: userId } = requireReader(request);
        const { kind } = request.params;
        const id = kind === "story" ? await resolveStoryId(db, request.params.id) : request.params.id;
        await db.delete(userSaves).where(and(eq(userSaves.userId, userId), eq(userSaves.kind, kind), eq(userSaves.targetId, id)));
        return reply.status(204).send(null);
      },
    );

    const savedAt = z.string().describe("When the reader saved it");
    const savedSchema = z.object({
      editorial: z.array(z.object({ savedAt, id: z.number(), slug: z.string(), kind: z.string(), title: z.string(), subtitle: z.string().nullable(), coverImageUrl: z.string().nullable(), publishedAt: z.string().nullable() })),
      comments: z.array(
        z.object({
          savedAt,
          id: z.number(),
          body: z.string(),
          username: z.string().nullable(),
          likes: z.number(),
          createdAt: z.string(),
          articleId: z.number().nullable().describe("What it's on: one of articleId, storyId or postSlug"),
          storyId: z.number().nullable(),
          postSlug: z.string().nullable(),
        }),
      ),
      threads: z.array(z.object({ savedAt, id: z.number(), board: z.string(), title: z.string(), nickname: z.string().nullable(), score: z.number(), replyCount: z.number(), createdAt: z.string() })),
      replies: z.array(z.object({ savedAt, id: z.number(), threadId: z.number(), threadTitle: z.string(), board: z.string(), body: z.string(), nickname: z.string().nullable(), createdAt: z.string() })),
    });
    app.get(
      "/me/saved",
      {
        schema: {
          tags: ["accounts"],
          summary: "The saved blog posts, comments, forum threads and replies, with what's needed to show them, newest saved first",
          description: "News and stories are in /me/state as ids (the site already loads those). Things since hidden or deleted are left out.",
          response: { 200: savedSchema, 401: errorSchema },
        },
      },
      async (request) => {
        const { id: userId } = requireReader(request);
        const saved = (kind: SaveKind) => and(eq(userSaves.userId, userId), eq(userSaves.kind, kind));
        const [posts, ownComments, threads, replies] = await db.transaction(async (tx) =>
          // One connection, not four of the pool.
          inTurn(
            () => tx
              .select({ savedAt: userSaves.createdAt, id: editorialPosts.id, slug: editorialPosts.slug, kind: editorialPosts.kind, title: editorialPosts.title, subtitle: editorialPosts.subtitle, coverImageUrl: editorialPosts.coverImageUrl, publishedAt: editorialPosts.publishedAt })
              .from(userSaves)
              .innerJoin(editorialPosts, and(eq(editorialPosts.id, userSaves.targetId), eq(editorialPosts.status, "published")))
              .where(saved("editorial"))
              .orderBy(desc(userSaves.createdAt)),
            () => tx
              .select({ savedAt: userSaves.createdAt, id: comments.id, body: comments.body, username: comments.username, likes: comments.likes, createdAt: comments.createdAt, articleId: comments.articleId, storyId: comments.storyId, postSlug: editorialPosts.slug })
              .from(userSaves)
              .innerJoin(comments, and(eq(comments.id, userSaves.targetId), sql`${comments.hiddenAt} is null`))
              .leftJoin(editorialPosts, eq(editorialPosts.id, comments.editorialPostId))
              // Only while what it's on is still up: a hidden article, an empty story, an unpublished post.
              .where(and(saved("comment"), sql`(${comments.articleId} is null or exists (select 1 from articles a where a.id = ${comments.articleId} and a.hidden_at is null))
                and (${comments.storyId} is null or exists (select 1 from articles a where a.story_id = ${comments.storyId} and a.hidden_at is null))
                and (${comments.editorialPostId} is null or ${editorialPosts.status} = 'published')`))
              .orderBy(desc(userSaves.createdAt)),
            () => tx
              .select({ savedAt: userSaves.createdAt, id: forumThreads.id, board: forumThreads.board, title: forumThreads.title, nickname: forumThreads.nickname, score: forumThreads.score, replyCount: forumThreads.replyCount, createdAt: forumThreads.createdAt })
              .from(userSaves)
              .innerJoin(forumThreads, and(eq(forumThreads.id, userSaves.targetId), sql`${forumThreads.hiddenAt} is null`))
              .where(saved("thread"))
              .orderBy(desc(userSaves.createdAt)),
            () => tx
              .select({ savedAt: userSaves.createdAt, id: forumPosts.id, threadId: forumPosts.threadId, threadTitle: forumThreads.title, board: forumThreads.board, body: forumPosts.body, nickname: forumPosts.nickname, createdAt: forumPosts.createdAt })
              .from(userSaves)
              .innerJoin(forumPosts, and(eq(forumPosts.id, userSaves.targetId), sql`${forumPosts.hiddenAt} is null`))
              .innerJoin(forumThreads, and(eq(forumThreads.id, forumPosts.threadId), sql`${forumThreads.hiddenAt} is null`))
              .where(saved("reply"))
              .orderBy(desc(userSaves.createdAt)),
          ),
        );
        const iso = <T extends { savedAt: Date; createdAt?: Date; publishedAt?: Date | null }>(r: T) => ({
          ...r,
          savedAt: r.savedAt.toISOString(),
          ...(r.createdAt ? { createdAt: r.createdAt.toISOString() } : {}),
          ...("publishedAt" in r ? { publishedAt: r.publishedAt?.toISOString() ?? null } : {}),
        });
        return { editorial: posts.map(iso), comments: ownComments.map(iso), threads: threads.map(iso), replies: replies.map(iso) } as z.infer<typeof savedSchema>;
      },
    );

    const articleParams = z.object({ id: idSchema });
    app.put(
      "/me/hidden/:id",
      { schema: { tags: ["accounts"], summary: "Hide a news article from the reader's feed", params: articleParams, response: { 204: z.null(), ...errors } } },
      async (request, reply) => {
        const { id: userId } = requireReader(request);
        await db.insert(userHidden).values({ userId, articleId: request.params.id }).onConflictDoNothing();
        await trim("user_hidden", userId, CAPS.hidden);
        return reply.status(204).send(null);
      },
    );
    app.delete(
      "/me/hidden/:id",
      { schema: { tags: ["accounts"], summary: "Show it again", params: articleParams, response: { 204: z.null(), ...errors } } },
      async (request, reply) => {
        const { id: userId } = requireReader(request);
        await db.delete(userHidden).where(and(eq(userHidden.userId, userId), eq(userHidden.articleId, request.params.id)));
        return reply.status(204).send(null);
      },
    );

    const muteParams = z
      .object({ kind: z.enum(["source", "party"]), value: z.string().max(100) })
      .refine((p) => muteValue[p.kind].test(p.value), { message: "An outlet's domain or a party's slug", path: ["value"] });
    app.put(
      "/me/muted/:kind/:value",
      { schema: { tags: ["accounts"], summary: "Mute an outlet (by domain) or a party (by slug)", params: muteParams, response: { 204: z.null(), ...errors } } },
      async (request, reply) => {
        const { id: userId } = requireReader(request);
        const { kind, value } = request.params;
        await db.insert(userMutes).values({ userId, kind, value }).onConflictDoNothing();
        await trim("user_mutes", userId, CAPS.muted, kind);
        return reply.status(204).send(null);
      },
    );
    app.delete(
      "/me/muted/:kind/:value",
      { schema: { tags: ["accounts"], summary: "Unmute", params: muteParams, response: { 204: z.null(), ...errors } } },
      async (request, reply) => {
        const { id: userId } = requireReader(request);
        const { kind, value } = request.params;
        await db.delete(userMutes).where(and(eq(userMutes.userId, userId), eq(userMutes.kind, kind), eq(userMutes.value, value)));
        return reply.status(204).send(null);
      },
    );

    app.put(
      "/me/read/:id",
      { schema: { tags: ["accounts"], summary: "Mark a story read", params: articleParams, response: { 204: z.null(), ...errors } } },
      async (request, reply) => {
        const { id: userId } = requireReader(request);
        // A merged story's old id stands for the story it went into. Unknown ids are kept as
        // before (a story may be grouped after the reader saw it): only a story being merged is held.
        const write = (runner: Pick<Db, "insert">, storyId: number) =>
          runner
            .insert(userReads)
            .values({ userId, storyId })
            .onConflictDoUpdate({ target: [userReads.userId, userReads.storyId], set: { createdAt: sql`now()` } });
        const done = await withStory(db, request.params.id, (tx, id) => write(tx, id));
        if (!done) await write(db, request.params.id);
        await trim("user_reads", userId, CAPS.read);
        return reply.status(204).send(null);
      },
    );

    // --- What they wrote ------------------------------------------------------------------

    const activity = async (userId: number, includeHidden: boolean) => {
      const visible = (hiddenAt: AnyPgColumn) => (includeHidden ? undefined : sql`${hiddenAt} is null`);
      const [ownComments, threads, posts] = await Promise.all([
        db
          .select({ id: comments.id, body: comments.body, articleId: comments.articleId, storyId: comments.storyId, postId: comments.editorialPostId, likes: comments.likes, createdAt: comments.createdAt, hiddenAt: comments.hiddenAt })
          .from(comments)
          .where(and(eq(comments.userId, userId), visible(comments.hiddenAt)))
          .orderBy(desc(comments.createdAt))
          .limit(includeHidden ? 10_000 : 100),
        db
          .select({ id: forumThreads.id, board: forumThreads.board, title: forumThreads.title, body: forumThreads.body, createdAt: forumThreads.createdAt, hiddenAt: forumThreads.hiddenAt })
          .from(forumThreads)
          .where(and(eq(forumThreads.userId, userId), visible(forumThreads.hiddenAt)))
          .orderBy(desc(forumThreads.createdAt))
          .limit(includeHidden ? 10_000 : 100),
        db
          .select({ id: forumPosts.id, threadId: forumPosts.threadId, body: forumPosts.body, createdAt: forumPosts.createdAt, hiddenAt: forumPosts.hiddenAt })
          .from(forumPosts)
          .where(and(eq(forumPosts.userId, userId), visible(forumPosts.hiddenAt)))
          .orderBy(desc(forumPosts.createdAt))
          .limit(includeHidden ? 10_000 : 100),
      ]);
      const iso = (d: Date | null) => d?.toISOString() ?? null;
      return {
        comments: ownComments.map((c) => ({ ...c, createdAt: c.createdAt.toISOString(), hiddenAt: iso(c.hiddenAt) })),
        threads: threads.map((t) => ({ ...t, createdAt: t.createdAt.toISOString(), hiddenAt: iso(t.hiddenAt) })),
        posts: posts.map((p) => ({ ...p, createdAt: p.createdAt.toISOString(), hiddenAt: iso(p.hiddenAt) })),
      };
    };
    const when = z.string();
    const activitySchema = z.object({
      comments: z.array(z.object({ id: z.number(), body: z.string(), articleId: z.number().nullable(), storyId: z.number().nullable(), postId: z.number().nullable(), likes: z.number(), createdAt: when, hiddenAt: when.nullable() })),
      threads: z.array(z.object({ id: z.number(), board: z.string(), title: z.string(), body: z.string(), createdAt: when, hiddenAt: when.nullable() })),
      posts: z.array(z.object({ id: z.number(), threadId: z.number(), body: z.string(), createdAt: when, hiddenAt: when.nullable() })),
    });

    app.get(
      "/me/activity",
      { schema: { tags: ["accounts"], summary: "The reader's own comments and forum posts, newest first (100 of each, visible ones)", response: { 200: activitySchema, 401: errorSchema } } },
      async (request) => activity(requireReader(request).id, false),
    );

    app.get(
      "/me/export",
      {
        schema: {
          tags: ["accounts"],
          summary: "Everything stored about the account, as JSON (GDPR access)",
          response: {
            200: z.object({
              user: userSchema.extend({ lastLoginAt: when.nullable() }),
              state: stateSchema,
              activity: activitySchema,
              reports: z.array(z.object({ kind: z.string(), targetId: z.number(), reason: z.string(), details: z.string().nullable(), createdAt: when })),
              signIns: z
                .array(z.object({ provider: z.literal("google"), email: z.string().nullable(), linkedAt: when, lastUsedAt: when }))
                .describe("Google accounts linked to this one (we keep Google's id for the person and the email it gave, nothing else)"),
            }),
            401: errorSchema,
          },
        },
      },
      async (request, reply) => {
        const { id: userId } = requireReader(request);
        const [user] = await db.select().from(users).where(eq(users.id, userId));
        const own = await db
          .select({ kind: reports.kind, targetId: reports.targetId, reason: reports.reason, details: reports.details, createdAt: reports.createdAt })
          .from(reports)
          .where(eq(reports.userId, userId));
        reply.header("Content-Disposition", 'attachment; filename="politicando-conta.json"').header("Cache-Control", "private, no-store");
        return {
          user: { ...(await publicUser(user!)), lastLoginAt: user!.lastLoginAt?.toISOString() ?? null },
          state: await state(userId),
          activity: await activity(userId, true),
          reports: own.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
          signIns: (await db.select().from(userIdentities).where(eq(userIdentities.userId, userId))).map((i) => ({
            provider: i.provider, email: i.email, linkedAt: i.createdAt.toISOString(), lastUsedAt: i.lastUsedAt.toISOString(),
          })),
        };
      },
    );

    app.delete(
      "/me",
      {
        config: { rateLimit: { max: loginLimitPerMinute, timeWindow: "1 minute" } },
        schema: {
          tags: ["accounts"],
          summary: "Delete the account and its data (GDPR)",
          description:
            "Votes, likes and marks are taken off the counts; comments and forum replies are removed; threads they opened stay, blanked, so other people's replies keep their place.",
          body: z.strictObject({
            password: z.string().max(200).optional().describe("Required when the account has a password"),
            username: z.string().max(40).optional().describe("For an account with no password (made with Google): the reader types their username to confirm"),
          }),
          response: { 204: z.null(), ...errors, 429: errorSchema },
        },
      },
      async (request, reply) => {
        const { id: userId } = requireReader(request);
        const [user] = await db.select().from(users).where(eq(users.id, userId));
        if (user!.passwordHash !== null) {
          if (!(await verifyPassword(request.body.password ?? "", user!.passwordHash))) throw new ApiError(401, "invalid_credentials", "Wrong password");
        } else if (request.body.username?.trim().toLowerCase() !== user!.username.toLowerCase()) {
          throw new ApiError(400, "confirmation_mismatch", "Type your username to confirm");
        }
        await deleteAccount(db, userId);
        reply.clearCookie(READER_COOKIE, cookie);
        return reply.status(204).send(null);
      },
    );
  };

/** Removes an account: its votes come off the totals, its comments and replies go, its threads are blanked. */
/** A path on the site ("/orcamento/2027"), or null: never a full URL, another host ("//x") or control characters. */
export const sitePath = (value: unknown) =>
  typeof value === "string" && value.length <= 300 && /^\/(?!\/)[^\s\\\u0000-\u001f\u007f]*$/.test(value) ? value : null;

export const deleteAccount = (db: Db, userId: number) =>
  db.transaction(async (tx) => {
    // After the hourly story jobs (they hold story rows while locking articles): its recounts lock
    // articles then stories, and could otherwise deadlock with them.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('assign_stories'))`);
    const ids = async <T extends { id: number }>(rows: Promise<T[]>) => [...new Set((await rows).map((r) => r.id))];
    const votedArticles = await ids(tx.delete(articleVotes).where(eq(articleVotes.userId, userId)).returning({ id: articleVotes.articleId }));
    const votedPosts = await ids(tx.delete(editorialVotes).where(eq(editorialVotes.userId, userId)).returning({ id: editorialVotes.postId }));
    const markedStories = await ids(tx.delete(storyVotes).where(eq(storyVotes.userId, userId)).returning({ id: storyVotes.storyId }));
    const likedComments = await ids(tx.delete(commentLikes).where(eq(commentLikes.userId, userId)).returning({ id: commentLikes.commentId }));
    const votedThreads = await ids(tx.delete(forumVotes).where(eq(forumVotes.userId, userId)).returning({ id: forumVotes.threadId }));
    const votedReplies = await ids(tx.delete(forumPostVotes).where(eq(forumPostVotes.userId, userId)).returning({ id: forumPostVotes.postId }));
    if (votedArticles.length) {
      await tx.execute(sql`update articles a set
        upvotes = (select count(*)::int from article_votes v where v.article_id = a.id and v.value = 1),
        downvotes = (select count(*)::int from article_votes v where v.article_id = a.id and v.value = -1)
        where a.id in (${sql.join(votedArticles.map((id) => sql`${id}`), sql`, `)})`);
    }
    if (votedPosts.length) {
      await tx.execute(sql`update editorial_posts p set importa = (select count(*)::int from editorial_votes v where v.post_id = p.id)
        where p.id in (${sql.join(votedPosts.map((id) => sql`${id}`), sql`, `)})`);
    }
    if (markedStories.length) {
      await tx.execute(sql`update stories s set importa = (select count(*)::int from story_votes v where v.story_id = s.id)
        where s.id in (${sql.join(markedStories.map((id) => sql`${id}`), sql`, `)})`);
    }
    if (likedComments.length) {
      await tx.execute(sql`update comments c set likes = (select count(*)::int from comment_likes l where l.comment_id = c.id)
        where c.id in (${sql.join(likedComments.map((id) => sql`${id}`), sql`, `)})`);
    }
    if (votedThreads.length) {
      await tx.update(forumThreads).set({ score: sql`greatest(${forumThreads.score} - 1, 0)` }).where(inArray(forumThreads.id, votedThreads));
    }
    if (votedReplies.length) {
      await tx.update(forumPosts).set({ score: sql`greatest(${forumPosts.score} - 1, 0)` }).where(inArray(forumPosts.id, votedReplies));
    }
    const now = new Date();
    await tx.update(comments).set({ body: "[apagado]", username: null, hiddenAt: now }).where(eq(comments.userId, userId));
    await tx.update(forumPosts).set({ body: "[apagado]", nickname: null, hiddenAt: now }).where(eq(forumPosts.userId, userId));
    await tx.update(forumThreads).set({ title: "[apagado]", body: "[apagado]", nickname: null }).where(eq(forumThreads.userId, userId));
    await tx.delete(users).where(eq(users.id, userId));
  });
