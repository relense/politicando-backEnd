import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { and, asc, desc, eq, isNull, lte } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { podcastFeedEpisodes } from "../db/schema.js";
import type { ObjectStore } from "../storage/objectStore.js";

/*
 * Our own podcast feed: https://api.politicando.pt/podcast.xml, RSS 2.0 with Apple's (itunes:)
 * and Podcasting 2.0's (podcast:) tags, for every podcast app. Its address must never change:
 * subscribers follow it. The show's details are the same as on the anchor.fm feed it replaces.
 * Episodes come from Studio through POST /publish/podcast (docs/publish-api.md).
 */

export const FEED_URL = "https://api.politicando.pt/podcast.xml";
/** The site's podcast page, and each episode's page under it (built by the frontend). */
export const PODCAST_PAGE = "https://www.politicando.pt/podcast";
export const episodePageUrl = (slug: string) => `${PODCAST_PAGE}/${slug}`;

export const SHOW = {
  title: "Politicando · A política portuguesa, em dados",
  description:
    "De segunda a sexta, o Politicando resume em cinco a dez minutos o que aconteceu na véspera: o Parlamento, o Governo, Belém e os partidos. Cada notícia tem fonte e cada votação é contada partido a partido. Sem opinião, só factos. Para quem quer estar a par da política sem perder tempo. Mais em politicando.pt",
  link: PODCAST_PAGE,
  author: "Politicando",
  email: "info@politicando.pt",
  language: "pt-PT",
  /** Apple's categories: News › Daily News and News › Politics. */
  categories: [["News", "Daily News"], ["News", "Politics"]] as const,
  /** 3000×3000 JPG, uploaded to the CDN on deploy (src/db/seed.ts). */
  coverFile: "data/podcast/cover-3000.jpg",
  /**
   * The show's permanent id in Podcasting 2.0: UUIDv5 of "api.politicando.pt/podcast.xml" in the
   * podcast namespace (ead4c236-bf58-58c6-a2c6-a6b28d128cb6). Fixed forever, even if the feed moves.
   */
  guid: "79342f0f-c701-5369-bcd0-4773e620dfca",
};

const keys = new Map<string, Promise<string>>();
/** The cover's key on the CDN, named by its content: a new cover gets a new address. */
export const coverKey = (file = SHOW.coverFile) => {
  let key = keys.get(file);
  if (!key) {
    key = readFile(file).then((bytes) => `podcast/cover-${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.jpg`);
    keys.set(file, key);
  }
  return key;
};

/** Puts the cover on the CDN unless it's there already. Returns its address. */
export const uploadCover = async (store: ObjectStore, file = SHOW.coverFile) => {
  const key = await coverKey(file);
  if (!(await store.head(key))) await store.put(key, await readFile(file), "image/jpeg");
  return store.publicUrl(key);
};

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
/** Text as CDATA, which can't contain its own end marker. */
const cdata = (text: string) => `<![CDATA[${text.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
/** HTML without tags, for itunes:summary. */
const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

type Episode = typeof podcastFeedEpisodes.$inferSelect;

const lisbonDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" });
const MAX_SLUG_WORDS = 60;

/**
 * "2026-12-14-bruno-nunes-sai-do-chega": the day it came out (Lisbon) and the title's words,
 * without the title's own date prefix ("14 dez. · ").
 */
export const episodeSlug = (title: string, publishedAt: Date) => {
  let words = title
    .replace(/^\s*\d{1,2}\s+[a-zç]+\.?\s*[·|:–-]\s*/i, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (words.length > MAX_SLUG_WORDS) words = words.slice(0, MAX_SLUG_WORDS).replace(/-[^-]*$/, "");
  const day = lisbonDay.format(publishedAt);
  return words ? `${day}-${words}` : day;
};

/** Gives an episode its page address, once: an episode that has one keeps it. */
export const assignSlug = async (db: Db, guid: string) => {
  const [episode] = await db.select().from(podcastFeedEpisodes).where(eq(podcastFeedEpisodes.guid, guid));
  if (!episode) return null;
  if (episode.slug) return episode.slug;
  const base = episodeSlug(episode.title, episode.publishedAt);
  for (let n = 1; ; n += 1) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const [taken] = await db.select({ guid: podcastFeedEpisodes.guid }).from(podcastFeedEpisodes).where(eq(podcastFeedEpisodes.slug, slug));
    if (taken) continue;
    const [saved] = await db
      .update(podcastFeedEpisodes)
      .set({ slug })
      .where(and(eq(podcastFeedEpisodes.guid, guid), isNull(podcastFeedEpisodes.slug)))
      .returning({ slug: podcastFeedEpisodes.slug });
    return saved?.slug ?? (await db.select({ slug: podcastFeedEpisodes.slug }).from(podcastFeedEpisodes).where(eq(podcastFeedEpisodes.guid, guid)))[0]?.slug ?? null;
  }
};

/** Gives every episode without one its page address, oldest first. Safe to run twice. */
export const fillEpisodeSlugs = async (db: Db) => {
  const missing = await db.select({ guid: podcastFeedEpisodes.guid }).from(podcastFeedEpisodes).where(isNull(podcastFeedEpisodes.slug)).orderBy(asc(podcastFeedEpisodes.publishedAt));
  for (const { guid } of missing) await assignSlug(db, guid);
  return missing.length;
};

export const renderFeed = (episodes: Episode[], { coverUrl, now }: { coverUrl: string; now: Date }) => {
  const latest = episodes[0]?.publishedAt ?? now;
  const items = episodes.map((e) =>
    [
      "    <item>",
      `      <title>${cdata(e.title)}</title>`,
      `      <link>${escape(e.slug ? episodePageUrl(e.slug) : PODCAST_PAGE)}</link>`,
      `      <description>${cdata(e.description)}</description>`,
      `      <itunes:summary>${cdata(plain(e.description))}</itunes:summary>`,
      `      <guid isPermaLink="false">${escape(e.guid)}</guid>`,
      `      <pubDate>${e.publishedAt.toUTCString()}</pubDate>`,
      `      <enclosure url="${escape(e.audioUrl)}" length="${e.audioBytes}" type="audio/mpeg"/>`,
      `      <itunes:duration>${e.durationSeconds}</itunes:duration>`,
      e.episodeNumber !== null ? `      <itunes:episode>${e.episodeNumber}</itunes:episode>` : null,
      "      <itunes:episodeType>full</itunes:episodeType>",
      "      <itunes:explicit>false</itunes:explicit>",
      e.imageUrl ? `      <itunes:image href="${escape(e.imageUrl)}"/>` : null,
      "    </item>",
    ]
      .filter((line) => line !== null)
      .join("\n"),
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:podcast="https://podcastindex.org/namespace/1.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">',
    "  <channel>",
    `    <title>${cdata(SHOW.title)}</title>`,
    `    <description>${cdata(SHOW.description)}</description>`,
    `    <link>${SHOW.link}</link>`,
    `    <atom:link href="${FEED_URL}" rel="self" type="application/rss+xml"/>`,
    `    <language>${SHOW.language}</language>`,
    `    <copyright>${cdata(SHOW.author)}</copyright>`,
    `    <lastBuildDate>${latest.toUTCString()}</lastBuildDate>`,
    `    <image><url>${escape(coverUrl)}</url><title>${cdata(SHOW.title)}</title><link>${SHOW.link}</link></image>`,
    `    <itunes:author>${SHOW.author}</itunes:author>`,
    `    <itunes:summary>${cdata(SHOW.description)}</itunes:summary>`,
    "    <itunes:type>episodic</itunes:type>",
    `    <itunes:owner><itunes:name>${SHOW.author}</itunes:name><itunes:email>${SHOW.email}</itunes:email></itunes:owner>`,
    "    <itunes:explicit>false</itunes:explicit>",
    ...SHOW.categories.map(([top, sub]) => `    <itunes:category text="${escape(top)}"><itunes:category text="${escape(sub)}"/></itunes:category>`),
    `    <itunes:image href="${escape(coverUrl)}"/>`,
    // Only we can move this feed to another host (podcast apps honour it).
    `    <podcast:locked owner="${SHOW.email}">yes</podcast:locked>`,
    `    <podcast:guid>${SHOW.guid}</podcast:guid>`,
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
};

/** The feed as served: every episode already out, newest first. */
export const buildFeed = async (db: Db, store: ObjectStore, now = new Date()) => {
  const episodes = await db
    .select()
    .from(podcastFeedEpisodes)
    .where(lte(podcastFeedEpisodes.publishedAt, now))
    .orderBy(desc(podcastFeedEpisodes.publishedAt));
  return renderFeed(episodes, { coverUrl: store.publicUrl(await coverKey()), now });
};

/** An episode as the site's pages show it (GET /podcast/episodes). */
export const plainSummary = (html: string, max = 300) => {
  const text = plain(html)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+([.,;:!?)])/g, "$1");
  return text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
};
