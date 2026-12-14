import { AwsClient } from "aws4fetch";
import { z } from "zod";

/*
 * Public files on Cloudflare R2, served by the CDN at R2_PUBLIC_URL (cdn.politicando.pt).
 *
 * - Files are named by a hash of their content (or a random id, for videos), so a name never
 *   points at different bytes, and the CDN and browsers keep them for a year.
 * - `tmp/` is emptied by the bucket's lifecycle rule after 2 days: Studio's videos go there.
 * - Without the R2_* variables there is no store: photos keep their source address and uploads
 *   stay in Postgres.
 */

export interface ObjectStore {
  /** Uploads a file and returns its public address. Uploading the same key again replaces it. */
  put(key: string, body: Uint8Array, contentType: string): Promise<string>;
  /** An address the holder can PUT one file to, for `expiresInSeconds`. */
  presignPut(key: string, contentType: string, expiresInSeconds: number): Promise<string>;
  publicUrl(key: string): string;
  /** A stored file's size and type; null when there's none. */
  head(key: string): Promise<{ size: number; contentType: string | null } | null>;
  /** The key of one of our public addresses; null for any other address. */
  keyOf(url: string): string | null;
}

export const IMMUTABLE = "public, max-age=31536000, immutable";

const r2Schema = z.object({
  R2_ACCOUNT_ID: z.string().regex(/^[0-9a-f]{32}$/, "R2_ACCOUNT_ID is the 32-character account ID"),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  R2_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/),
  R2_PUBLIC_URL: z.url({ protocol: /^https$/ }).transform((url) => url.replace(/\/+$/, "")),
});
export type R2Config = z.infer<typeof r2Schema>;

/** The R2 settings, or null when none are set. Some but not all set is a mistake: it throws. */
export const loadR2Config = (env: NodeJS.ProcessEnv = process.env): R2Config | null => {
  const keys = Object.keys(r2Schema.shape) as (keyof R2Config)[];
  if (keys.every((key) => !env[key])) return null;
  const missing = keys.filter((key) => !env[key]);
  if (missing.length) throw new Error(`R2 is half configured: set ${missing.join(", ")} too (or none of the R2_* variables)`);
  return r2Schema.parse(env);
};

const encodeKey = (key: string) => key.split("/").map(encodeURIComponent).join("/");

const keyOf = (base: string, url: string) => {
  if (!url.startsWith(`${base}/`)) return null;
  try {
    const key = url.slice(base.length + 1).split("/").map(decodeURIComponent).join("/");
    return key && !key.split("/").includes("..") && !/[?#]/.test(url) ? key : null;
  } catch {
    return null;
  }
};

export const createR2Store = (config: R2Config, fetchImpl: typeof fetch = fetch): ObjectStore => {
  const aws = new AwsClient({ accessKeyId: config.R2_ACCESS_KEY_ID, secretAccessKey: config.R2_SECRET_ACCESS_KEY, service: "s3", region: "auto" });
  const objectUrl = (key: string) => `https://${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${config.R2_BUCKET}/${encodeKey(key)}`;
  const publicUrl = (key: string) => `${config.R2_PUBLIC_URL}/${encodeKey(key)}`;
  return {
    publicUrl,
    keyOf: (url) => keyOf(config.R2_PUBLIC_URL, url),
    head: async (key) => {
      const response = await fetchImpl(await aws.sign(objectUrl(key), { method: "HEAD" }));
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`R2 HEAD of ${key} failed: HTTP ${response.status}`);
      return { size: Number(response.headers.get("content-length") ?? 0), contentType: response.headers.get("content-type") };
    },
    put: async (key, body, contentType) => {
      const request = await aws.sign(objectUrl(key), {
        method: "PUT",
        body,
        headers: { "Content-Type": contentType, "Cache-Control": IMMUTABLE },
      });
      const response = await fetchImpl(request);
      if (!response.ok) throw new Error(`R2 upload of ${key} failed: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`);
      return publicUrl(key);
    },
    presignPut: async (key, contentType, expiresInSeconds) => {
      const url = new URL(objectUrl(key));
      url.searchParams.set("X-Amz-Expires", String(expiresInSeconds));
      const signed = await aws.sign(url.toString(), { method: "PUT", headers: { "Content-Type": contentType }, aws: { signQuery: true } });
      return signed.url;
    },
  };
};

/** The store for this process, from its environment; null without R2. */
export const storeFromEnv = (env: NodeJS.ProcessEnv = process.env) => {
  const config = loadR2Config(env);
  return config ? createR2Store(config) : null;
};

/** In memory, for tests and local runs. */
export const createMemoryStore = (base = "https://cdn.test") => {
  const files = new Map<string, { body: Uint8Array; contentType: string }>();
  const store: ObjectStore & { files: typeof files } = {
    files,
    publicUrl: (key) => `${base}/${encodeKey(key)}`,
    keyOf: (url) => keyOf(base, url),
    head: async (key) => {
      const file = files.get(key);
      return file ? { size: file.body.length, contentType: file.contentType } : null;
    },
    put: async (key, body, contentType) => {
      files.set(key, { body, contentType });
      return store.publicUrl(key);
    },
    presignPut: async (key, contentType, expiresInSeconds) =>
      `${base}/upload/${encodeKey(key)}?type=${encodeURIComponent(contentType)}&expires=${expiresInSeconds}`,
  };
  return store;
};
