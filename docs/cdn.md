# The CDN (`cdn.politicando.pt`)

Public files readers download are on Cloudflare R2, behind Cloudflare's CDN at
`https://cdn.politicando.pt`. Each file is named by a hash of its content, so it never changes,
and it's served with `Cache-Control: public, max-age=31536000, immutable`.

| Folder | What | Kept |
|---|---|---|
| `img/<sha256>.webp` | Photos from other sites we show: deputies (parlamento.pt), the Government (portugal.gov.pt), the President (presidencia.pt), podcast covers (Spotify). Shrunk to a WebP of at most 512×512 | For good |
| `media/<sha256>.png\|jpg` | Images uploaded through `POST /publish/image` (blog covers) | For good |
| `tmp/videos/<uuid>.mp4\|mov` | Studio's social videos (`POST /publish/video`) | 2 days (the bucket's lifecycle rule) |
| `podcast/episodes/<uuid>.mp3` | The podcast's episodes, for our feed (`GET /podcast.xml`, `POST /publish/podcast`) | For good |
| `podcast/cover-<hash>.jpg` | The show's 3000×3000 cover (`data/podcast/cover-3000.jpg`, uploaded on deploy) | For good |

Not here: the website's own `public/` files, and news outlets' photos (`imageUrl` on articles
and stories), which stay the outlets' own: we don't have the rights to copy them.

## For the frontend

- Every `photoUrl` (deputies, Government, President, people, party leaders) and the podcast's
  `imageUrl` is our CDN copy once it's made. Until then (a new deputy or episode, for up to a day)
  it's the source's address. Handle both: allow `cdn.politicando.pt` and keep the source hosts.
- The CDN photos are already small: they don't need the image optimiser or a proxy.
- Old blog images at `https://api.politicando.pt/media/<file>` redirect (301) to the CDN.

## How photos get there

The daily parliament sync (`politicando-parliament-sync`) runs `mirrorImages`
(`src/storage/mirrorImages.ts`) after its import:

- Every photo address the API hands out is fetched once by our bot, shrunk, and uploaded. Up to
  300 a run (the first runs copy everything over a few days; later ones only new photos).
- Each photo is fetched again after 30 days, and uploaded again only if its bytes changed.
- A photo that can't be fetched keeps its last copy (or its source address) and is tried the next day.
- The table `mirrored_images` maps each source address to its copy.

## Settings

All five on `politicando-api` and `politicando-parliament-sync` (in `render.yaml`):
`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (an R2 API token with Object Read &
Write on the bucket only), `R2_BUCKET` (`politicando-public`), `R2_PUBLIC_URL`
(`https://cdn.politicando.pt`). With none set, photos keep their source addresses, images stay
in Postgres, and `POST /publish/video` answers 503. Some but not all set fails at start.
