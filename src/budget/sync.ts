import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { budgetProposals, budgetSources, budgetVotes } from "../db/schema.js";
import { findFolderLink } from "../parliament/openData.js";
import { fetchText, fetchWithRetry, isSourceOutage, RETRY_DELAYS_MS, SourceUnavailableError } from "../ingestion/retry.js";
import { fileOf, recordImport } from "../sources/importLog.js";
import { parseProposals } from "./parse.js";

/*
 * Imports the State Budget's amendment proposals and their votes from the parliament's open
 * data. A Budget's file is read whole (a few MB) and, when it changed since the last run, the
 * year is replaced in one transaction: safe to run twice, and never half-written.
 */

const SITE = "https://www.parlamento.pt";
export const BUDGET_DATASET_PAGE = `${SITE}/Cidadania/Paginas/DAOE.aspx`;

const decode = (href: string) => href.replace(/&amp;/g, "&");

/** The ordinary Budgets' proposal files in a legislature's folder: "OEPropostasAlteracao2027Or_json.txt". */
export const findProposalFiles = (html: string) =>
  [...html.matchAll(/<a[^>]*href="([^"]+)"[^>]*>\s*OEPropostasAlteracao(\d{4})Or_json\.txt\s*<\/a>/g)].map((m) => ({
    year: Number(m[2]),
    url: new URL(decode(m[1]!), SITE).href,
  }));

/** Every legislature with a folder on the dataset page, oldest first ("X", …, "XVII"). */
export const findLegislatures = (html: string) => {
  const roman = (r: string) => [...r].reduce((n, c, i, a) => {
    const v = { I: 1, V: 5, X: 10, L: 50, C: 100 }[c as "I"] ?? 0;
    const next = { I: 1, V: 5, X: 10, L: 50, C: 100 }[a[i + 1] as "I"] ?? 0;
    return n + (v < next ? -v : v);
  }, 0);
  return [...new Set([...html.matchAll(/title="Pasta ([IVXLC]+) Legislatura"/g)].map((m) => m[1]!))].sort((a, b) => roman(a) - roman(b));
};

export interface BudgetSyncResult {
  year: number;
  proposals: number;
  votes: number;
  ambiguous: number;
  changed: boolean;
}

const CHUNK = 500;

/** Replaces one year's proposals and votes with the file's, unless it's the file already stored. */
export const storeBudgetYear = async (db: Db, year: number, url: string, text: string, raw: Uint8Array | string = text): Promise<BudgetSyncResult> => {
  const hash = createHash("sha256").update(text).digest("hex");
  const proposals = parseProposals(JSON.parse(text.replace(/^﻿/, "")), year);
  const votes = proposals.flatMap((p) => p.votes.map((v) => ({ ...v, proposalId: p.id })));
  const result = { year, proposals: proposals.length, votes: votes.length, ambiguous: votes.filter((v) => v.ambiguity).length };
  // Every read goes in the import log, changed or not: an unchanged hash shows the file said the same that day.
  await recordImport(db, { source: "budget", dataset: `OE${year}`, file: fileOf(url, raw), records: proposals.length });
  const [stored] = await db.select({ hash: budgetSources.hash }).from(budgetSources).where(eq(budgetSources.year, year));
  if (stored?.hash === hash) return { ...result, changed: false };
  // An empty file (a Budget rejected before amendments, or a bad download) never wipes a year we have.
  if (proposals.length === 0) {
    const [{ count } = { count: 0 }] = await db.select({ count: sql<number>`count(*)::int` }).from(budgetProposals).where(eq(budgetProposals.year, year));
    if (count > 0) return { ...result, changed: false };
  }
  await db.transaction(async (tx) => {
    await tx.delete(budgetProposals).where(eq(budgetProposals.year, year));
    for (let i = 0; i < proposals.length; i += CHUNK) {
      await tx.insert(budgetProposals).values(proposals.slice(i, i + CHUNK).map(({ votes: _votes, ...p }) => p));
    }
    for (let i = 0; i < votes.length; i += CHUNK) await tx.insert(budgetVotes).values(votes.slice(i, i + CHUNK));
    await tx
      .insert(budgetSources)
      .values({ year, url, hash, syncedAt: new Date() })
      .onConflictDoUpdate({ target: budgetSources.year, set: { url, hash, syncedAt: new Date() } });
  });
  return { ...result, changed: true };
};

/** How long to wait before reading the dataset page again when it doesn't list a folder we asked for. */
export const MISSING_FOLDER_DELAYS_MS: readonly number[] = [60_000, 180_000];

/**
 * Syncs every Budget in these legislatures' folders (the current one by default). parlamento.pt
 * sometimes serves the dataset page without the current legislature's folder for a while, so a
 * missing folder is looked for again; if none of the folders asked for shows up, it throws
 * SourceUnavailableError (an outage, which the job skips) rather than reporting an empty run.
 */
export const syncBudget = async (
  db: Db,
  {
    legislatures,
    fetchFn = fetch,
    timeoutMs = 120_000,
    retryDelaysMs = RETRY_DELAYS_MS,
    missingFolderDelaysMs = MISSING_FOLDER_DELAYS_MS,
    sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  }: {
    legislatures: string[] | "all"; fetchFn?: typeof fetch; timeoutMs?: number; retryDelaysMs?: readonly number[];
    missingFolderDelaysMs?: readonly number[]; sleep?: (ms: number) => Promise<void>;
  },
) => {
  // Tried again on a timeout or a 5xx: one slow answer from parlamento.pt shouldn't fail the run.
  const options = { fetchFn, timeoutMs, delaysMs: retryDelaysMs, onRetry: (error: unknown, wait: number) => console.warn(`${error instanceof Error ? error.message : String(error)}; trying again in ${wait / 1000} s`) };
  const get = (url: string) => fetchText(url, options);
  // The proposal files as received, for the import log's hash (the text drops a byte order mark).
  const getBytes = (url: string) => fetchWithRetry(url, async (r) => new Uint8Array(await r.arrayBuffer()), options);
  let page = await get(BUDGET_DATASET_PAGE);
  if (legislatures !== "all") {
    for (const wait of missingFolderDelaysMs) {
      const missing = legislatures.filter((l) => !findFolderLink(page, l));
      if (missing.length === 0) break;
      console.warn(`No ${missing.join(", ")} folder on the Budget dataset page; trying again in ${Math.round(wait / 1000)} s`);
      await sleep(wait);
      page = await get(BUDGET_DATASET_PAGE);
    }
    if (legislatures.every((l) => !findFolderLink(page, l))) {
      throw new SourceUnavailableError(`No ${legislatures.join(", ")} folder on the Budget dataset page`);
    }
  }
  const wanted = legislatures === "all" ? findLegislatures(page) : legislatures;
  const results: BudgetSyncResult[] = [];
  const warnings: string[] = [];
  const unavailable: string[] = [];
  const failed: string[] = [];
  /** A folder or file parlamento.pt couldn't serve, even after retries (5xx, timeouts): their outage. */
  const outOfReach = (what: string, error: unknown) => {
    const message = `${what}: ${error instanceof Error ? error.message : String(error)}`;
    (isSourceOutage(error) ? unavailable : warnings).push(message);
  };
  for (const legislature of wanted) {
    const folder = findFolderLink(page, legislature);
    if (!folder) {
      warnings.push(`No ${legislature} folder on the Budget dataset page`);
      continue;
    }
    let files: ReturnType<typeof findProposalFiles>;
    try {
      files = findProposalFiles(await get(folder));
    } catch (error) {
      outOfReach(`${legislature} folder`, error);
      continue;
    }
    for (const file of files) {
      try {
        const raw = await getBytes(file.url);
        // Decoded as response.text() would (UTF-8, without the byte order mark): budget_sources' hash is of this text.
        const text = new TextDecoder().decode(raw);
        // app.parlamento.pt answers a file it can't serve with a web page (a redirect to its NotFound.html).
        if (/^\s*</.test(text)) {
          unavailable.push(`OE${file.year}: ${file.url} answered with a web page, not the file`);
          continue;
        }
        try {
          results.push(await storeBudgetYear(db, file.year, file.url, text, raw));
        } catch (error) {
          // Our side (the database, a file we can't read): the run must fail, even if another year was stored.
          failed.push(`OE${file.year}: ${error instanceof Error ? error.message : String(error)}`);
        }
      } catch (error) {
        outOfReach(`OE${file.year}`, error);
      }
    }
  }
  // Nothing could be read and all of it was their side (a 5xx folder or file after retries, or files
  // answered with a web page): parlamento.pt is down, not our import. The run is skipped, not failed.
  if (results.length === 0 && warnings.length === 0 && unavailable.length > 0) throw new SourceUnavailableError(unavailable.join("; "));
  warnings.push(...unavailable);
  return { results, warnings, failed };
};
