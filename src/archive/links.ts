/*
 * Which links we archive, and under what address: one record per page, whatever tracking
 * parameters or fragment the link carried (docs/archive.md).
 */

/** Click and campaign tracking, never part of what the page is. */
const TRACKING = /^(?:utm_.+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|yclid|igshid|mc_cid|mc_eid|_ga|_gl|ocid|cmpid|ref_src|ref_url|xtor|at_medium|at_campaign)$/i;

/** Our own sites: nothing to archive there. */
const isOwnHost = (host: string) => host === "politicando.pt" || host.endsWith(".politicando.pt");

/**
 * The link as we keep it: http(s) only, no fragment, no tracking parameters, the rest as it was.
 * Null for anything we don't archive (not a web address, or one of our own).
 */
export const normalizeUrl = (raw: string): string | null => {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (isOwnHost(url.hostname)) return null;
  url.hash = "";
  const tracking = [...url.searchParams.keys()].filter((key) => TRACKING.test(key));
  // Only rewritten when something goes: re-encoding the query could change what the site reads.
  if (tracking.length > 0) {
    for (const key of tracking) url.searchParams.delete(key);
    if ([...url.searchParams.keys()].length === 0) url.search = "";
  }
  return url.toString();
};

/** Links in Markdown, as written: [text](url "title") and <url>. */
export const linksInMarkdown = (markdown: string): string[] => {
  const found: string[] = [];
  for (const match of markdown.matchAll(/\]\(\s*<?(https?:\/\/[^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) found.push(match[1]!);
  for (const match of markdown.matchAll(/<(https?:\/\/[^>\s]+)>/g)) found.push(match[1]!);
  return [...new Set(found)];
};

/** Every outside link an article of ours shows: its sources and the links in its text. */
export const linksOfPost = (post: { body: string; sources: { url: string }[] }) =>
  [...new Set([...post.sources.map((s) => s.url), ...linksInMarkdown(post.body)])];
