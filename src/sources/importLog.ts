import { createHash, type Hash } from "node:crypto";
import type { Db } from "../db/client.js";
import { sourceImports } from "../db/schema.js";
import type { FetchResult } from "../ingestion/politeClient.js";

/*
 * The import log (source_imports, docs/data-sources.md): every import writes what it read from
 * the official source, so we can show what a source said on a given day. Rows are only ever
 * added.
 */

export type ImportSource = "parliament" | "budget" | "contracts" | "government" | "president" | "elections" | "local_elected";

export interface ImportedFile {
  url: string;
  sha256: string;
  bytes: number;
}

export const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
export const byteLength = (data: string | Uint8Array) => (typeof data === "string" ? Buffer.byteLength(data) : data.byteLength);
export const fileOf = (url: string, data: string | Uint8Array): ImportedFile => ({ url, sha256: sha256(data), bytes: byteLength(data) });

/** Hashes bytes as they stream past, for files too big to hold (the contract zips). */
export const streamDigest = () => {
  const hash: Hash = createHash("sha256");
  let bytes = 0;
  return {
    update(chunk: Uint8Array) {
      hash.update(chunk);
      bytes += chunk.byteLength;
    },
    done: (url: string): ImportedFile => ({ url, sha256: hash.digest("hex"), bytes }),
  };
};

export interface ImportEntry {
  source: ImportSource;
  /** Which of the source's files: "deputies", "OE2027", "2025", "legislativas-2025"... */
  dataset: string;
  /** One file, or the pages of a source read page by page (url is then where the walk starts). */
  file: ImportedFile | { url: string; files: ImportedFile[] };
  records?: number | null;
}

/**
 * Adds one row. Best effort: the log never fails the import it describes, but a failure is
 * reported (and fails the run's exit code), so a gap in the log is noticed.
 */
export const recordImport = async (db: Db, entry: ImportEntry) => {
  const { file } = entry;
  let row: typeof sourceImports.$inferInsert;
  if ("files" in file) {
    if (file.files.length === 0) return;
    // In the order read; the hash covers the list itself, so it changes when any page does.
    const manifest = file.files.map((f) => `${f.sha256} ${f.bytes} ${f.url}`).join("\n");
    row = {
      source: entry.source, dataset: entry.dataset, url: file.url, sha256: sha256(manifest),
      bytes: file.files.reduce((n, f) => n + f.bytes, 0), files: file.files, records: entry.records ?? null,
    };
  } else {
    row = { source: entry.source, dataset: entry.dataset, url: file.url, sha256: file.sha256, bytes: file.bytes, records: entry.records ?? null };
  }
  try {
    await db.insert(sourceImports).values(row);
  } catch (error) {
    console.error(`Import log (${entry.source} ${entry.dataset}):`, error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
};

/** Wraps a page source (the polite client) so every page it reads successfully is noted, in order. */
export const notingPages = <S extends { get(url: string): Promise<FetchResult> }>(source: S) => {
  const files: ImportedFile[] = [];
  return {
    source: { get: async (url: string) => {
      const result = await source.get(url);
      if (result.status === "ok") files.push(fileOf(url, result.body));
      return result;
    } },
    /** The pages read since the last call. */
    take: () => files.splice(0),
  };
};
