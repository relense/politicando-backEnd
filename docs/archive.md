# Web archive copies of every link we show

Politicando cites news and official sources everywhere. Links rot: articles get edited, move,
go behind a paywall or disappear. So every outside link the site shows gets a dated public copy
in a web archive, and a regular check of whether the original still works.

## What's covered

- **News items** (`articles`): the feed, stories, and party, deputy, Government, President and
  local officials' pages. Hidden items are left out.
- **Our own articles** (`editorial_posts`, published): their `sources` and every link in their
  text. Re-read on every run, so an edit's new links are picked up within the hour.
- Official sources (parlamento.pt, dre.pt, portugal.gov.pt…) like any other link. Our own
  domains (`*.politicando.pt`) are skipped.

One record per page (`link_archives`): the URL without its fragment and without tracking
parameters (`utm_*`, `fbclid`, `gclid`… see `src/archive/links.ts`). Two feeds' copies of the
same article share it.

## How (the `politicando-archive` cron, hourly)

Each run does a bounded amount of each step (`src/archive/run.ts`), newest links first, so the
backfill of old news spreads itself over days:

1. **Collect** up to 5,000 news items not recorded yet, and every published article's links.
2. **Wayback Machine** (up to 60 links): its index (CDX) for a copy within 30 days of when we
   first showed the link. If there's none and archive.org keys are set, **Save Page Now 2**
   makes one (`if_not_archived_within=30d`: a recent copy is reused, never a duplicate), and the
   job is polled every few minutes, given up after 45.
3. **Arquivo.pt** (up to 60): its index only. Arquivo.pt has no capture API for programs (its
   «ArchivePageNow» is a form for people, which we don't automate), but it crawls Portuguese
   news by itself, with some lag. Looked up again after 1 h, 1 day, 3, 7, 30 and 90 days, then
   given up.
4. **Link check** (up to 300): through the polite client (PoliticandoBot user agent, robots.txt,
   one request at a time per site), without reading the page.
   - `ok`: it answers 2xx at the same address (http→https, `www.` and a trailing slash aside).
   - `redirected`: it moved to another article (`finalUrl`).
   - `broken`: 404 or 410, the domain no longer exists, or it now sends readers to the home page or a section.
   - `unknown`: a timeout, 403 or robots.txt (bot blocking), or a server error. It never turns
     a link `broken`: what was known before stands. Never checked yet is `unknown` too.
   Checked again every 3 days in its first month, weekly in its first year, monthly after.

**Rate limits:** a 429, a 5xx or a timeout from an archive stops all requests to it for the rest
of the run; the links stay queued as they were. Any other failure (a site that refuses archivers,
a paywall error) is noted in `last_error` and tried again on the 1 h / 1 day / … schedule. Only
public URLs are sent, nothing else.

**Keys:** `ARCHIVE_ORG_ACCESS_KEY` and `ARCHIVE_ORG_SECRET_KEY` (archive.org → account →
S3 API keys; see https://archive.org/account/s3.php). Without them, Wayback copies are only
looked up. They're never logged.

**Progress:** each run logs `{ progress: { links, wayback, arquivo, checked, broken, unlinked } }`;
`unlinked` is the news items the backfill hasn't reached yet.

## The API

### News items: `archive` next to `url`

Everywhere a news item appears (`GET /articles`, `/articles/:id`, people's and parties' pages),
and on each of a story's `sources[]` (`GET /stories`, `/stories/:id`: the feed's «Ler no …» links
and «Como cada um contou»):

```json
{
  "url": "https://www.publico.pt/2026/12/16/politica/noticia/…",
  "archive": {
    "status": "ok",
    "arquivoPt": "https://arquivo.pt/wayback/20261216100200/https://www.publico.pt/…",
    "wayback": "https://web.archive.org/web/20261216100200/https://www.publico.pt/…",
    "archivedAt": "2026-12-16T10:02:00Z",
    "checkedAt": "2026-12-16T12:00:00Z"
  }
}
```

- `archive` is **null** until there's a copy or a check. Ignore it then.
- `arquivoPt` / `wayback`: null when that archive has no copy (yet).
- `archivedAt`: the earliest of the two copies.
- `status`: see the check above. Show the original link as usual; for `broken` (and
  `redirected`, if you like), point to the copies instead, e.g. «Notícia indisponível — ver cópia
  arquivada».

### Our articles: `links` on `GET /editorial/:slug`

A map from each outside link **exactly as written** (in `sources[].url` or in the Markdown) to
its `archive` object. Links without a copy or a check yet are left out:

```json
{ "links": { "https://expresso.pt/o": { "status": "ok", "arquivoPt": null, "wayback": "https://web.archive.org/web/…", "archivedAt": "…", "checkedAt": "…" } } }
```

Look each link up as you render it (sources list and inline links alike).
