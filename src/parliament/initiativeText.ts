import { and, desc, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { initiatives } from "../db/schema.js";
import type { PoliteClient } from "../ingestion/politeClient.js";
import { SourceUnavailableError } from "../ingestion/retry.js";

/*
 * Links to an initiative on parlamento.pt. Its page is addressed by the parliament's ID (IniId,
 * our id) in every legislature. The open data used to link the text (IniLinkTexto) and no longer
 * does, so the text's PDF is read from the page's attachments ("Anexos"), where it is labelled
 * "Texto" or "Texto da iniciativa".
 */

export const initiativePageUrl = (id: number) =>
  `https://www.parlamento.pt/ActividadeParlamentar/Paginas/DetalheIniciativa.aspx?BID=${id}`;

/**
 * A page that had no text is read again after this long: weekly while the initiative is recent
 * (its text usually comes within days), monthly after that. Few requests to parlamento.pt: its
 * firewall turned our server away after mornings of reading hundreds of these pages.
 */
const RECHECK_DAYS = 7;
const RECHECK_OLD_DAYS = 30;
const RECENT_DAYS = 60;
/** Pages read per run, newest first. At the client's 5 s per request on parlamento.pt, about 8 minutes. */
const DEFAULT_LIMIT = 100;
/** Failures in a row that mean the site is down rather than one page being broken. */
const MAX_FAILURES_IN_A_ROW = 3;

const TEXT_LABEL = /^texto( da iniciativa| inicial)?$/;

const decodeAmp = (href: string) => href.replace(/&amp;/g, "&");

const officialUrl = (href: string) => {
  try {
    const url = new URL(decodeAmp(href), "https://www.parlamento.pt");
    if (url.hostname !== "parlamento.pt" && !url.hostname.endsWith(".parlamento.pt")) return null;
    url.protocol = "https:";
    return url.toString();
  } catch {
    return null;
  }
};

/** The PDF (else the Word file) of the initiative's text, from its page; null when the page has none. */
export const initiativeTextUrl = (html: string): string | null => {
  const attachment = /ucLinkAnexo_lblDocumentoTitulo"[^>]*>([^<]*)<\/span>((?:\s*<a\b[^>]*>[^<]*<\/a>)*)/g;
  for (const [, label, links] of html.matchAll(attachment)) {
    if (!TEXT_LABEL.test(label!.replace(/\s+/g, " ").trim().toLowerCase())) continue;
    const hrefOf = (kind: string) => links!.match(new RegExp(`hplDocumento${kind}"[^>]*href="([^"]+)"`))?.[1];
    const href = hrefOf("PDF") ?? hrefOf("DOC");
    const url = href ? officialUrl(href) : null;
    if (url) return url;
  }
  // Older pages link the text as the initiative's main document instead.
  const main = html.match(/ucLinkDocumento_hplDocumento\w*"[^>]*href="([^"]+)"/)?.[1];
  return main ? officialUrl(main) : null;
};

/** Reads the pages of initiatives without a text link, newest first, and stores what they link. Safe to run twice. */
export const fillInitiativeTexts = async (
  db: Db,
  client: Pick<PoliteClient, "get">,
  { limit = DEFAULT_LIMIT, now = new Date() }: { limit?: number; now?: Date } = {},
) => {
  const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const recentSince = daysAgo(RECENT_DAYS).toISOString().slice(0, 10);
  const due = await db
    .select({ id: initiatives.id })
    .from(initiatives)
    .where(
      and(
        isNull(initiatives.textUrl),
        or(
          isNull(initiatives.textCheckedAt),
          and(gte(initiatives.submittedAt, recentSince), lt(initiatives.textCheckedAt, daysAgo(RECHECK_DAYS))),
          lt(initiatives.textCheckedAt, daysAgo(RECHECK_OLD_DAYS)),
        ),
      ),
    )
    .orderBy(sql`${initiatives.submittedAt} desc nulls last`, desc(initiatives.id))
    .limit(limit);

  let checked = 0;
  let found = 0;
  let failuresInARow = 0;
  for (const { id } of due) {
    const page = await client.get(initiativePageUrl(id));
    if (page.status === "blocked" && page.reason === "robots.txt") {
      throw new Error("parlamento.pt's robots.txt now disallows initiative pages: stop reading them");
    }
    // Refused (parlamento.pt's firewall at times turns our server away, robots.txt included): an
    // outage like a 503, not a page read without a text, or every initiative would be marked checked.
    const refused = page.status === "blocked" && /^(robots\.txt answered )?HTTP 40[13]$/.test(page.reason);
    if (page.status === "unavailable" || refused) {
      failuresInARow += 1;
      if (failuresInARow >= MAX_FAILURES_IN_A_ROW) {
        throw new SourceUnavailableError(`parlamento.pt is unavailable: ${page.reason} (${checked} pages read, ${found} texts found)`);
      }
      continue;
    }
    failuresInARow = 0;
    // A page the site refuses (a 404) counts as read without a text, and is tried again later.
    const textUrl = page.status === "ok" ? initiativeTextUrl(page.body) : null;
    await db.update(initiatives).set({ textUrl, textCheckedAt: now }).where(eq(initiatives.id, id));
    checked += 1;
    if (textUrl) found += 1;
  }
  return { due: due.length, checked, found };
};
