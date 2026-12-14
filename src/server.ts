import { buildApp } from "./app.js";
import { loadApiConfig } from "./config.js";
import { storeFromEnv } from "./storage/objectStore.js";
import { createDb } from "./db/client.js";
import { createRecaptchaVerifier } from "./modules/comments/recaptcha.js";
import { createRevalidator } from "./revalidate.js";
import { createMailer } from "./newsletter/mailer.js";

const config = loadApiConfig();
// 15 connections (the jobs take 3 each). A slow query is cancelled after 15 s, and a request waits at most 10 s for a free connection:
// under a crawl, requests fail fast instead of piling up until the whole API stops answering.
const { db, pool } = createDb(config.DATABASE_URL, { statementTimeoutMs: 15_000, connectionTimeoutMs: 10_000, max: 15 });

const mailer = createMailer(config.SMTP_URL, config.MAIL_FROM);
const newsletter =
  mailer && config.NEWSLETTER_SECRET
    ? { mailer, secret: config.NEWSLETTER_SECRET, siteUrl: config.SITE_URL, apiUrl: config.PUBLIC_API_URL }
    : null;
if (!newsletter) console.warn("Newsletter off: set SMTP_URL and NEWSLETTER_SECRET to turn it on");

const app = await buildApp({
  db,
  corsOrigins: config.CORS_ORIGINS,
  trustProxy: config.TRUST_PROXY,
  clientIpHeader: config.CLIENT_IP_HEADER,
  frontendKey: config.FRONTEND_API_KEY,
  verifyRecaptcha: createRecaptchaVerifier(config.RECAPTCHA_SECRET, fetch, config.RECAPTCHA_HOSTNAMES, (message) => console.warn(message)),
  secureCookies: config.COOKIE_SECURE,
  loginRequired: config.LOGIN_REQUIRED,
  predictionSplitMin: config.PREDICTION_SPLIT_MIN,
  google:
    config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET
      ? { clientId: config.GOOGLE_CLIENT_ID, clientSecret: config.GOOGLE_CLIENT_SECRET, redirectUrl: `${config.SITE_URL.replace(/\/$/, "")}/conta/google` }
      : null,
  publishKeys: config.PUBLISH_API_KEYS,
  publicApiUrl: config.PUBLIC_API_URL,
  store: storeFromEnv(),
  revalidate: createRevalidator(),
  forumSecret: config.FORUM_SECRET,
  newsletter,
  logger: true,
  warmCaches: true,
  mailer,
});

const shutdown = async () => {
  await app.close();
  await pool.end();
};
process.once("SIGTERM", () => void shutdown());
process.once("SIGINT", () => void shutdown());

await app.listen({ port: config.PORT, host: "0.0.0.0" });
