import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { governmentMembers, media, mirroredImages, podcastEpisodes } from "../src/db/schema.js";
import type { FetchResult } from "../src/ingestion/politeClient.js";
import { storeImage, uploadStoredMedia } from "../src/media/images.js";
import { deputyPhotoSource } from "../src/parliament/photo.js";
import { syncParliament } from "../src/parliament/sync.js";
import { createMemoryStore, createR2Store, loadR2Config } from "../src/storage/objectStore.js";
import { cdnImages, mirrorImages } from "../src/storage/mirrorImages.js";
import { createTestDb, resetDb } from "./helpers.js";
import { loaderFor } from "./parliamentFixtures.js";

const { db, pool } = createTestDb();
const KEY = "k".repeat(40);
const store = createMemoryStore();
const app = await buildApp({ db, corsOrigins: [], verifyRecaptcha: async () => true, forumSecret: "test-secret", publishKeys: [KEY], store });
const withoutStore = await buildApp({ db, corsOrigins: [], verifyRecaptcha: async () => true, forumSecret: "test-secret", publishKeys: [KEY] });

beforeEach(async () => {
  await resetDb(db);
  store.files.clear();
});
afterAll(async () => {
  await app.close();
  await withoutStore.close();
  await pool.end();
});

const png = (width: number, color: string) =>
  sharp({ create: { width, height: Math.round(width * 1.33), channels: 3, background: color } }).png().toBuffer();

const R2_ENV = {
  R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
  R2_ACCESS_KEY_ID: "id",
  R2_SECRET_ACCESS_KEY: "secret",
  R2_BUCKET: "politicando-public",
  R2_PUBLIC_URL: "https://cdn.politicando.pt/",
};

describe("R2 settings and client", () => {
  it("is off with no settings, refuses half of them, and reads all five", () => {
    expect(loadR2Config({})).toBeNull();
    expect(() => loadR2Config({ R2_BUCKET: "politicando-public" })).toThrow(/R2_ACCOUNT_ID/);
    expect(loadR2Config(R2_ENV)).toMatchObject({ R2_PUBLIC_URL: "https://cdn.politicando.pt" });
  });

  it("uploads with a signed PUT, cached for a year, and signs upload addresses", async () => {
    const sent: Request[] = [];
    const r2 = createR2Store(loadR2Config(R2_ENV)!, async (input) => {
      sent.push(input as Request);
      return new Response("", { status: 200 });
    });
    const url = await r2.put("img/abc.webp", new Uint8Array([1, 2, 3]), "image/webp");
    expect(url).toBe("https://cdn.politicando.pt/img/abc.webp");
    expect(sent[0]!.method).toBe("PUT");
    expect(sent[0]!.url).toBe("https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/politicando-public/img/abc.webp");
    expect(sent[0]!.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=id\//);
    expect(sent[0]!.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");

    const upload = new URL(await r2.presignPut("tmp/videos/x.mp4", "video/mp4", 3600));
    expect(upload.pathname).toBe("/politicando-public/tmp/videos/x.mp4");
    expect(upload.searchParams.get("X-Amz-Expires")).toBe("3600");
    expect(upload.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);

    const failing = createR2Store(loadR2Config(R2_ENV)!, async () => new Response("denied", { status: 403 }));
    await expect(failing.put("x", new Uint8Array([1]), "image/webp")).rejects.toThrow(/HTTP 403/);
  });
});

describe("mirrorImages", () => {
  it("copies every photo the API shows, small, and the API then hands out the copy", async () => {
    await syncParliament(db, loaderFor());
    await db.insert(governmentMembers).values({ id: "m1", name: "Ministra", photoUrl: "https://www.portugal.gov.pt/m1.jpg" });
    await db.insert(podcastEpisodes).values({ id: "ep1", title: "Episódio", publishedAt: new Date("2026-12-01"), imageUrl: "https://i.scdn.co/image/ep1" });
    const big = await png(900, "#336699");
    const asked: string[] = [];
    const client = {
      getBytes: async (url: string): Promise<FetchResult<{ status: "ok"; bytes: Uint8Array; contentType: string | null }>> => {
        asked.push(url);
        // One deputy's photo is missing at the source.
        if (url === deputyPhotoSource(7341)) return { status: "blocked", reason: "HTTP 404" };
        return { status: "ok", bytes: big, contentType: "image/png" };
      },
    };
    const now = new Date("2026-12-14T07:00:00Z");
    const stats = await mirrorImages(db, { client, store, now });
    expect(stats.sources).toBe(asked.length);
    expect(stats).toMatchObject({ failed: 1, copied: asked.length - 1 });
    // Every photo was the same bytes: one file on the CDN, a small WebP.
    expect(store.files.size).toBe(1);
    const [file] = [...store.files.values()];
    expect(file!.contentType).toBe("image/webp");
    expect(file!.body.length).toBeLessThan(big.length);
    const meta = await sharp(file!.body).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBe(512);

    const cdn = [...store.files.keys()].map((k) => `https://cdn.test/${k}`)[0]!;
    const parliament = (await app.inject({ method: "GET", url: "/api/v2/parliament" })).json();
    const photoOf = (id: number) => parliament.deputies.find((d: { id: number }) => d.id === id)?.photoUrl;
    const another = parliament.deputies.find((d: { id: number }) => d.id !== 7341);
    expect(another.photoUrl).toBe(cdn);
    // Not copied: still the source's address.
    if (photoOf(7341)) expect(photoOf(7341)).toBe(deputyPhotoSource(7341));
    const podcast = (await app.inject({ method: "GET", url: "/api/v2/podcast" })).json();
    expect(podcast.latest.imageUrl).toBe(cdn);

    // The next day, only the failed photo is tried again; unchanged photos wait 30 days.
    asked.length = 0;
    const next = await mirrorImages(db, { client, store, now: new Date("2026-12-15T07:00:00Z") });
    expect(asked).toEqual([deputyPhotoSource(7341)]);
    expect(next).toMatchObject({ due: 1, failed: 1, copied: 0 });

    // A month later the source is down: the copies stay.
    const down = { getBytes: async (): Promise<FetchResult<never>> => ({ status: "unavailable", reason: "HTTP 503" }) };
    await mirrorImages(db, { client: down, store, now: new Date("2027-01-20T07:00:00Z") });
    const [row] = await db.select().from(mirroredImages).where(eq(mirroredImages.sourceUrl, "https://i.scdn.co/image/ep1"));
    expect(row).toMatchObject({ cdnUrl: cdn, error: "unavailable: HTTP 503" });
    expect((await cdnImages(db))("https://i.scdn.co/image/ep1")).toBe(cdn);
  });

  it("records bytes that aren't an image as a failure", async () => {
    await db.insert(podcastEpisodes).values({ id: "ep1", title: "Episódio", publishedAt: new Date("2026-12-01"), imageUrl: "https://i.scdn.co/image/ep1" });
    const client = { getBytes: async (): Promise<FetchResult<{ status: "ok"; bytes: Uint8Array; contentType: string | null }>> => ({ status: "ok", bytes: new TextEncoder().encode("<html>"), contentType: "text/html" }) };
    expect(await mirrorImages(db, { client, store })).toMatchObject({ copied: 0, failed: 1 });
    expect(store.files.size).toBe(0);
  });
});

describe("uploaded images on the CDN", () => {
  const upload = (target: typeof app, body: Buffer) =>
    target.inject({ method: "POST", url: "/api/v2/publish/image", payload: body, headers: { "content-type": "image/png", authorization: `Bearer ${KEY}` } });

  it("uploads new images there, and /media redirects to them", async () => {
    const image = await png(40, "#aa0000");
    const response = await upload(app, image);
    const { url } = response.json();
    expect(url).toMatch(/^https:\/\/cdn\.test\/media\/[0-9a-f]{64}\.png$/);
    const file = url.split("/media/")[1];
    expect(store.files.get(`media/${file}`)?.contentType).toBe("image/png");
    const old = await app.inject({ method: "GET", url: `/media/${file}` });
    expect(old.statusCode).toBe(301);
    expect(old.headers.location).toBe(url);
  });

  it("copies images stored before the CDN, which /media serves until then", async () => {
    const image = await png(40, "#00aa00");
    const { file } = await storeImage(db, image, "image/png");
    expect((await app.inject({ method: "GET", url: `/media/${file}` })).statusCode).toBe(200);
    expect(await uploadStoredMedia(db, store)).toBe(1);
    expect(await uploadStoredMedia(db, store)).toBe(0);
    expect(store.files.has(`media/${file}`)).toBe(true);
    expect((await app.inject({ method: "GET", url: `/media/${file}` })).statusCode).toBe(301);
    const [row] = await db.select({ uploadedAt: media.uploadedAt }).from(media);
    expect(row!.uploadedAt).not.toBeNull();
  });

  it("keeps the API's address when there's no CDN", async () => {
    const { url } = (await upload(withoutStore, await png(40, "#0000aa"))).json();
    expect(url).toMatch(/\/media\/[0-9a-f]{64}\.png$/);
    expect(url).not.toContain("cdn.test");
  });
});

describe("POST /publish/video", () => {
  const ask = (target: typeof app, body: unknown, key = KEY) =>
    target.inject({ method: "POST", url: "/api/v2/publish/video", payload: body as object, headers: { authorization: `Bearer ${key}` } });

  it("hands out an upload address and the public URL in tmp/", async () => {
    const response = await ask(app, { contentType: "video/mp4" });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.url).toMatch(/^https:\/\/cdn\.test\/tmp\/videos\/[0-9a-f-]{36}\.mp4$/);
    expect(body.uploadUrl).toContain("type=video%2Fmp4");
    expect(new Date(body.deleteAfter).getTime() - new Date(body.uploadBefore).getTime()).toBe(2 * 24 * 60 * 60 * 1000);
  });

  it("refuses other types, a wrong key, and answers 503 without a CDN", async () => {
    expect((await ask(app, { contentType: "image/png" })).statusCode).toBe(400);
    expect((await ask(app, { contentType: "video/mp4" }, "x".repeat(40))).statusCode).toBe(401);
    const off = await ask(withoutStore, { contentType: "video/mp4" });
    expect(off.statusCode).toBe(503);
    expect(off.json().error.code).toBe("storage_unavailable");
  });
});
