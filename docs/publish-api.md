# Publishing blog posts by API key

For our own tools (e.g. a local project that writes and publishes articles): one HTTP call puts
a post live on politicando.pt. No login; an API key instead.

## Setup (once)

1. Make a key: `openssl rand -hex 32`.
2. In Render → `politicando-api` → Environment, set `PUBLISH_API_KEYS` to it. Separate several
   keys with commas (one per tool or person, so one can be revoked alone). Without any key, the
   routes don't exist (404).
3. Put the same key in the other project's secrets. Never in a repository or a browser.

## `POST https://api.politicando.pt/api/v2/publish`

Headers: `Authorization: Bearer <key>`, `Content-Type: application/json`.

```json
{
  "markdown": "---\nslug: partidos-nas-noticias\nkind: article\ntitle: \"…\"\nsubtitle: \"…\"\ntags: [partidos, dados]\ncover: https://…/capa.jpg\nfeatured: true\n---\n\nTodos os dias, …",
  "draft": false,
  "author": "Redação Politicando",
  "sources": [{ "outlet": "Público", "title": "PS aprova o Orçamento", "url": "https://www.publico.pt/…" }],
  "aiGenerated": true,
  "humanReviewed": false
}
```

- `markdown`: the whole `article.md`, the front matter included. Required keys are `slug` and
  `title`; also `subtitle`, `kind` (`article`, `opinion`, `podcast`, `interview`, `video`),
  `tags`, `cover` (an https image URL), `media_url` (Spotify, YouTube…) and `featured`.
- `draft` (default `false`): store without publishing. A draft never touches a post that's
  live: for a published slug it answers **409 `already_published`** (unpublish first, or
  publish the change).
- `author` (default "Redação Politicando"): the byline.
- `sources` (new, optional, up to 50): the outlet reports the post relies on, `{ outlet, title,
  url }` (http/https only). Without it, the links in the body to outlets we follow are used.
- `aiGenerated` (new, optional): written by an AI model. Default: the front matter's
  `ai_generated`, else **true**, since posts through this API come from the studio.
- `humanReviewed` (new, optional): a person checked it before publication; `reviewedAt` is set
  then (or from the front matter's `reviewed_at`). Default: the front matter's `human_reviewed`,
  else false. Changing only these flags or `sources` counts as a change.

The answer:

```json
{ "slug": "partidos-nas-noticias", "status": "published", "created": true, "changed": true,
  "url": "https://www.politicando.pt/editorial/partidos-nas-noticias" }
```

- **Matched by `slug`.** A new slug creates the post. An existing one gets the new text and
  keeps its first publication date. Sending the same file twice changes nothing
  (`changed: false`), so retries are safe.
- **`featured: true`** makes it the blog's highlighted post (the newest featured one is the
  highlight); `featured: false` takes it off; leaving it out keeps what it was.
- **Errors:** 401 `invalid_key` (checked first, before the body is read: every `/publish` route);
  400 `invalid_article` (no slug or title, a bad cover URL…); 413 `payload_too_large` past about
  850 KB (the body takes 200,000 characters of any script); 429 past 30 calls a minute.
- Every `/publish` response is `Cache-Control: private, no-store`.
- New posts reach search engines at the next ingest, within 15 minutes (IndexNow).

```sh
curl -X POST https://api.politicando.pt/api/v2/publish \
  -H "Authorization: Bearer $PUBLISH_API_KEY" -H "Content-Type: application/json" \
  -d "$(jq -Rs '{markdown: .}' article.md)"
```

From this repo there's also `npm run editorial:publish -- article.md [--draft]` (it reads
`PUBLISH_API_KEY` from `.env`).

## `POST /api/v2/publish/image`: a cover image

Same header. Send a PNG or JPG up to 2 MB, either as the request body (`Content-Type:
image/png` or `image/jpeg`) or as one multipart file:

```sh
curl -X POST https://api.politicando.pt/api/v2/publish/image \
  -H "Authorization: Bearer $PUBLISH_API_KEY" -H "Content-Type: image/png" --data-binary @capa.png
```

- 200 `{ "url": "https://cdn.politicando.pt/media/<sha256>.png", "created": true }`. Put the
  `url` in the article's `cover:` field. If the CDN is down at that moment, the URL is
  `https://api.politicando.pt/media/<sha256>.png` instead: it works too, and redirects to the
  CDN once the image is copied there (every deploy copies what's missing).
- **The same file always gets the same URL** (it's named by its content), so uploading it again
  just answers `created: false`.
- The URL is permanent and public, served with a year-long cache.
- Errors: 401 `invalid_key`; 400 `invalid_image` (not a PNG or JPG, judged by its bytes); 413
  `too_large`; 429 past 30 a minute.

## `POST /api/v2/publish/video`: a social video (kept 2 days)

Same header. For Studio's posts on Instagram and Facebook, which download the video from a
public address when it's published. The video goes straight to the CDN; the API never sees it.

1. Ask for an upload address, with the video's type (`video/mp4` or `video/quicktime`):

   ```sh
   curl -X POST https://api.politicando.pt/api/v2/publish/video \
     -H "Authorization: Bearer $PUBLISH_API_KEY" -H "Content-Type: application/json" \
     -d '{"contentType":"video/mp4"}'
   ```

   200 `{ "uploadUrl": "https://….r2.cloudflarestorage.com/…", "url": "https://cdn.politicando.pt/tmp/videos/<uuid>.mp4", "uploadBefore": "…", "deleteAfter": "…" }`

2. PUT the file to `uploadUrl` within an hour, as the raw body, with the same Content-Type:

   ```sh
   curl -X PUT "$UPLOAD_URL" -H "Content-Type: video/mp4" --data-binary @reel.mp4
   ```

3. Give `url` to Meta. It's public until `deleteAfter` (the bucket deletes everything in `tmp/`
   2 days after upload), so publish within that time. It's not an archive: keep your own copy.

- Up to 5 GB per file (R2's limit for one PUT).
- Errors: 401 `invalid_key`; 400 for another type; 503 `storage_unavailable` when the API has no
  R2 settings; 429 past 30 a minute.

## The podcast feed

Same header. Our own feed, **`https://api.politicando.pt/podcast.xml`**, for every podcast app
(Apple, Spotify, YouTube Music, Pocket Casts…). Its address never changes. Each mp3 goes straight
to the CDN under `podcast/` and is kept for good.

1. `POST /api/v2/publish/podcast/upload` with `{"contentType":"audio/mpeg"}` returns
   `{ uploadUrl, url, uploadBefore }`.
2. PUT the mp3 to `uploadUrl` within an hour, as the raw body:
   `curl -X PUT "$UPLOAD_URL" -H "Content-Type: audio/mpeg" --data-binary @episodio.mp3`
3. `POST /api/v2/publish/podcast` with the episode:

   ```jsonc
   {
     "audioUrl": "https://cdn.politicando.pt/podcast/episodes/<uuid>.mp3",   // the url from step 1
     "title": "Bruno Nunes sai do Chega, Educação em debate…",
     "description": "<p>…</p><p>Fontes: <a href=\"…\">…</a></p>",           // HTML allowed
     "durationSeconds": 312,
     "episodeNumber": 19,                                                   // optional
     "guid": "7b08ddad-…",            // optional: keep the old feed's when importing; new episodes get one
     "publishedAt": "2026-12-14T07:30:01Z",   // optional: default now; a future date holds it back until then
     "imageUrl": "https://…",         // optional: the episode's own square cover
     "parties": ["chega", "ps"],      // optional: slugs as on GET /parties, in the order to show
     "topics": ["educacao"],          // optional: topic slugs as on initiatives (habitacao, saude, …)
     "chapters": [{ "start": 0, "title": "Abertura" }, { "start": 70, "title": "Reações à reforma da Educação" }],
                                      // optional: seconds, in order, the first at 0, each before the end
     "scriptHtml": "<p>…</p>",        // optional: the script as read (p, a, ul, ol, li, strong, em, br)
     "relatedPostSlug": "bruno-nunes-deixa-o-chega"  // optional: a blog post (POST /publish/post) about the main story
   }
   ```

   Answers `{ created, feedUrl, pageUrl, episode }`; `pageUrl` is the episode's page on the
   site (`www.politicando.pt/podcast/<slug>`), linked from the feed, and never changes. The same `guid` again updates the episode (fix a
   title, a description); podcast apps keep it as the same episode. The mp3's size for the feed is
   read from the CDN, so it's always exact.

- `GET /api/v2/publish/podcast`: every episode, newest first (scheduled ones too), to check an import.
- `DELETE /api/v2/publish/podcast/:guid`: takes an episode out of the feed (the mp3 stays).
- **Publishing the same `guid` again replaces every field**: send the whole episode each time
  (left out = empty). To add chips or chapters to the imported episodes, send them again whole.
- Errors: 400 `unknown_party`, `unknown_topic`, `invalid_chapters`, `unknown_post` (no blog post
  with that slug; it may still be a draft, and shows on the page once it's published), 400 `invalid_audio` (not one of our `podcast/…mp3` addresses), 400 `audio_missing`
  (the PUT didn't happen), 401 `invalid_key`, 503 `storage_unavailable` (no R2 settings).
- **Importing the old feed** (anchor.fm, 19 episodes): for each, download its mp3, upload it
  (steps 1–2), and publish with its original `guid`, `pubDate` as `publishedAt`, title and
  description. Then check with `GET /api/v2/publish/podcast` and the Cast Feed Validator.
- **Moving the subscribers** is the owner's, later: in Spotify for Creators, the old feed's
  301 redirect to our feed (it also sets `itunes:new-feed-url`). Only after the import is checked.

## State Budget summaries ("O que muda")

Same header. Plain summaries of the Budget's amendment proposals (`docs/budget-api.md`), written
from each proposal's official PDF.

- `GET /api/v2/publish/budget/missing?year=2027&voted=true&limit=50`: proposals without a
  summary, latest votes first: `{ items: [{ id, year, number, title, article, topics, result,
  lastVotedOn, documentUrl }], total }`. `voted=false` gives those still waiting.
- `PUT /api/v2/publish/budget/:id/summary` with `{ "summary": "…", "automatic": true }`: one or
  two neutral sentences (10–600 characters) saying what the proposal changes. No judgement, no
  "wins" or "losses"; when the PDF is unclear, say less. `automatic: false` when a person wrote it.
  Answers `{ id, summary, automatic, changed }`; 404 for an unknown proposal; 120 a minute.
- `DELETE /api/v2/publish/budget/:id/summary`: removes it (204).

Summaries survive the hourly sync. The site is told to refresh (tag `budget`) on each change.

## `POST /api/v2/publish/:slug/unpublish`

Same header. Takes the post off the site (back to draft, no longer featured). 204, or 404 for
an unknown slug.

Every publish, update and unpublish is in the admin's audit log.
