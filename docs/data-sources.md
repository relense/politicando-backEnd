# Data sources and the import log

The site's facts (votes, deputies, Budget proposals, contracts, election results, the
Government) come from official sources, re-read by Render crons. Most tables keep only the
latest copy. The **import log** (`source_imports`) records what each source said on each day
we read it, so a disputed figure can be traced back to its source. It's internal, not an API.

## What a row says

One row per file an import read, added and never changed or deleted:

| Column | Meaning |
| --- | --- |
| `source` | `parliament`, `budget`, `contracts`, `government`, `president`, `elections`, `local_elected` |
| `dataset` | Which file: `deputies-XVII`, `initiatives-XVII`, `OE2027`, `2025` (contracts year), `gc25` (Government), `legislativas-2025`, `autarquicas-2025@2026-08-06` |
| `url` | The address read (for page-by-page sources, where the walk starts) |
| `fetched_at` | When |
| `sha256`, `bytes` | Hash and size of exactly what came back |
| `records` | How many records the import read from it (deputies, proposals, contracts, posts, places); null when not counted |
| `files` | Page-by-page sources only: every page read, each with its own `url`, `sha256` and `bytes` |

### Per source

| Source | Job | When a row is written | What is hashed |
| --- | --- | --- | --- |
| `parliament` | `syncParliament` (daily) | Each dataset file (deputies, biographies, initiatives, organs) after a successful sync | The file's bytes as downloaded, byte order mark included (matches `sha256sum` of a fresh download) |
| `budget` | `syncBudget` (hourly while a Budget is discussed, daily otherwise) | Every read of each Budget's proposal file, **changed or not** | The file's bytes as downloaded |
| `contracts` | `importContracts` (weekly) | Each year's zip actually downloaded (years whose file hasn't changed are skipped and not re-downloaded) | The zip's bytes |
| `government` | `syncGovernment` (daily) | One row per successful sync of the portal | Each page's text (in `files`); the row's `sha256` hashes the page list |
| `president` | `syncGovernment` | One row per successful read of presidencia.pt's biography | As above |
| `elections` | `importElections` (one-off) | One row per election imported, listing every results file read in that run | As above |
| `local_elected` | the seed, on deploy | When a new version of `data/autarquicas-2025-eleitos.json` is loaded | **Our converted file**, not the CNE's original. The file is in git, so its history keeps every version |

The `sha256` of a page-by-page row is the SHA-256 of the lines `<sha256> <bytes> <url>`, one per
page, in the order read, joined with `\n`.

The log never fails an import: if a row can't be written, the job reports it and exits with an
error code, so the gap shows in Render's cron history.

## Answering a dispute

```sql
-- What the Budget file said around a date, and whether it changed since the day before.
select fetched_at, sha256, records from source_imports
where source = 'budget' and dataset = 'OE2027' and fetched_at::date between '2026-11-20' and '2026-11-22'
order by fetched_at;
```

A hash only proves *which* version we read. It doesn't hold the contents. To show the
contents, someone has to produce a copy whose hash matches: today that's a copy the source
still serves, or the git history for `local_elected`. Keeping our own copies of the raw files
is planned (step 2: Cloudflare R2).

## Retention

- **Rows:** kept indefinitely and never deleted. They are small: up to about 50 rows a day while a Budget is discussed, a handful otherwise
  (around 200 bytes each; `elections` rows with thousands of pages are one-offs).
- **Raw copies:** none yet. When they're added to R2, the plan is to keep them about 2 years,
  stored only when the hash changes.
- **The data tables themselves** (votes, proposals, contracts...) keep only the latest version,
  as before.
