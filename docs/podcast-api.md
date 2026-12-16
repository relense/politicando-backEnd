# Podcast API

Our podcast's newest episode, for the home page's play bar, with no deploy per episode. The
ingest (every 15 minutes) reads Spotify's public player page for the show and stores the newest episode;
a new one shows here within the hour after it goes live on Spotify (episodes come out around
11:30 UTC, so expect them by about 12:05).

## `GET /api/v2/podcast/latest` (what the home page uses)

```json
{
  "title": "18 nov. · Orçamento chega às votações, Chega afasta-se do PS e Seguro pede pacto para a Saúde",
  "publishedAt": "2026-11-18T11:28:00.000Z",
  "durationSeconds": 409,
  "episodeNumber": null,
  "imageUrl": "https://i.scdn.co/image/ab6765630000ba8a6eb383b7fa7b539fde8ab893",
  "spotifyUrl": "https://open.spotify.com/episode/3SdtZYRNI9rFCjBRxnnkFJ",
  "aiGenerated": true,       // new: the script is written by an AI model
  "syntheticVoice": true,    // new: the narration is a synthetic voice
  "humanReviewed": false     // new: no review step for now
}
```

- **AI disclosure (new):** every episode, here and in `GET /api/v2/podcast`, carries
  `aiGenerated`, `syntheticVoice` and `humanReviewed`. Show a label next to the play bar and on
  the episode list, e.g. "Guião gerado por IA, voz sintética". They're the same for every episode
  (set in `src/modules/podcast/routes.ts`, `EPISODE_PRODUCTION`).
- 404 (`not_found`) until the first episode is read.
- The source is Spotify's show page, not an RSS feed (we don't have the show's feed), so
  `spotifyUrl` is always the exact episode, and `episodeNumber` is `null`: Spotify doesn't
  number episodes.
- `imageUrl` is our CDN copy (`cdn.politicando.pt`), or Spotify's (`i.scdn.co`) for a day or so
  after a new episode, until it's copied. Allow both hosts (`docs/cdn.md`).
- Public, with the normal rate limit.

## `GET /api/v2/podcast`

The same episodes as a list, with the player addresses. Query: `limit` (1–50, default 10), how many episodes to list.

**Search (new):** `q` (2–200 characters) filters `episodes` to those whose title has the
words, across **every** episode we have, not only the latest 50. Portuguese stemming, or every
word ignoring case and accents, as in `GET /initiatives`. `latest` is still the newest episode
(the play bar doesn't change with a search). For example, `GET /podcast?q=orcamento&limit=5`:

```json
{
  "show": { "url": "https://open.spotify.com/show/6qMcWa60jvf3CqsSZtzPtT", "embedUrl": "https://open.spotify.com/embed/show/6qMcWa60jvf3CqsSZtzPtT" },
  "latest": { "id": "5kQ…", "title": "10 dez. · …", "...": "the newest episode, as always" },
  "episodes": [
    {
      "id": "3SdtZYRNI9rFCjBRxnnkFJ",
      "title": "18 nov. · Orçamento chega às votações, Chega afasta-se do PS e Seguro pede pacto para a Saúde",
      "publishedAt": "2026-11-18T11:28:00.000Z",
      "durationSeconds": 409,
      "imageUrl": "https://i.scdn.co/image/ab6765630000ba8a6eb383b7fa7b539fde8ab893",
      "url": "https://open.spotify.com/episode/3SdtZYRNI9rFCjBRxnnkFJ",
      "embedUrl": "https://open.spotify.com/embed/episode/3SdtZYRNI9rFCjBRxnnkFJ",
      "aiGenerated": true,
      "syntheticVoice": true,
      "humanReviewed": false
    }
  ]
}
```

Without `q`, the response is as below.

```json
{
  "show": {
    "url": "https://open.spotify.com/show/6qMcWa60jvf3CqsSZtzPtT",
    "embedUrl": "https://open.spotify.com/embed/show/6qMcWa60jvf3CqsSZtzPtT"
  },
  "latest": {
    "id": "3SdtZYRNI9rFCjBRxnnkFJ",
    "title": "18 nov. · Orçamento chega às votações, Chega afasta-se do PS e Seguro pede pacto para a Saúde",
    "publishedAt": "2026-11-18T11:28:00.000Z",
    "durationSeconds": 409,
    "imageUrl": "https://i.scdn.co/image/ab6765630000ba8a6eb383b7fa7b539fde8ab893",
    "url": "https://open.spotify.com/episode/3SdtZYRNI9rFCjBRxnnkFJ",
    "embedUrl": "https://open.spotify.com/embed/episode/3SdtZYRNI9rFCjBRxnnkFJ"
  },
  "episodes": [ /* newest first, latest included, same shape */ ]
}
```

- `latest` is `null` until the first episode is read (right after a fresh deploy, until the
  next ingest run). Fall back to today's box: the show's "Abrir no Spotify" link.
- `title` is as on Spotify, date prefix included ("18 nov. · …").
- `durationSeconds` can be `null`; show "7 min" (rounded) when present.
- `imageUrl` is the 640px cover on Spotify's image server. Loading it sends the reader's IP to
  Spotify but sets no cookies; to avoid even that, serve it through our own domain (as with
  the deputies' photos in `app/fotos`).
- `episodes` holds only those seen since we started reading (2026-11-18); older ones aren't
  backfilled.

## The play bar

1. On load, show the bar from this response: cover, title, date, duration and a ▶ button.
   Nothing from Spotify loads yet, so no consent is needed.
2. On ▶, swap in the iframe with `latest.embedUrl` (Spotify's compact player on that episode,
   height 152). It sets Spotify's cookies, so it loads only after the reader's click, or right
   away if they chose "Carregar sempre", as today.
3. Keep "Abrir no Spotify" pointing at `latest.url` (or `show.url`).

The page is cached by the frontend; an hourly revalidation matches how often this changes.

## Episode pages: `GET /api/v2/podcast/episodes` and `GET /api/v2/podcast/episodes/:slug`

Our own feed's episodes (below), for the site's pages **`/podcast`** (the list) and
**`/podcast/[slug]`** (one episode). Each `<item>` of the feed links to its page, and podcast apps
show that link. A new episode is here the moment Studio publishes it; scheduled ones only once
they're out. Public, `Cache-Control: public, max-age=60`; publishing revalidates the `podcast` tag.

`GET /api/v2/podcast/episodes?page=1&limit=20` (limit 1–100):

```jsonc
{
  "feedUrl": "https://api.politicando.pt/podcast.xml",   // for a «Subscrever (RSS)» link
  "items": [
    {
      "slug": "2026-12-14-bruno-nunes-sai-do-chega",       // never changes, even if the title does
      "url": "https://www.politicando.pt/podcast/2026-12-14-bruno-nunes-sai-do-chega",  // canonical
      "title": "14 dez. · Bruno Nunes sai do Chega, …",
      "summary": "Plain text, up to ~300 characters…",
      "publishedAt": "2026-12-14T07:30:01.000Z",
      "durationSeconds": 312,
      "episodeNumber": 19,                                 // or null
      "imageUrl": "https://cdn.politicando.pt/podcast/cover-….jpg",  // its own cover, else the show's
      "audioUrl": "https://cdn.politicando.pt/podcast/episodes/….mp3", // for <audio>; seeking works
      "audioBytes": 4012345,
      "parties": [{ "slug": "chega", "acronym": "CH", "name": "CHEGA" }],  // name as on GET /parties; [] when none
      "topics": [{ "slug": "educacao", "label": "Educação" }],  // same slugs as on initiatives; [] when none
      "chapters": [{ "start": 0, "title": "Abertura" }, { "start": 70, "title": "Reações à reforma da Educação" }],  // seconds; [] when none
      "spotifyUrl": "https://open.spotify.com/episode/…",       // null until Spotify has it (usually within the hour)
      "aiGenerated": true, "syntheticVoice": true, "humanReviewed": false
    }
  ],
  "total": 19, "page": 1, "limit": 20
}
```

`GET /api/v2/podcast/episodes/:slug`: the same fields, plus

- `descriptionHtml`: the show notes with links to the sources. HTML: sanitize it before
  rendering (`p`, `a`, `ul`, `ol`, `li`, `strong`, `em`, `br`).
- `previous` / `next`: `{ slug, title } | null`, the episodes before and after.
- `scriptHtml`: the script as read, same tags as `descriptionHtml`; `null` when there's none
  («Ler o guião do episódio»).
- `related`: `{ kind: "editorial", slug, title, excerpt, readingMinutes } | null`, a blog post
  about the episode's main story («Ler mais»); only once that post is published.

Parties, topics, chapters, the script and the related post come from Studio when it publishes
(`docs/publish-api.md`); episodes published without them have `[]` / `null`. `spotifyUrl` is
matched automatically: Spotify's copy is the episode it lists closest in time (within 6 hours).
`GET /api/v2/podcast/latest` (the play bar) also has `slug`: the newest episode's page here, or
`null` if it isn't in our feed.
- 404 `not_found` for an unknown slug or an episode not out yet.

The slug is the day it came out (Lisbon) and the title's words, without the title's own date
prefix; a second episode with the same day and title gets `-2`. Set once when published.

## Our own feed: `GET https://api.politicando.pt/podcast.xml`

RSS 2.0 with Apple's (`itunes:`) and Podcasting 2.0's (`podcast:`) tags, for podcast apps, not
for the website: the site keeps reading `GET /api/v2/podcast`. Episodes come from Studio
(`docs/publish-api.md`, "The podcast feed"); the show's details match the anchor.fm feed
(`src/podcast/feed.ts`). The mp3s are on the CDN, which answers byte ranges, as Apple requires.
The show's `<podcast:guid>` is `79342f0f-c701-5369-bcd0-4773e620dfca`: fixed forever, never
regenerate it.
