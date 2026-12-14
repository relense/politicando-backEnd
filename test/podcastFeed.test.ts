import { XMLParser } from "fast-xml-parser";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { coverKey, uploadCover } from "../src/podcast/feed.js";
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
});
