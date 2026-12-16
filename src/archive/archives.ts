import { USER_AGENT } from "../ingestion/politeClient.js";

/*
 * The two web archives (docs/archive.md):
 * - the Wayback Machine: its CDX index to find a copy, and Save Page Now 2 to make one (needs
 *   archive.org keys);
 * - Arquivo.pt: its CDX index only. It has no capture API for programs (its «ArchivePageNow» is a
 *   form for people, which we don't automate), but it crawls Portuguese news on its own.
 */

export type Capture = { url: string; at: Date };
export type Lookup =
  | { kind: "found"; capture: Capture }
  | { kind: "none" }
  /** 429 or 5xx: the archive asks us to slow down, or is down. Stop asking it this run. */
  | { kind: "busy"; reason: string }
  | { kind: "error"; reason: string };

export interface ArchiveKeys {
  access: string;
  secret: string;
}

const TIMEOUT_MS = 60_000;
/** A copy this close to when we first showed the link is the version we cited. */
export const NEAR_MS = 30 * 24 * 60 * 60 * 1000;

/** "20261210230606" ↔ Date, as the archives write their timestamps (UTC). */
export const timestampOf = (date: Date) => date.toISOString().replace(/[-:T]/g, "").slice(0, 14);
export const dateOf = (ts: string) =>
  new Date(Date.UTC(+ts.slice(0, 4), +ts.slice(4, 6) - 1, +ts.slice(6, 8), +(ts.slice(8, 10) || 0), +(ts.slice(10, 12) || 0), +(ts.slice(12, 14) || 0)));

export const waybackReplayUrl = (ts: string, url: string) => `https://web.archive.org/web/${ts}/${url}`;
export const arquivoReplayUrl = (ts: string, url: string) => `https://arquivo.pt/wayback/${ts}/${url}`;

const failure = (status: number): Lookup =>
  status === 429 || status >= 500 ? { kind: "busy", reason: `HTTP ${status}` } : { kind: "error", reason: `HTTP ${status}` };

export const createArchives = ({ fetch: fetchImpl = globalThis.fetch, keys }: { fetch?: typeof fetch; keys?: ArchiveKeys | null } = {}) => {
  const get = (url: string, headers: Record<string, string> = {}) =>
    fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "application/json", ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });

  /** The capture closest to `near`, within NEAR_MS of it; from a CDX API's answer. */
  const closest = (rows: { timestamp: string }[], near: Date, replay: (ts: string) => string): Lookup => {
    const best = rows
      .map((r) => ({ ts: r.timestamp, at: dateOf(r.timestamp) }))
      .filter((r) => !Number.isNaN(r.at.getTime()) && Math.abs(r.at.getTime() - near.getTime()) <= NEAR_MS)
      .sort((a, b) => Math.abs(a.at.getTime() - near.getTime()) - Math.abs(b.at.getTime() - near.getTime()))[0];
    return best ? { kind: "found", capture: { url: replay(best.ts), at: best.at } } : { kind: "none" };
  };

  const attempt = async <T extends { kind: string }>(run: () => Promise<T | Lookup>): Promise<T | Lookup> => {
    try {
      return await run();
    } catch (error) {
      // A timeout or a dropped connection: the archive is struggling.
      return { kind: "busy", reason: String(error).slice(0, 200) };
    }
  };

  return {
    /** Whether we can ask the Wayback Machine to make copies (archive.org keys are set). */
    canSave: Boolean(keys),

    /** The Wayback Machine's copy closest to `near`. */
    waybackLookup: (url: string, near: Date) =>
      attempt(async () => {
        const query = new URLSearchParams({ url, output: "json", closest: timestampOf(near), sort: "closest", limit: "5", filter: "statuscode:200", fl: "timestamp,original" });
        const response = await get(`https://web.archive.org/cdx/search/cdx?${query}`);
        if (!response.ok) return failure(response.status);
        const text = (await response.text()).trim();
        const rows = text ? (JSON.parse(text) as string[][]) : [];
        // The first row names the fields.
        return closest(rows.slice(1).map(([timestamp]) => ({ timestamp: timestamp! })), near, (ts) => waybackReplayUrl(ts, url));
      }),

    /** Arquivo.pt's copy closest to `near`. */
    arquivoLookup: (url: string, near: Date) =>
      attempt(async () => {
        const query = new URLSearchParams({ url, output: "json", closest: timestampOf(near), sort: "closest", limit: "5", filter: "status:200", fl: "timestamp,status" });
        const response = await get(`https://arquivo.pt/wayback/cdx?${query}`);
        // pywb answers 404 when it has no capture at all.
        if (response.status === 404) return { kind: "none" };
        if (!response.ok) return failure(response.status);
        // One JSON object per line.
        const rows = (await response.text())
          .split("\n")
          .filter((line) => line.trim())
          .map((line) => JSON.parse(line) as { timestamp: string });
        return closest(rows, near, (ts) => arquivoReplayUrl(ts, url));
      }),

    /**
     * Asks the Wayback Machine for a copy (Save Page Now 2). It answers with a job to poll; a
     * copy made in the last 30 days is reused instead of a new capture.
     */
    waybackSave: async (url: string): Promise<{ kind: "job"; id: string } | Exclude<Lookup, { kind: "found" } | { kind: "none" }>> => {
      if (!keys) return { kind: "error", reason: "no archive.org keys" };
      try {
        const response = await fetchImpl("https://web.archive.org/save", {
          method: "POST",
          headers: {
            "user-agent": USER_AGENT,
            accept: "application/json",
            "content-type": "application/x-www-form-urlencoded",
            authorization: `LOW ${keys.access}:${keys.secret}`,
          },
          body: new URLSearchParams({ url, if_not_archived_within: "30d", skip_first_archive: "1" }).toString(),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!response.ok) return failure(response.status) as Exclude<Lookup, { kind: "found" } | { kind: "none" }>;
        const body = (await response.json()) as { job_id?: string; status_ext?: string; message?: string };
        if (body.job_id) return { kind: "job", id: body.job_id };
        return { kind: "error", reason: (body.status_ext ?? body.message ?? "no job").slice(0, 200) };
      } catch (error) {
        return { kind: "busy", reason: String(error).slice(0, 200) };
      }
    },

    /** How a Save Page Now job went. */
    waybackJob: (id: string, url: string) =>
      attempt(async (): Promise<Lookup | { kind: "pending" }> => {
        const response = await get(`https://web.archive.org/save/status/${encodeURIComponent(id)}`, keys ? { authorization: `LOW ${keys.access}:${keys.secret}` } : {});
        if (!response.ok) return failure(response.status);
        const body = (await response.json()) as { status?: string; timestamp?: string; original_url?: string; status_ext?: string; message?: string };
        if (body.status === "pending") return { kind: "pending" };
        if (body.status === "success" && body.timestamp) {
          return { kind: "found", capture: { url: waybackReplayUrl(body.timestamp, body.original_url ?? url), at: dateOf(body.timestamp) } };
        }
        return { kind: "error", reason: (body.status_ext ?? body.message ?? `status ${body.status}`).slice(0, 200) };
      }),
  };
};

export type Archives = ReturnType<typeof createArchives>;

/** The archive.org keys from the environment, or null: then copies are only looked up, not made. */
export const archiveKeysFromEnv = (env: NodeJS.ProcessEnv = process.env): ArchiveKeys | null =>
  env.ARCHIVE_ORG_ACCESS_KEY && env.ARCHIVE_ORG_SECRET_KEY ? { access: env.ARCHIVE_ORG_ACCESS_KEY, secret: env.ARCHIVE_ORG_SECRET_KEY } : null;
