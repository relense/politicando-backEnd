import { createHash } from "node:crypto";
import { isNotNull, sql } from "drizzle-orm";
import sharp from "sharp";
import type { Db } from "../db/client.js";
import { deputies, governmentMembers, mirroredImages, podcastEpisodes, presidents } from "../db/schema.js";
import type { PoliteClient } from "../ingestion/politeClient.js";
import { deputyPhotoSource } from "../parliament/photo.js";
import { createVersionedCache } from "../modules/contracts/cache.js";
import type { ObjectStore } from "./objectStore.js";

/*
 * Copies the photos we show from other sites (deputies, the Government, the President, podcast
 * covers) to our CDN, shrunk to a small WebP. The API then hands out our copy, so pages never
 * wait on, or send readers to, those sites. Until a photo is copied, the API keeps the source's
 * address. Safe to run twice: a photo is fetched again only after RECHECK_DAYS, and uploaded
 * again only if its bytes changed.
 */

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Copies are refreshed this often, in case the source changed the photo. */
const RECHECK_DAYS = 30;
/** A photo that couldn't be copied is tried again by the next daily run (which can start a little earlier). */
const RETRY_DAYS = 20 / 24;
/** Photos fetched per run. A first run copies everything in a few runs; later ones only new photos. */
const DEFAULT_LIMIT = 300;
/** Big enough for the largest place a portrait is shown (twice its size on dense screens). */
const MAX_SIDE = 512;

/** Every source address the API hands out today. */
export const imageSources = async (db: Db) => {
  const [deps, members, heads, episodes] = await Promise.all([
    db.select({ id: deputies.id }).from(deputies),
    db.select({ url: governmentMembers.photoUrl }).from(governmentMembers).where(isNotNull(governmentMembers.photoUrl)),
    db.select({ url: presidents.photoUrl }).from(presidents).where(isNotNull(presidents.photoUrl)),
    db.select({ url: podcastEpisodes.imageUrl }).from(podcastEpisodes).where(isNotNull(podcastEpisodes.imageUrl)),
  ]);
  return [
    ...new Set([
      // Presidents and the Government first: few, and on the busiest pages.
      ...heads.map((r) => r.url!),
      ...members.map((r) => r.url!),
      ...deps.map((d) => deputyPhotoSource(d.id)),
      ...episodes.map((r) => r.url!),
    ]),
  ].filter((url) => /^https:\/\//.test(url));
};

/** A small WebP, never bigger than MAX_SIDE on either side; throws when the bytes aren't an image. */
export const shrinkPhoto = (bytes: Uint8Array) =>
  sharp(bytes, { limitInputPixels: 50_000_000 })
    .rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();

export const mirrorImages = async (
  db: Db,
  { client, store, limit = DEFAULT_LIMIT, now = new Date() }: { client: Pick<PoliteClient, "getBytes">; store: ObjectStore; limit?: number; now?: Date },
) => {
  const sources = await imageSources(db);
  const known = new Map((await db.select().from(mirroredImages)).map((row) => [row.sourceUrl, row]));
  const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const due = sources.filter((url) => {
    const row = known.get(url);
    if (!row) return true;
    return row.checkedAt < daysAgo(row.cdnUrl ? RECHECK_DAYS : RETRY_DAYS);
  });

  const save = (row: typeof mirroredImages.$inferInsert) =>
    db
      .insert(mirroredImages)
      .values(row)
      .onConflictDoUpdate({
        target: mirroredImages.sourceUrl,
        set: { cdnUrl: sql`excluded.cdn_url`, sourceHash: sql`excluded.source_hash`, checkedAt: sql`excluded.checked_at`, error: sql`excluded.error` },
      });

  const stats = { sources: sources.length, due: due.length, copied: 0, unchanged: 0, failed: 0 };
  for (const url of due.slice(0, limit)) {
    const before = known.get(url);
    // A failure keeps the copy we have, if any: an old photo beats the source being down.
    const failed = (error: string) => {
      stats.failed += 1;
      return save({ sourceUrl: url, cdnUrl: before?.cdnUrl ?? null, sourceHash: before?.sourceHash ?? null, checkedAt: now, error: error.slice(0, 500) });
    };
    const fetched = await client.getBytes(url);
    if (fetched.status !== "ok") {
      await failed(`${fetched.status}: ${fetched.reason}`);
      continue;
    }
    const hash = sha256(fetched.bytes);
    if (before?.cdnUrl && before.sourceHash === hash) {
      stats.unchanged += 1;
      await save({ ...before, checkedAt: now, error: null });
      continue;
    }
    let small: Buffer;
    try {
      small = await shrinkPhoto(fetched.bytes);
    } catch (error) {
      await failed(`not an image: ${String(error)}`);
      continue;
    }
    const cdnUrl = await store.put(`img/${sha256(small)}.webp`, small, "image/webp");
    await save({ sourceUrl: url, cdnUrl, sourceHash: hash, checkedAt: now, error: null });
    stats.copied += 1;
  }
  return stats;
};

type Lookup = (url: string | null | undefined) => string | null;
const caches = new WeakMap<Db, ReturnType<typeof createVersionedCache<Map<string, string>>>>();

/**
 * Our copy's address for a source photo, else the source's. Loaded once and kept until the
 * table changes (a cheap check per call).
 */
export const cdnImages = async (db: Db): Promise<Lookup> => {
  let cache = caches.get(db);
  if (!cache) {
    cache = createVersionedCache<Map<string, string>>({
      version: async () =>
        (await db.execute<{ v: string }>(sql`select count(*) || ':' || coalesce(max(checked_at)::text, '') as v from mirrored_images`)).rows[0]?.v ?? "none",
      checkEveryMs: 0,
      max: 1,
    });
    caches.set(db, cache);
  }
  const copies = await cache.get("all", async () => {
    const rows = await db.select({ sourceUrl: mirroredImages.sourceUrl, cdnUrl: mirroredImages.cdnUrl }).from(mirroredImages).where(isNotNull(mirroredImages.cdnUrl));
    return new Map(rows.map((r) => [r.sourceUrl, r.cdnUrl!]));
  });
  return (url) => (url ? (copies.get(url) ?? url) : null);
};

/** A deputy's portrait: our copy, else parlamento.pt's. */
export const deputyPhoto = (photos: Lookup, id: number) => photos(deputyPhotoSource(id))!;
