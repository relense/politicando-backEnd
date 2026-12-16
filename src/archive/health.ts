import type { FetchResult } from "../ingestion/politeClient.js";

/*
 * Whether a link still works (docs/archive.md): ok, broken (gone, or sent to the outlet's home
 * page), redirected (to another article: finalUrl), or unknown (a timeout, bot blocking, a server
 * error: we can't tell, so it never counts as broken).
 */

export type LinkStatus = "ok" | "broken" | "redirected" | "unknown";
export type Health = { status: LinkStatus; finalUrl: string | null; error: string | null };

/** The same page, give or take http → https, "www." and a trailing slash. */
const samePage = (a: URL, b: URL) =>
  a.hostname.replace(/^www\./, "") === b.hostname.replace(/^www\./, "") &&
  a.pathname.replace(/\/+$/, "") === b.pathname.replace(/\/+$/, "") &&
  a.search === b.search;

/** A site's front page or a section's: where outlets send links to articles they took down. */
const isHomePage = (url: URL) => url.pathname.split("/").filter(Boolean).length <= 1 && url.search === "";

export const healthOf = (url: string, result: FetchResult<{ status: "ok"; url: string }>): Health => {
  if (result.status === "ok") {
    const from = new URL(url);
    const to = new URL(result.url);
    if (samePage(from, to)) return { status: "ok", finalUrl: null, error: null };
    if (isHomePage(to) && !isHomePage(from)) return { status: "broken", finalUrl: result.url, error: "redirected to the home page" };
    return { status: "redirected", finalUrl: result.url, error: null };
  }
  if (/^HTTP 4(04|10)$/.test(result.reason)) return { status: "broken", finalUrl: null, error: result.reason };
  // The domain is gone.
  if (/ENOTFOUND/.test(result.reason)) return { status: "broken", finalUrl: null, error: "DNS: no such domain" };
  return { status: "unknown", finalUrl: null, error: result.reason.slice(0, 200) };
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** Recent links more often: that's when outlets edit, move or take articles down. */
export const nextCheckAt = (firstSeenAt: Date, now: Date) => {
  const age = now.getTime() - firstSeenAt.getTime();
  const every = age < 30 * DAY_MS ? 3 : age < 365 * DAY_MS ? 7 : 30;
  return new Date(now.getTime() + every * DAY_MS);
};
