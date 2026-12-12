# Party leadership watch

Who leads each party is kept by hand in `src/parties/leaders.ts`, because no open source says it.
Since December 2026 the backend watches for that list going stale, so a change is noticed in days
rather than months. **It never changes the list itself:** it sends possible changes to the admin
feedback inbox, a person checks them, and the list is updated in the repo.

## What raises a message

Every message lands in the admin feedback inbox (`GET /admin/feedback`) as kind `error`, starting
with `[Vigilância de lideranças]`, with `page` set to `/partidos/<slug>`, the sources in `source` and
`url`, and instructions in the internal `note`. Close it when it's dealt with: a closed message is
never raised again for the same claim.

| Source | When | Raises |
|---|---|---|
| **News** (every ingest run, the last 3 days of articles) | An article tagged with a listed party whose headline or summary reads like a leadership change is read once by a model (Claude Haiku), which reports what it claims | Someone other than our leader **elected** or **interim**; our leader **leaving**; the leadership election **annulled** (unless the party is already `disputed`) |
| **Congress reminders** (same run) | The news gives a congress or convention a date | Two days after it: "confirm who ended up leading", unless a report of the result already came in |
| **Party sites** (cron `politicando-leaders`, 1st of the month, 05:00 UTC) | Each party's own page (`checkUrl` in the list) is read and a model says who it gives as leader | A page that names someone else; a page that no longer says (moved, changed). Each difference once, until it changes |

**What's ignored:**
- candidacies and speculation (they're kept, not raised);
- parliamentary group leaders, local and youth structures;
- reports of elections older than our leader's `since`.

**What counts as a confirmation:**
- a news report of the listed leader's re-election;
- a party page that matches our list.

Both set `verifiedAt`, shown on `GET /parties` ([parties-api.md](parties-api.md)).

**Which party pages are read:**
- PSD, PS, IL, PCP, CDS-PP, PAN and JPP.
- **Not read**, so the news covers them:
  - Chega: its site refuses bots.
  - Livre and the Bloco: their pages list their bodies without saying who is spokesperson or coordinator.

## After a message: what to do

1. Open the sources and check them.
2. **If the list is wrong:**
   - Update `src/parties/leaders.ts`:
     - `name`;
     - `since` and `sinceSource`;
     - `coLeaders`, `disputed` or `checkUrl` as needed;
     - `LEADERS_AS_OF`.
   - Merge and deploy. The site shows the new leader as soon as the deploy is live: the titles on deputies and the estimated hemicycle seats are recomputed on every deploy, so no sync needs running.
3. Close the message in the admin inbox, whether or not it was true.

## Running it by hand (Render Shell, `politicando-api`)

```sh
node dist/jobs/watchLeadership.js --sites --dry-run                 # what the party sites say, nothing written
node dist/jobs/watchLeadership.js --news --since=2026-06-01 --dry-run  # leadership news since a date, nothing written
node dist/jobs/watchLeadership.js --news --since=2026-06-01         # the same, raising what it finds
```

- `--news` reads up to `--limit` articles (default 200), each one once ever.
- It needs `ANTHROPIC_API_KEY`. Without it, the ingest skips the watch and the cron fails, so the failure is visible.

## Cost

- **News:** only articles that pass the keyword filter reach the model, at most 20 per ingest run (typically a few a day), about a cent each at most.
- **Sites:** 7 pages a month.

## Tables

- **`leadership_article_checks`:** each article read, with what the model returned.
- **`leadership_claims`:** one row per party and claim, with every article that reports it and the inbox message it raised.
- **`party_leadership_checks`:** the latest site check per party, and when the leadership was last confirmed.
