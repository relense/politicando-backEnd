import { createHash } from "node:crypto";
import { eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { media } from "../db/schema.js";
import type { ObjectStore } from "../storage/objectStore.js";

/** PNG or JPEG by its first bytes, whatever the sender claimed. */
export const imageType = (bytes: Buffer): "image/png" | "image/jpeg" | null => {
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
};

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const EXTENSION = { "image/png": "png", "image/jpeg": "jpg" } as const;
/** "<sha256>.png": what /media serves. */
export const MEDIA_FILE = /^([0-9a-f]{64})\.(png|jpg)$/;

/** Where an uploaded image lives on the CDN. */
export const mediaKey = (file: string) => `media/${file}`;

/**
 * Stores an image once per content and returns its file name ("<sha256>.<ext>"). With a store,
 * it's also on the CDN, and `url` is its address there.
 */
export const storeImage = async (db: Db, bytes: Buffer, contentType: "image/png" | "image/jpeg", store: ObjectStore | null = null) => {
  const hash = createHash("sha256").update(bytes).digest("hex");
  const file = `${hash}.${EXTENSION[contentType]}`;
  const [stored] = await db
    .insert(media)
    .values({ hash, contentType, bytes, size: bytes.length })
    .onConflictDoNothing()
    .returning({ hash: media.hash });
  if (!store) return { file, created: stored !== undefined, url: null };
  const [row] = await db.select({ uploadedAt: media.uploadedAt }).from(media).where(eq(media.hash, hash));
  if (!row?.uploadedAt) {
    try {
      await store.put(mediaKey(file), bytes, contentType);
    } catch (error) {
      // R2 down: the image is safe in Postgres and served from /media; the deploy copies it later.
      console.warn(`Image kept in Postgres only: ${String(error)}`);
      return { file, created: stored !== undefined, url: null };
    }
    await db.update(media).set({ uploadedAt: new Date() }).where(eq(media.hash, hash));
  }
  return { file, created: stored !== undefined, url: store.publicUrl(mediaKey(file)) };
};

/** Copies the images uploaded before the CDN (or while it failed) to it. Safe to run twice. */
export const uploadStoredMedia = async (db: Db, store: ObjectStore) => {
  const waiting = await db.select({ hash: media.hash }).from(media).where(isNull(media.uploadedAt));
  for (const { hash } of waiting) {
    const [row] = await db.select({ contentType: media.contentType, bytes: media.bytes }).from(media).where(eq(media.hash, hash));
    if (!row) continue;
    const extension = EXTENSION[row.contentType as keyof typeof EXTENSION];
    if (!extension) continue;
    await store.put(mediaKey(`${hash}.${extension}`), row.bytes, row.contentType);
    await db.update(media).set({ uploadedAt: new Date() }).where(eq(media.hash, hash));
  }
  return waiting.length;
};

/** An image by its file name: whether it's on the CDN, and its bytes only when it isn't. */
export const loadImage = async (db: Db, file: string) => {
  const match = MEDIA_FILE.exec(file);
  if (!match) return null;
  const [row] = await db.select({ contentType: media.contentType, uploadedAt: media.uploadedAt }).from(media).where(eq(media.hash, match[1]!));
  // The extension must match what was stored: one URL per image.
  if (!row || EXTENSION[row.contentType as keyof typeof EXTENSION] !== match[2]) return null;
  if (row.uploadedAt) return { contentType: row.contentType, uploaded: true as const };
  const [full] = await db.select({ bytes: media.bytes }).from(media).where(eq(media.hash, match[1]!));
  return full ? { contentType: row.contentType, uploaded: false as const, bytes: full.bytes } : null;
};
