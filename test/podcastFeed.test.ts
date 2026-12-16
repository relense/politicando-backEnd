import { XMLParser } from "fast-xml-parser";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { eq } from "drizzle-orm";
import { editorialPosts, podcastEpisodes, podcastFeedEpisodes } from "../src/db/schema.js";
import { coverKey, episodeSlug, fillEpisodeSlugs, uploadCover } from "../src/podcast/feed.js";
import { createMemoryStore } from "../src/storage/objectStore.js";
import { createTestDb, resetDb } from "./helpers.js";

const { db, pool } = createTestDb();
const KEY = "k".repeat(40);
const store = createMemoryStore();
const revalidated: string[][] = [];
const app = await buildApp({
  db, corsOrigins: [], verifyRecaptcha: async () => true, forumSecret: "test-secret", publishKeys: [KEY], store,
  revalidate: async (tags) => void revalidated.push([...tags]),
});
const withoutStore = await buildApp({ db, corsOrigins: [], verifyRecaptcha: async () => true, forumSecret: "test-secret", publishKeys: [KEY] });

beforeEach(async () => {
  await resetDb(db);
  store.files.clear();
  revalidated.length = 0;
});
afterAll(async () => {
  await app.close();
  await withoutStore.close();
  await pool.end();
});

const auth = { authorization: `Bearer ${KEY}` };
const post = (url: string, payload: object, target = app) => target.inject({ method: "POST", url: `/api/v2${url}`, payload, headers: auth });
const feed = async () => {
  const response = await app.inject({ method: "GET", url: "/podcast.xml" });
  return { response, rss: new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@" }).parse(response.body).rss };
};

/** Asks for an upload address and "uploads" an mp3 of `bytes` bytes to it. */
const uploadMp3 = async (bytes: number) => {
  const { url } = (await post("/publish/podcast/upload", { contentType: "audio/mpeg" })).json();
  await store.put(store.keyOf(url)!, new Uint8Array(bytes), "audio/mpeg");
  return url as string;
};

describe("podcast feed", () => {
  it("publishes episodes, imports old ones with their guid and date, and serves them as RSS", async () => {
    const asked = await post("/publish/podcast/upload", { contentType: "audio/mpeg" });
    expect(asked.statusCode).toBe(200);
    expect(asked.json().url).toMatch(/^https:\/\/cdn\.test\/podcast\/episodes\/[0-9a-f-]{36}\.mp3$/);

    // An episode imported from the old feed, then today's.
    const old = await post("/publish/podcast", {
      audioUrl: await uploadMp3(4_000_000), title: "Bruno Nunes sai do Chega", description: "<p>O fim de semana político & mais.</p>",
      durationSeconds: 312, episodeNumber: 19, guid: "7b08ddad-a5c9-4331-8414-5654a207a9a4", publishedAt: "2026-12-14T07:30:01Z",
    });
    expect(old.statusCode).toBe(200);
    expect(old.json()).toMatchObject({ created: true, feedUrl: "https://api.politicando.pt/podcast.xml", episode: { audioBytes: 4_000_000 } });
    const today = (await post("/publish/podcast", { audioUrl: await uploadMp3(5_000_000), title: "Hoje", description: "Resumo.", durationSeconds: 400, publishedAt: "2026-12-14T08:00:00Z" })).json();
    expect(today.episode.guid).toMatch(/^[0-9a-f-]{36}$/);
    // Scheduled for later: not in the feed yet.
    await post("/publish/podcast", { audioUrl: await uploadMp3(10), title: "Amanhã", description: "x", durationSeconds: 10, publishedAt: "2999-01-01T00:00:00Z" });
    expect(revalidated).toContainEqual(["podcast"]);

    const { response, rss } = await feed();
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toBe("application/rss+xml; charset=utf-8");
    const channel = rss.channel;
    expect(channel.title).toBe("Politicando · A política portuguesa, em dados");
    expect(channel.language).toBe("pt-PT");
    expect(channel["itunes:explicit"]).toBe(false);
    expect(channel["itunes:owner"]["itunes:email"]).toBe("info@politicando.pt");
    expect(channel["itunes:category"].map((c: { "@text": string; "itunes:category": { "@text": string } }) => `${c["@text"]} › ${c["itunes:category"]["@text"]}`)).toEqual([
      "News › Daily News", "News › Politics",
    ]);
    expect(channel["itunes:image"]["@href"]).toBe(`https://cdn.test/${await coverKey()}`);
    expect(channel["atom:link"]["@href"]).toBe("https://api.politicando.pt/podcast.xml");
    expect(channel["podcast:guid"]).toBe("79342f0f-c701-5369-bcd0-4773e620dfca");

    const items = channel.item;
    expect(items.map((i: { title: string }) => i.title)).toEqual(["Hoje", "Bruno Nunes sai do Chega"]);
    const imported = items[1];
    expect(imported.guid["#text"]).toBe("7b08ddad-a5c9-4331-8414-5654a207a9a4");
    expect(imported.guid["@isPermaLink"]).toBe("false");
    expect(imported.pubDate).toBe("Mon, 14 Dec 2026 07:30:01 GMT");
    expect(imported.enclosure).toMatchObject({ "@length": "4000000", "@type": "audio/mpeg" });
    expect(imported["itunes:duration"]).toBe(312);
    expect(imported["itunes:episode"]).toBe(19);
    expect(imported.description).toBe("<p>O fim de semana político & mais.</p>");
    expect(imported["itunes:summary"]).toBe("O fim de semana político & mais.");
  });

  it("updates an episode by its guid, lists and removes it", async () => {
    const audioUrl = await uploadMp3(100);
    const first = (await post("/publish/podcast", { audioUrl, title: "Primeiro", description: "x", durationSeconds: 60, guid: "g1" })).json();
    expect(first.created).toBe(true);
    const again = (await post("/publish/podcast", { audioUrl, title: "Título corrigido", description: "x", durationSeconds: 60, guid: "g1" })).json();
    expect(again).toMatchObject({ created: false, episode: { title: "Título corrigido" } });
    const list = (await app.inject({ method: "GET", url: "/api/v2/publish/podcast", headers: auth })).json();
    expect(list.items.map((i: { guid: string }) => i.guid)).toEqual(["g1"]);

    expect((await app.inject({ method: "DELETE", url: "/api/v2/publish/podcast/g1", headers: auth })).statusCode).toBe(200);
    expect((await app.inject({ method: "DELETE", url: "/api/v2/publish/podcast/g1", headers: auth })).statusCode).toBe(404);
    expect((await feed()).rss.channel.item).toBeUndefined();
  });

  it("refuses audio that isn't ours or isn't uploaded, other types, a wrong key, and needs the CDN", async () => {
    const episode = { title: "x", description: "x", durationSeconds: 60 };
    const foreign = await post("/publish/podcast", { ...episode, audioUrl: "https://example.com/podcast/a.mp3" });
    expect(foreign.json().error.code).toBe("invalid_audio");
    const elsewhere = await post("/publish/podcast", { ...episode, audioUrl: "https://cdn.test/tmp/videos/a.mp3" });
    expect(elsewhere.json().error.code).toBe("invalid_audio");
    const { url } = (await post("/publish/podcast/upload", { contentType: "audio/mpeg" })).json();
    const missing = await post("/publish/podcast", { ...episode, audioUrl: url });
    expect(missing.json().error.code).toBe("audio_missing");
    expect((await post("/publish/podcast/upload", { contentType: "video/mp4" })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/v2/publish/podcast/upload", payload: { contentType: "audio/mpeg" } })).statusCode).toBe(401);
    expect((await post("/publish/podcast/upload", { contentType: "audio/mpeg" }, withoutStore)).statusCode).toBe(503);
    expect((await withoutStore.inject({ method: "GET", url: "/podcast.xml" })).statusCode).toBe(503);
  });

  it("uploads the show's cover once", async () => {
    const url = await uploadCover(store);
    expect(url).toMatch(/^https:\/\/cdn\.test\/podcast\/cover-[0-9a-f]{16}\.jpg$/);
    const [file] = [...store.files.values()];
    expect(file!.contentType).toBe("image/jpeg");
    const put = store.put;
    let puts = 0;
    store.put = async (...args) => (puts++, put(...args));
    await uploadCover(store);
    store.put = put;
    expect(puts).toBe(0);
  });

  it("makes each episode's page address from its day and title, once", () => {
    expect(episodeSlug("14 dez. · Bruno Nunes sai do Chega, Educação em debate", new Date("2026-12-14T07:30:01Z"))).toBe(
      "2026-12-14-bruno-nunes-sai-do-chega-educacao-em-debate",
    );
    // Lisbon's day, not UTC's.
    expect(episodeSlug("Fim do ano", new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01-fim-do-ano");
    expect(episodeSlug("Um título muito comprido que continua e continua por muitas palavras sem acabar nunca mais", new Date("2026-12-14T08:00:00Z"))).toBe(
      "2026-12-14-um-titulo-muito-comprido-que-continua-e-continua-por-muitas",
    );
    expect(episodeSlug("···", new Date("2026-12-14T08:00:00Z"))).toBe("2026-12-14");
  });

  it("serves the episodes' pages, links them from the feed, and keeps each address", async () => {
    const audioUrl = await uploadMp3(1000);
    const published = (await post("/publish/podcast", { audioUrl, title: "14 dez. · Bruno Nunes sai do Chega", description: "<p>Resumo &amp; <a href=\"https://x.pt\">fonte</a>.</p>", durationSeconds: 300, guid: "a", publishedAt: "2026-12-14T07:30:00Z" })).json();
    expect(published.pageUrl).toBe("https://www.politicando.pt/podcast/2026-12-14-bruno-nunes-sai-do-chega");
    // Same title, same day: a different address.
    await post("/publish/podcast", { audioUrl, title: "Bruno Nunes sai do Chega", description: "x", durationSeconds: 60, guid: "b", publishedAt: "2026-12-14T09:00:00Z" });
    // A new title keeps the address.
    const edited = (await post("/publish/podcast", { audioUrl, title: "Título novo", description: "<p>Resumo &amp; <a href=\"https://x.pt\">fonte</a>.</p>", durationSeconds: 300, guid: "a", publishedAt: "2026-12-14T07:30:00Z" })).json();
    expect(edited.pageUrl).toBe(published.pageUrl);
    // Scheduled: no page yet.
    await post("/publish/podcast", { audioUrl, title: "Amanhã", description: "x", durationSeconds: 60, guid: "c", publishedAt: "2999-01-01T00:00:00Z" });

    const list = await app.inject({ method: "GET", url: "/api/v2/podcast/episodes?limit=1" });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({ total: 2, page: 1, limit: 1, feedUrl: "https://api.politicando.pt/podcast.xml" });
    expect(list.json().items[0]).toMatchObject({ slug: "2026-12-14-bruno-nunes-sai-do-chega-2", title: "Bruno Nunes sai do Chega", aiGenerated: true });
    expect(list.json().items[0].imageUrl).toBe(`https://cdn.test/${await coverKey()}`);

    const page = (await app.inject({ method: "GET", url: "/api/v2/podcast/episodes/2026-12-14-bruno-nunes-sai-do-chega" })).json();
    expect(page).toMatchObject({
      title: "Título novo",
      summary: "Resumo & fonte.",
      descriptionHtml: '<p>Resumo &amp; <a href="https://x.pt">fonte</a>.</p>',
      audioUrl,
      audioBytes: 1000,
      previous: null,
      next: { slug: "2026-12-14-bruno-nunes-sai-do-chega-2", title: "Bruno Nunes sai do Chega" },
    });
    const scheduledSlug = (await db.select().from(podcastFeedEpisodes).where(eq(podcastFeedEpisodes.guid, "c")))[0]!.slug;
    expect((await app.inject({ method: "GET", url: `/api/v2/podcast/episodes/${scheduledSlug}` })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/api/v2/podcast/episodes/nada" })).statusCode).toBe(404);

    const { rss } = await feed();
    expect(rss.channel.link).toBe("https://www.politicando.pt/podcast");
    expect(rss.channel.item.map((i: { link: string }) => i.link)).toEqual([
      "https://www.politicando.pt/podcast/2026-12-14-bruno-nunes-sai-do-chega-2",
      "https://www.politicando.pt/podcast/2026-12-14-bruno-nunes-sai-do-chega",
    ]);
  });

  it("gives episodes published before page addresses existed one on deploy", async () => {
    await db.insert(podcastFeedEpisodes).values([
      { guid: "old", title: "18 nov. · Primeiro", description: "x", publishedAt: new Date("2026-11-18T11:00:00Z"), durationSeconds: 60, audioUrl: "https://cdn.test/podcast/episodes/a.mp3", audioBytes: 1 },
      { guid: "new", title: "19 nov. · Segundo", description: "x", publishedAt: new Date("2026-11-19T11:00:00Z"), durationSeconds: 60, audioUrl: "https://cdn.test/podcast/episodes/b.mp3", audioBytes: 1 },
    ]);
    expect(await fillEpisodeSlugs(db)).toBe(2);
    expect(await fillEpisodeSlugs(db)).toBe(0);
    const rows = await db.select({ guid: podcastFeedEpisodes.guid, slug: podcastFeedEpisodes.slug }).from(podcastFeedEpisodes);
    expect(Object.fromEntries(rows.map((r) => [r.guid, r.slug]))).toEqual({ old: "2026-11-18-primeiro", new: "2026-11-19-segundo" });
  });

  it("shows chips, chapters, the script, a related post and the Spotify copy; refuses bad ones", async () => {
    const audioUrl = await uploadMp3(1000);
    const base = { audioUrl, title: "14 dez. · Bruno Nunes sai do Chega", description: "<p>x</p>", durationSeconds: 300, publishedAt: "2026-12-14T07:30:01Z" };
    const bad = async (extra: object) => (await post("/publish/podcast", { ...base, ...extra })).json().error?.code;
    expect(await bad({ parties: ["ps", "nope"] })).toBe("unknown_party");
    expect(await bad({ topics: ["saude", "nope"] })).toBe("unknown_topic");
    expect(await bad({ chapters: [{ start: 5, title: "a" }] })).toBe("invalid_chapters");
    expect(await bad({ chapters: [{ start: 0, title: "a" }, { start: 0, title: "b" }] })).toBe("invalid_chapters");
    expect(await bad({ chapters: [{ start: 0, title: "a" }, { start: 300, title: "b" }] })).toBe("invalid_chapters");
    expect(await bad({ relatedPostSlug: "nao-existe" })).toBe("unknown_post");

    await db.insert(editorialPosts).values({ slug: "bruno-nunes", kind: "article", title: "Bruno Nunes deixa o Chega", body: "## Contexto\n\nO deputado [saiu](https://x.pt) do partido. " + "palavra ".repeat(390), authorName: "Politicando", status: "draft" });
    const ok = await post("/publish/podcast", {
      ...base, guid: "g", parties: ["chega", "ps"], topics: ["educacao"], scriptHtml: "<p>Bom dia.</p>", relatedPostSlug: "bruno-nunes",
      chapters: [{ start: 0, title: "Abertura" }, { start: 70, title: "Reações à reforma da Educação" }],
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().episode).toMatchObject({ parties: ["chega", "ps"], relatedPostSlug: "bruno-nunes" });
    // Spotify's copy came out a minute later; another, days before, isn't it.
    await db.insert(podcastEpisodes).values([
      { id: "sp1", title: "Bruno Nunes sai do Chega", publishedAt: new Date("2026-12-14T07:31:00Z") },
      { id: "sp0", title: "Antes", publishedAt: new Date("2026-12-11T07:30:00Z") },
    ]);

    const slug = "2026-12-14-bruno-nunes-sai-do-chega";
    const detail = async () => (await app.inject({ method: "GET", url: `/api/v2/podcast/episodes/${slug}` })).json();
    expect(await detail()).toMatchObject({
      parties: [{ slug: "chega", acronym: "CH", name: "CHEGA" }, { slug: "ps", acronym: "PS", name: "Partido Socialista" }],
      topics: [{ slug: "educacao", label: "Educação" }],
      chapters: [{ start: 0, title: "Abertura" }, { start: 70, title: "Reações à reforma da Educação" }],
      scriptHtml: "<p>Bom dia.</p>",
      spotifyUrl: "https://open.spotify.com/episode/sp1",
      related: null, // the post is still a draft
    });
    await db.update(editorialPosts).set({ status: "published", publishedAt: new Date("2026-12-14T08:00:00Z") }).where(eq(editorialPosts.slug, "bruno-nunes"));
    expect((await detail()).related).toEqual({ kind: "editorial", slug: "bruno-nunes", title: "Bruno Nunes deixa o Chega", excerpt: expect.stringMatching(/^O deputado saiu do partido\. palavra .*…$/), readingMinutes: 2 });
    const list = (await app.inject({ method: "GET", url: "/api/v2/podcast/episodes" })).json();
    expect(list.items[0]).toMatchObject({ spotifyUrl: "https://open.spotify.com/episode/sp1", chapters: [{ start: 0 }, { start: 70 }], parties: [{ acronym: "CH" }, { acronym: "PS" }] });
    expect(list.items[0].scriptHtml).toBeUndefined();

    // The play bar's newest Spotify episode opens our page.
    expect((await app.inject({ method: "GET", url: "/api/v2/podcast/latest" })).json()).toMatchObject({ slug, spotifyUrl: "https://open.spotify.com/episode/sp1" });
    await db.insert(podcastEpisodes).values({ id: "sp2", title: "Só no Spotify", publishedAt: new Date("2026-12-20T07:30:00Z") });
    expect((await app.inject({ method: "GET", url: "/api/v2/podcast/latest" })).json().slug).toBeNull();
  });
});
