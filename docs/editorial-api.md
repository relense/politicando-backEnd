# Editorial API (for the frontend)

Our own content: articles, opinion, podcasts, interviews and videos, written by the team and
invited authors in the admin. The front page's 4-up block is `GET /editorial?featured=true`.

Base path: `/api/v2`.

## GET /editorial

Query: `featured=true|false`, `kind` (`article`, `opinion`, `podcast`, `interview`,
`video`), `tag`, `sort=new|popular` (default `new`), `days` (1-90, default 7, for
`popular`), `page`, `limit` (1-50, default 10). Published posts only, newest first, or most
read with `sort=popular` (see [Most read](#most-read)).

**Search (new):** `q` (2–200 characters) finds posts by words in the title, subtitle or text,
the daily «O que aconteceu» posts included. Same rule as `GET /initiatives`: Portuguese
stemming ("aprovar" finds "aprovou", "habitações" finds "habitação"), or every word found
somewhere in the text, ignoring case and accents ("orcamento" finds "Orçamento"). It combines
with the other filters and keeps the order (newest first, or `sort=popular`); `total` counts
the matches. Shorter than 2 characters: 400.

`GET /editorial?q=orcamento&limit=3`:

```json
{
  "items": [
    {
      "id": 41,
      "slug": "o-que-aconteceu-9-de-dezembro-de-2026",
      "kind": "article",
      "title": "O que aconteceu a 9 de dezembro",
      "subtitle": null,
      "authorName": "Politicando",
      "publishedAt": "2026-12-09T20:00:00.000Z",
      "aiGenerated": true,
      "humanReviewed": false,
      "views": 120,
      "commentCount": 2
    }
  ],
  "total": 1
}
```

(Items have the full shape shown below; trimmed here.)

```json
{
  "items": [
    {
      "id": 1,
      "slug": "orcamento-do-estado-o-que-muda",
      "kind": "podcast",
      "title": "Orçamento do Estado: o que muda?",
      "subtitle": null,
      "authorName": "Ana",
      "coverImageUrl": "https://…",
      "media": {
        "provider": "spotify",
        "url": "https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk",
        "embedUrl": "https://open.spotify.com/embed/episode/4rOoJ6Egrf8K2IrywzwOMk"
      },
      "tags": ["orçamento"],
      "featured": true,
      "readingMinutes": 4,
      "aiGenerated": true,                 // new: written by an AI model
      "humanReviewed": false,              // new: published without a person's review
      "reviewedAt": null,
      "sources": [                         // new: the outlet reports it relies on; [] when none
        { "outlet": "publico.pt", "title": "PS aprova o Orçamento", "url": "https://www.publico.pt/…" }
      ],
      "publishedAt": "2026-11-15T12:00:00.000Z",
      "commentCount": 3,
      "views": 128,
      "importa": 12
    }
  ],
  "total": 1
}
```

- Front page: `?featured=true&limit=4`. Every post is featured when it first goes live (the
  admin's publish, the publish API, the repo's Markdown), unless its file says `featured: false`,
  so the newest post leads. Moderators can take one off (`unfeature`) or put an older one back;
  edits never feature a post again. If fewer than 4 are featured, fill with the latest (`?limit=4`).
- `media.embedUrl` is safe to use as an iframe `src`. It's always from an allowed provider:
  YouTube (privacy-enhanced domain), Vimeo, Spotify, SoundCloud or Apple Podcasts. Never
  build iframes from `media.url`.
- `readingMinutes`: words in the body ÷ 200, rounded up, at least 1. Show "N min de leitura".
  For podcasts and videos it reflects the text only; prefer the media's own length there.
- `opinion`: label it clearly as opinion ("Opinião"), with the author.
- **AI disclosure (new):** `aiGenerated: true` means a model wrote it (the daily article and
  every post that comes through the publish API or the repo, unless its front matter says
  `ai_generated: false`). Label it on the card and the post, e.g. "Gerado por IA" plus "sem
  revisão humana" while `humanReviewed` is false (there's no review step for now). Posts written
  in the admin are `aiGenerated: false`.
- **`sources` (new):** the news reports the post relies on, as the publisher sends them, or else
  the links in the body to outlets we follow. Show them as a "Fontes" list at the end, each
  linking the original report.
- `commentCount`: visible comments on the post.
- `importa`: readers who marked the post "Importa" (see [Importa](#importa)). `upvotes`
  (the same number) and `downvotes` (always 0) are still sent for the old buttons; they go away
  once the site uses `importa`.
- `views`: reads since publication (one per reader per day, see [Most read](#most-read)),
  on every item and on the post. Show "N leituras" when it's above 0; 0 until the post is
  first read.

## GET /editorial/:slug

The same fields plus `body`, in **Markdown**. Render it with a Markdown renderer that
escapes raw HTML (e.g. markdown-it with `html: false`). Pages live at `/editorial/:slug`.
404 for unknown or unpublished slugs.

## Most read

- `POST /editorial/:slug/view`: no body (anything sent is ignored, so `navigator.sendBeacon`
  with `text/plain` works). Answers 204. Send it once per post per visit. The API counts one
  read per reader per post per day anyway, and keeps nothing about readers but a daily count
  per post (repeats are recognised in memory and forgotten at midnight). 404 for unknown or
  unpublished slugs (ignore it). 60 a minute per IP.
- `GET /editorial?sort=popular&days=7&limit=5`: posts ordered by reads in the last `days`
  (Lisbon days, today included), each with `recentViews`, that count. Posts with no reads in
  that time are left out, so the list can be shorter than `limit`, or empty: hide the box
  then. `recentViews` only comes with `sort=popular`. The list is already in order: keep it,
  or sort by `recentViews`, **not** by `views`, which counts every read since publication.

## Importa

Blog posts have one "Importa" mark, like stories, instead of up and down votes (no downvotes, so
readers can't vote a post down). `POST /editorial/:slug/vote` with `{ "value": 1 }` (mark) or `0`
(take it back). Answers `{ "importa": 12, "mine": 1 }`. One per reader per post: per account
when logged in, otherwise a keyed hash of the IP (never stored). Needs a login when
`LOGIN_REQUIRED` includes `votes` (401 `login_required`). 30 a minute, 404 for unknown or
unpublished posts. `GET /me/state` lists the logged-in reader's marks (`votes.editorial`).

For the transition, `-1` is still accepted (it takes the mark back) and the answer also carries
`up` (= `importa`) and `down` (0).

## Comments

Readers comment on our posts exactly as on news: anonymous, reCAPTCHA, 5 a minute per IP,
one level of replies, and the same report button and moderation.

- `GET /editorial/:slug/comments`: visible comments, oldest first:
  `[{ id, postId, parentId, username, parentUsername, body, createdAt }]`.
- Logged-in readers: no `recaptchaToken`, and the comment carries their username with `account: true` (`docs/accounts-api.md`).
- Replies from the team carry **`team: true`**, with `username` `"Politicando"` and `account: false`: show them as official (a badge, "Equipa Politicando"). Every comment has `team`.
- `POST /editorial/:slug/comments` with `{ "username": "Zé" or null, "body": "…", "parentId": null, "recaptchaToken": "…" }`
  returns 201 with the comment. The errors are the same as on news (`recaptcha_failed`,
  `invalid_parent`, `rate_limited`, `recaptcha_unavailable`, and the refused-text codes in
  `docs/forums-api.md`: `personal_data`, `hate`, `threat`); 404 for unknown
  or unpublished slugs.
- The only difference from news comments is `postId` (the post's id) instead of `articleId`.
  Reuse the news comment component.
- Reports use `POST /reports` with `kind: "comment"`, as for news.

## Writing (admin)

Sign-in and roles are in `docs/admin-api.md`. Authors write and publish their own posts.
Moderators and admins can edit any post and choose the featured ones. Publishing a post for
the first time features it; a moderator can take it off.

- `GET /admin/editorial`: posts you can edit (authors see only their own), last edited first.
  Each includes `status` (`draft` or `published`), `authorId`, `mediaUrl` and `updatedAt`.
- `GET /admin/editorial/:id`: one post, with `body`.
- `POST /admin/editorial`: creates a draft. Returns 201.
- `PUT /admin/editorial/:id`: replaces the content; the status stays.
- `POST /admin/editorial/:id/publish` and `/unpublish`. Publishing needs a non-empty body;
  unpublishing also unfeatures. `publishedAt` is kept from the first publication.
- `POST /admin/editorial/:id/feature` and `/unfeature`: moderators only. The post must be
  published.
- `DELETE /admin/editorial/:id`: drafts only (400 `published` otherwise).

Body for `POST` and `PUT`:

```json
{
  "title": "Orçamento do Estado: o que muda?",
  "subtitle": null,
  "slug": null,
  "kind": "podcast",
  "body": "# Episódio 1\n\n…",
  "authorName": null,
  "coverImageUrl": "https://…",
  "mediaUrl": "https://open.spotify.com/episode/…",
  "tags": ["orçamento"]
}
```

- `slug`: leave null to make one from the title (numbered if taken: `…-2`). An edit keeps
  the post's slug. Setting one that's taken is 409 `slug_taken`.
- `authorName`: the byline, e.g. a guest's name. It defaults to yours.
- `mediaUrl`: any other provider is 400 `unsupported_media`. Image and media URLs must be
  https.
- `tags` are lower-cased; up to 10.

There's no image upload yet: use an https link to an image hosted elsewhere.

## Posts imported from Markdown

Some posts are written as Markdown files and published with `npm run editorial:import`
instead of the admin. They come out of the API exactly like posts written in the admin, with
these differences:

- `authorName` is `"Redação Politicando"` and there's no author account behind it.
- `featured`: on when the post first goes live, unless the file says `featured: false`;
  `GET /editorial?featured=true&limit=1` gives the newest pick. A moderator can also change it in
  the admin, and re-importing keeps that unless the file says `featured: true` or `false`.
- No `coverImageUrl` yet, so the cards need a fallback without an image.
- Bodies use GitHub-flavoured Markdown **tables** (party results, vote counts), plus
  footnote-style lines in italics and a `---` rule before the "Como fizemos" note at the end.
  Render tables (e.g. `remark-gfm`) and let them scroll sideways on phones.
- Links inside bodies are absolute `https://politicando.pt/...` links to our own pages
  (`/partido/:slug`, `/parlamento`, `/eleicoes`, `/editorial/:slug`). Treat them as internal links.
