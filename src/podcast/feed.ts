import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { desc, lte } from "drizzle-orm";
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

export const SHOW = {
  title: "Politicando · A política portuguesa, em dados",
  description:
    "De segunda a sexta, o Politicando resume em cinco a dez minutos o que aconteceu na véspera: o Parlamento, o Governo, Belém e os partidos. Cada notícia tem fonte e cada votação é contada partido a partido. Sem opinião, só factos. Para quem quer estar a par da política sem perder tempo. Mais em politicando.pt",
  link: "https://www.politicando.pt",
  author: "Politicando",
  email: "info@politicando.pt",
  language: "pt-PT",
  /** Apple's categories: News › Daily News and News › Politics. */
  categories: [["News", "Daily News"], ["News", "Politics"]] as const,
  /** 3000×3000 JPG, uploaded to the CDN on deploy (src/db/seed.ts). */
  coverFile: "data/podcast/cover-3000.jpg",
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

export const renderFeed = (episodes: Episode[], { coverUrl, now }: { coverUrl: string; now: Date }) => {
  const latest = episodes[0]?.publishedAt ?? now;
  const items = episodes.map((e) =>
    [
      "    <item>",
      `      <title>${cdata(e.title)}</title>`,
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
