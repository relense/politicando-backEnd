# Rate limits, and what the frontend's server must send

## The limits

Limits count per reader IP, per minute unless said otherwise. The ones on what a logged-in reader
does (comments, forum posts, votes, reports, changing their email, newsletter, username or
password) count per account instead. Signing up and logging in always count per IP: counted per
account, every new account would have brought a fresh allowance. Past a limit, the API answers
429 `{ "error": { "code": "rate_limited" } }`.

| What | Limit |
|---|---|
| Everything (reads included) | 300 a minute |
| Comments, forum threads and replies, newsletter sign-up | 5 a minute |
| Forum votes | 30 a minute |
| Reports | 10 a minute |
| Feedback form | 10 an hour |
| Admin login | 5 a minute (plus 5 failures for one email lock it for 15 minutes) |
| Reader sign-up (`/auth/register`) | 3 an hour |
| Reader login, password change, account deletion | 5 a minute (plus 10 failures for one username lock it for up to 15 minutes) |

Anonymous posts also need a reCAPTCHA token; a logged-in reader's account replaces it (see
`docs/accounts-api.md`).

The reader's IP comes from Cloudflare's `True-Client-IP` (Render sits behind Cloudflare), which
clients can't forge. A client-sent `X-Forwarded-For` is ignored.

## When the server is busy: 503 `busy`

Under heavy load the API answers 503 `{ "error": { "code": "busy" } }` with `Retry-After: 5`, in
three cases:
- too many of the heavy contracts reads at once (see `docs/contracts-api.md`, "Performance");
- a query ran past 15 s;
- no database connection came free within 10 s.

It means "try again in a moment", never "there's nothing". Don't cache a page built from it.
Leave out the section that failed, or retry once after a second.

## The frontend's server: send the reader's IP

The frontend renders pages on its own server, so without this, every visitor reaches the API
from **the same address**. Then all readers share one allowance of 300 a minute, and busy
moments (or one scraper of the website) can make pages fail for everyone.

With a shared secret, the frontend's server tells the API whose page it's rendering, and each
reader gets their own limit:

1. Both Render services get the same `FRONTEND_API_KEY` (generated once, e.g.
   `openssl rand -hex 32`). It's **server-only**: never `NEXT_PUBLIC_`, never sent to the
   browser.
2. On requests from the frontend's **server** to the API, add the key, and the reader's IP
   **only on requests that aren't cached**:

   ```
   X-Frontend-Key: <FRONTEND_API_KEY>
   X-Reader-IP: <the reader's IP>      (uncached requests only)
   ```

   **Why not on cached ones:** Next's fetch cache keys on the request headers. A reader's IP
   on a `revalidate` fetch would give every reader their own cache entry: no more shared
   cache, and many times the load on the API. Cached fetches with only the key skip the
   general limit (they're shared renders, not one reader), and the cache stays shared.

   On Render, the reader's IP is the `true-client-ip` request header, which Cloudflare sets
   and readers can't forge. Don't use `x-forwarded-for`: readers can put anything in it.

   In `lib/api/client.ts`, `request()` is the one place to do it. Roughly:

   ```ts
   async function serverHeaders(init?: RequestInit & { next?: { revalidate?: number } }) {
     if (typeof window !== "undefined" || !process.env.FRONTEND_API_KEY) return {};
     const key = { "X-Frontend-Key": process.env.FRONTEND_API_KEY };
     const cached = init?.next?.revalidate !== undefined || init?.cache === "force-cache";
     if (cached) return key;
     const { headers } = await import("next/headers");
     const ip = (await headers()).get("true-client-ip");
     return ip ? { ...key, "X-Reader-IP": ip } : key;
   }

   // in request():
   fetch(`${BASE_URL}${path}`, { ...init, headers: { ...init?.headers, ...(await serverHeaders(init)) } });
   ```

   (`headers()` can only be read while rendering a request; outside one, e.g. at build time,
   catch the error and send just the key.)

3. The browser's own requests (comments, votes, the feedback form, when the browser calls the
   API directly) need nothing: they already reach the API with the reader's address. Never
   put the key in browser code.

Without the right key, the API ignores `X-Reader-IP`, so nobody can use it to dodge the limits.
