import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { contractParties, contracts, places } from "../db/schema.js";
import { overwriteAll } from "../db/upsert.js";
import { USER_AGENT } from "../ingestion/politeClient.js";
import { fetchJson } from "../ingestion/retry.js";
import { streamJsonArray } from "../parliament/openData.js";
import { streamDigest, type ImportedFile } from "../sources/importLog.js";
import { CONTRACTS_DATASET, parseContract, parseResources, placeMatcher, type ParsedContract } from "./base.js";

const BATCH = 500;

export interface ContractStats {
  read: number;
  imported: number;
  /** Of those, new or different from what was stored (the rest were left untouched). */
  changed: number;
  /** Records without an id, a real publication date, price, object or procedure. */
  invalid: number;
  /** Contracts with places in Portugal we could not match to a municipality or district. */
  unplaced: number;
}

/**
 * Stores contracts from a stream of BASE records, replacing any already stored with the same id.
 * BASE regenerates its yearly files every week with mostly the same records: a contract whose
 * record didn't change (same content hash) isn't rewritten, nor are its parties. Rewriting them
 * all weekly cost the database gigabytes of dead rows and index churn.
 */
export const importContracts = async (
  db: Db,
  records: AsyncIterable<unknown>,
  { onProgress }: { onProgress?: (stats: ContractStats) => void } = {},
): Promise<ContractStats> => {
  const match = placeMatcher(
    await db.select({ key: places.key, name: places.name, level: places.level, parentKey: places.parentKey }).from(places),
  );
  const stats: ContractStats = { read: 0, imported: 0, changed: 0, invalid: 0, unplaced: 0 };
  let batch = new Map<string, ParsedContract>();

  const flush = async () => {
    if (batch.size === 0) return;
    const rows = [...batch.values()];
    batch = new Map();
    await db.transaction(async (tx) => {
      const written = await tx
        .insert(contracts)
        .values(
          rows.map(({ parties, ...c }) => {
            const placeKeys = [...new Set(c.places.flatMap(match))];
            if (placeKeys.length === 0 && c.places.some((p) => /^portugal,/i.test(p))) stats.unplaced++;
            // The places matched too: a new municipality name rewrites the contract's keys.
            const contentHash = createHash("sha256").update(JSON.stringify([c, parties, placeKeys])).digest("base64url");
            return { ...c, placeKeys, contentHash, importedAt: new Date() };
          }),
        )
        .onConflictDoUpdate({
          target: contracts.id,
          set: overwriteAll(contracts),
          setWhere: sql`${contracts.contentHash} is distinct from excluded.content_hash`,
        })
        .returning({ id: contracts.id });
      const ids = written.map((r) => r.id);
      stats.changed += ids.length;
      if (ids.length === 0) return;
      const changed = new Set(ids);
      await tx.delete(contractParties).where(inArray(contractParties.contractId, ids));
      const parties = rows.filter((r) => changed.has(r.id)).flatMap((r) => r.parties.map((p) => ({ ...p, contractId: r.id })));
      for (let i = 0; i < parties.length; i += 2_000) await tx.insert(contractParties).values(parties.slice(i, i + 2_000));
    });
    stats.imported += rows.length;
    onProgress?.(stats);
  };

  for await (const record of records) {
    stats.read++;
    const contract = parseContract(record);
    if (!contract) {
      stats.invalid++;
      continue;
    }
    // A file can list the same contract twice; the later record wins.
    batch.set(contract.id, contract);
    if (batch.size >= BATCH) await flush();
  }
  await flush();
  return stats;
};

/** The yearly files on dados.gov.pt, with when each was last regenerated. */
export const fetchContractFiles = async (fetchImpl: typeof fetch = fetch) => {
  const url = `https://dados.gov.pt/api/1/datasets/${CONTRACTS_DATASET}/`;
  // Tried again on a timeout or a 5xx: dados.gov.pt failing once shouldn't skip a week's import.
  return parseResources(await fetchJson(url, { fetchFn: fetchImpl, timeoutMs: 60_000 }));
};

/**
 * Downloads one yearly zip and streams the JSON array inside it. Uses the system's `unzip`
 * (the files are hundreds of MB unpacked, so they are never held in memory).
 */
export async function* contractFileRecords(url: string, onDownloaded?: (file: ImportedFile) => void): AsyncIterable<unknown> {
  const dir = await mkdtemp(join(tmpdir(), "base-contracts-"));
  try {
    const zip = join(dir, "contracts.zip");
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(30 * 60_000) });
        if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} for ${url}`);
        const digest = streamDigest();
        await pipeline(
          Readable.fromWeb(response.body as import("node:stream/web").ReadableStream),
          new Transform({
            transform(chunk: Buffer, _encoding, done) {
              digest.update(chunk);
              done(null, chunk);
            },
          }),
          createWriteStream(zip),
        );
        onDownloaded?.(digest.done(url));
        break;
      } catch (error) {
        if (attempt >= 3) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * 30_000));
      }
    }

    const unzip = spawn("unzip", ["-p", zip], { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    unzip.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    const exited = new Promise<number | null>((resolve, reject) => {
      unzip.on("error", reject);
      unzip.on("close", resolve);
    });
    // Awaited only after the stream: if unzip can't start, that rejection is reported there, not as unhandled.
    exited.catch(() => {});
    try {
      yield* streamJsonArray(unzip.stdout);
      const code = await exited;
      if (code !== 0) throw new Error(`unzip exited with ${code}: ${stderr.trim()}`);
    } finally {
      // Stopped early (a database error mid-file): don't leave unzip running and the process alive.
      if (unzip.exitCode === null && unzip.signalCode === null) unzip.kill();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
