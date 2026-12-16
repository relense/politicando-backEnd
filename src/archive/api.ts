import { type SQL, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { linkArchives } from "../db/schema.js";
import { normalizeUrl } from "./links.js";

/*
 * How a link's archived copies and health reach readers (docs/archive.md): an `archive` object
 * next to the link, null until there's a copy or a check to show.
 */

export const archiveSchema = z
  .object({
    status: z
      .enum(["ok", "broken", "redirected", "unknown"])
      .describe('From our weekly check of the original: "broken" (gone, or sent to the home page), "redirected" (moved), "unknown" (not checked yet, or the site blocks checks)'),
    arquivoPt: z.string().nullable().describe("Its copy on Arquivo.pt, closest to when we first showed it"),
    wayback: z.string().nullable().describe("Its copy on the Internet Archive's Wayback Machine"),
    archivedAt: z.string().nullable().describe("When the earliest of those copies was made"),
    checkedAt: z.string().nullable().describe("When we last checked the original"),
  })
  .describe("Web archive copies of the link, and whether the original still works; null until there's one or the other");
export type Archive = z.infer<typeof archiveSchema>;

/** The archive object from a link_archives row in a query (`la` names the row). */
const archiveJson = (la: SQL) => sql`case when ${la}.wayback_url is not null or ${la}.arquivo_pt_url is not null or ${la}.last_checked_at is not null
  then json_build_object(
    'status', ${la}.status,
    'arquivoPt', ${la}.arquivo_pt_url,
    'wayback', ${la}.wayback_url,
    'archivedAt', to_char(least(${la}.wayback_at, ${la}.arquivo_pt_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'checkedAt', to_char(${la}.last_checked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  ) end`;

/** A news item's archive, as a column of a select from articles. */
export const articleArchiveSql = sql<Archive | null>`(select ${archiveJson(sql`la`)} from link_archives la where la.id = articles.link_id)`;

/** Archives of links as written (e.g. in an article's text), keyed by the link as written. */
export const archivesOf = async (db: Db, links: string[]): Promise<Record<string, Archive>> => {
  const normalized = new Map(links.flatMap((link) => {
    const url = normalizeUrl(link);
    return url ? [[link, url] as const] : [];
  }));
  if (normalized.size === 0) return {};
  const rows = await db
    .select({ url: linkArchives.url, archive: sql<Archive | null>`${archiveJson(sql`link_archives`)}` })
    .from(linkArchives)
    .where(inArray(linkArchives.url, [...new Set(normalized.values())]));
  const byUrl = new Map(rows.flatMap((r) => (r.archive ? [[r.url, r.archive] as const] : [])));
  const out: Record<string, Archive> = {};
  for (const [link, url] of normalized) {
    const archive = byUrl.get(url);
    if (archive) out[link] = archive;
  }
  return out;
};
