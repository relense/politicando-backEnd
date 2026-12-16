# State Budget votes API (for the frontend and the research workspace)

Base path: `/api/v2`. Every amendment proposal (proposta de alteração) to the State Budget
(Orçamento do Estado), and **how each party voted on it**: in committee (especialidade, COF), and
in the plenary when a proposal is called up (avocada). Split votes keep each part.

## Where it comes from

The parliament's open data, Dados Abertos › Orçamento do Estado
(`https://www.parlamento.pt/Cidadania/Paginas/DAOE.aspx`): one file per Budget, with the
proposals and each party's vote. The parliament updates it **the same day** during the voting
weeks. We read it every hour (`:35`) **while a Budget is being discussed** (from its bill's
submission to a month after its final overall vote), and only an unchanged file is skipped.
Outside that, it's read once a day (06:35 UTC); a new Budget bill is noticed within the hour.

- **Years:** the hourly sync reads the current legislature's Budgets (OE2026, OE2027). Every
  Budget since 2006 has per-party votes and can be loaded once with
  `node dist/jobs/syncBudget.js --all`. OE2004 has proposals but no votes in the source, and the
  parliament publishes no file for OE2005.
- **Neutral:** only the parliament's data, in its own terms. Results are "approved", "rejected",
  "partially approved", never "won" or "lost". Its exact words are kept too (`status`, `label`).
- **Ambiguous votes:** when the source can't be read with certainty (a group we don't recognise,
  a vote value we don't know, a vote with no party lines, a vote that contradicts the result),
  the vote has `ambiguous: true` and `ambiguity` says why. We never guess. Show these with a
  note, e.g. "Dados incompletos na fonte oficial". OE2026 and OE2027 have 3 such votes out of
  about 2,900.
- **The Budget's own votes:** each year also has its bill (`bills`): the vote on the general
  principles (generalidade), the final overall vote (votação final global), and the rest, as on
  `/initiatives`. Bills go back to OE1983 (only some old ones have votes recorded). Parliament's
  files have no bill for OE2016 or OE2020, so those years have only their proposals.
- **Plain summaries ("O que muda"):** the source has only a title (usually the article it
  changes), a topic and the official PDF (`documentUrl`). After each hourly sync, a model (Claude
  Haiku) reads the PDFs of up to 200 proposals without a summary, latest votes first, and writes one
  or two neutral sentences (`plain`, `automatic: true`). A summary sent by a person through the
  publish key (`automatic: false`) is never replaced. A PDF that can't be read is tried again later,
  less often each time. **Only the 2027 Budget on** gets automatic summaries for now
  (`SUMMARIES_FROM_YEAR` in `src/budget/summarize.ts`): older years have `plain: null` unless a person
  writes one, and so no news or statements either. The backlog is cleared in a day, or at once with
  `node dist/jobs/budgetSummaries.js --summaries=3000` (`--from-year=2024` for older Budgets too).
- **News and statements:** with each summary the model also gives the words the press would use for
  the measure. The same step looks for articles we collected around the proposal's dates (a week
  before it was submitted to a month after its last vote) that use those words and read like Budget
  news, then has the model read each one (the full page, or the excerpt when it's closed). It decides
  whether the article is about **this** measure, and picks the **exact quotes** the article
  attributes to parties or politicians about it. Each quote is then checked word for word against
  the text the model read (quotation marks and spacing aside): anything not found, a paraphrase or
  a slip, is dropped. No exact quote, no statement. Each pair is judged once. A statement is always
  kept with its article; the article's text isn't stored. Statements kept before this rule (which
  allowed paraphrases) were deleted, and those articles are judged again on the next runs. This is automatic and
  approximate: it favours a missing link over a wrong one. Needs `ANTHROPIC_API_KEY` on the
  `politicando-budget` cron; without it, this step is skipped.
- **What's voted on which day, ahead of time:** the data file only has a vote once it's happened.
  But the Budget committee (COFAP) publishes, days before each voting day, a voting script
  ("guião de votações") per day and venue: every proposal to be voted, in order. They're PDFs on
  the committee's page for that Budget
  (`https://www.parlamento.pt/sites/COM/XVIILeg/5COFAP/Paginas/OE2027.aspx`). While the Budget is
  discussed, each hourly run reads the scripts not read yet, and a "consolidado" version replaces
  the first one. They give `scheduled` on each proposal and `votingDays` on the summary. **Planned,
  not certain:** the parliament says the votes are "sujeitas a verificação", and a day's votes can
  be postponed; once voted, a proposal's `votes` and `result` are what happened. Some of the
  parliament's links are broken for a while ("Recurso Não Encontrado"); those are tried again
  every run.

## GET /budget

The Budgets we have, newest first: every year with amendment proposals or a bill.

```jsonc
{
  "items": [
    {
      "year": 2027, "proposals": 2919, "voted": 625, "pending": 2223, "lastVotedOn": "2026-11-19", "syncedAt": "…",
      "bills": [
        {
          "initiativeId": 377352, "legislature": "XVII", "number": "110", "title": "Orçamento do Estado para 2027",
          "status": "in_progress",           // approved, rejected, in_progress, withdrawn, lapsed
          "votes": [{ "date": "2026-10-28", "phase": "Votação na generalidade", "result": "Aprovado",
                      "favor": [{ "party": "psd", "count": null }], "against": […], "abstention": […], "absent": [], "named": [] }]
        }
      ],
      "afterVote": [ … ]                 // as on the summary: see "After the vote"
    },
    { "year": 1995, "proposals": 0, "voted": 0, "pending": 0, "lastVotedOn": null, "syncedAt": null, "bills": [ … ] }
  ],
  "sourceUrl": "https://www.parlamento.pt/Cidadania/Paginas/DAOE.aspx"
}
```

- `pending` counts proposals still waiting for a vote, including those sent to the plenary.
- `voted` counts proposals with a vote, or with a result (approved, partially approved, rejected):
  the source sometimes gives the result without the vote itself (one proposal in 2027). So
  `voted` is at least `approved + partially_approved + rejected` in the summary's `results`.
- `bills`: the Budget's own bill. Usually one; **2022 has two**: the one rejected in October 2021
  (which led to early elections) and the one approved in 2022. Its votes have the same shape as
  on `/initiatives` (party slugs; `count` when only part of a group voted that way). Current
  bills have a page at `/iniciativas/:initiativeId`.
- **When the bill's votes arrive:** while a Budget bill is still `in_progress`, the sync
  re-reads it from the parliament's open data every 3 hours, so a new vote shows within 3 hours
  of being published there (other bills get it from the daily 07:00 UTC parliament sync). The open data
  usually lags the plenary by a few days.
- **Provisional votes:** until then, a vote the team added by hand from the news has
  `"provisional": true` and `"source": { "name": "RTP", "url": "…" }`. Show it with a note such as
  "Provisório, segundo a RTP (ainda não publicado pelo Parlamento)", linking the source. A
  provisional final overall vote also settles the bill's `status` (`approved`/`rejected`). When
  the official vote of that phase comes in, it replaces the provisional one: no `provisional`, no
  `source`. OE2027's final overall vote (24 Nov 2026) is the first.
- Years before 2006 have a bill but no amendment proposals (`proposals: 0`, `syncedAt: null`).

## GET /budget/:year/proposals

`{ items, nextCursor, total }`, paged like `/articles` (pass `nextCursor` back as `cursor`).

| query | what |
| --- | --- |
| `party` | Proposals by this party (slug: `psd`, `chega`, `ps`, `il`, `livre`, `pcp`, `cds-pp`, `be`, `pan`, `jpp`), alone or with others |
| `result` | One or more, comma-separated. **`pending,sent_to_plenary` is everything still to be voted.** Values: `pending`, `sent_to_plenary`, `approved`, `partially_approved`, `rejected`, `withdrawn`, `not_admitted`, `superseded` (prejudicada), `unclear` (a status we don't know yet) |
| `topic` | Exactly as in `topics` ("Saúde"). The summary lists them |
| `q` | Words in the number, title, article or topics, ignoring accents |
| `votedFrom`, `votedTo` | Proposals with a vote in these days (`YYYY-MM-DD`): **a day's votes**. Items still carry all their votes; use each vote's `votedOn` |
| `scheduledOn` | Proposals the voting scripts put on this day (`YYYY-MM-DD`): **"Em votação hoje"**. Planned, not certain |
| `implementation` | Approved proposals with this status after the vote: `not_applied`, `applied` or `disputed`. **`implementation=not_applied` is "As N propostas que o Governo diz que não vai aplicar"** (`total` gives N). See "After the vote" |
| `sort` | `voted` (default: latest vote first, unvoted last), `number` (the parliament's numbering) or `scheduled` (the order of `scheduledOn`'s scripts, committee first, then plenary; 400 `scheduled_on_required` without `scheduledOn`) |
| `limit` | 1–100, default 20 |

Each item:

```jsonc
{
  "id": 28301,                       // the parliament's id
  "year": 2027,
  "number": "61C",
  "title": "Alínea f), N.º 1, … Artigo 9.º do Código do IRS",
  "article": "Artigo 9.º",
  "topics": ["Orçamento, Finanças e Administração Pública"],
  "target": "articles",              // or "tables" (the budget maps)
  "kind": "Substituição",            // as written: Aditamento, Substituição, Eliminação…
  "status": "Aprovado(a) em Comissão", // the source's words
  "result": "approved",
  "resultPhase": "committee",        // or "plenary", null
  "unanimous": false,
  "authors": {
    "parties": [{ "slug": "livre", "acronym": "L", "name": "LIVRE" }],
    "deputies": [],                  // deputies named without a group
    "label": "L"                     // as written: "PSD, CDS-PP"
  },
  "submittedOn": "2026-11-06",
  "lastVotedOn": "2026-11-19",
  "plain": {
    "summary": "Alarga a isenção a mais imóveis para alojamento de estudantes.", "automatic": true,
    "aiGenerated": true, "humanReviewed": false, "reviewedAt": null,   // new, see below
    "updatedAt": "…"
  },
  "documentUrl": "https://app.parlamento.pt/webutils/docs/doc.pdf?path=…",
  "sourceUrl": "https://www.parlamento.pt/Cidadania/Paginas/DAOE.aspx",
  "scheduled": [{ "date": "2026-11-23", "venue": "committee", "position": 12, "scriptUrl": "https://app.parlamento.pt/webutils/docs/doc.pdf?path=…" }],
  "implementation": null,            // after the vote: see "After the vote"
  "votes": [
    {
      "votedOn": "2026-11-19",
      "phase": "committee",
      "result": "approved",          // this vote's (or part's): approved, rejected, superseded, null
      "unanimous": false,
      "label": "Aprovado(a) em Comissão",
      "partLabel": "Aprovado(a)",
      "parts": [],                   // when voted in parts: ["Alínea a), N.º 1, Artigo 108.º"]
      "subject": null,
      "parties": [
        { "party": { "slug": "psd", "acronym": "PSD", "name": "Partido Social Democrata" }, "group": "Partido Social Democrata", "deputy": null, "vote": "favor" },
        { "party": { "slug": "psd", … }, "group": "Pedro Coelho(PSD)", "deputy": "Pedro Coelho", "vote": "against" }
      ],
      "ambiguous": false,
      "ambiguity": null
    }
  ]
}
```

- `plain`: "O que muda", or null. When `automatic` is true a model wrote it from the PDF: label it
  ("Resumo automático") next to the "PDF oficial" link. Without it, show the title and the PDF.
  New: `aiGenerated` (the same as `automatic`) and `humanReviewed` (always false for now: there's
  no review step), so the label can say "Gerado por IA, sem revisão humana".
- `scheduled`: the voting days the parliament's scripts put it on, oldest first (`[]` when none):
  `venue` is `committee` or `plenary`, `position` its place in that day's scripts for that venue,
  `scriptUrl` the script (PDF). Show "Prevista para votação a 23/11" while `result` is `pending` or
  `sent_to_plenary`; once it's voted, show the result instead. A proposal can be on two days (in
  committee, then called up to the plenary).
- `vote`: `favor`, `against`, `abstention` or `absent` (Favor, Contra, Abstenção, Ausente).
- `party` is null for an independent deputy (`group: "Não Inscrito"`), and when the source names a
  group we don't recognise (then the vote is `ambiguous`).
- **A deputy voting apart from their group** has their own line with `deputy` set (the Madeira
  PSD deputies often do). Show it under the party: "PSD: a favor (Pedro Coelho: contra)".
- **Split votes:** one entry per part, each with its own `parts` and `result`. The proposal's
  `result` is then usually `partially_approved`. A `superseded` part wasn't voted, so it has no
  party lines.
- Parties are listed in the source's order (by seats).

## GET /budget/proposals (search every year, new)

The site search's Budget section: proposals from **every** Budget year, each item exactly as in
`GET /budget/:year/proposals` (with its `year`).

| query | what |
| --- | --- |
| `q` | Required (1–200 characters). Words in the number, title, article or topics, ignoring case and accents, or a proposal number |
| `limit` | 1–50, default 5 |
| `cursor` | The `nextCursor` of the previous page |

Order: **an exact number match first** (`1843C`, also typed `1843-c` or `1843 C`), then the
newest year first, then the latest vote. Within a year the order is the same as
`sort=voted`. The same number in two years gives both, newest year first. A `q` with no
letters or digits finds nothing (200, empty list).

`GET /budget/proposals?q=1843C&limit=5`:

```jsonc
{
  "items": [
    {
      "id": 31877,
      "year": 2027,
      "number": "1843C",
      "title": "Artigo 116.º-A (Isenção de IMT na primeira habitação)",
      "article": "Artigo 116.º-A",
      "topics": ["Habitação"],
      "result": "rejected",
      "lastVotedOn": "2026-11-21",
      "votes": [ /* as in /budget/:year/proposals */ ]
      // ...every other field of a proposal
    }
  ],
  "nextCursor": "eyJvZmZzZXQiOjV9",
  "total": 7
}
```

## GET /budget/:year/proposals/:id

One item, as above, plus its news and statements. 404 for an unknown id, or one from another year.

```jsonc
{
  …,                                   // every field of a list item
  "news": [
    { "id": 51234, "title": "Parlamento aprova PNAES 2.0", "source": "publico.pt", "url": "https://…", "publishedAt": "2026-11-19T15:00:00.000Z" }
  ],
  "statements": [
    {
      "party": { "slug": "pan", "acronym": "PAN", "name": "Pessoas–Animais–Natureza" },
      "speaker": "Inês de Sousa Real",  // null when it's the party's
      "text": "O plano é urgente para os estudantes deslocados.",   // the article's exact words, without quotation marks
      "verbatim": true,                 // new: always true
      "aiGenerated": false,             // new: the words are the article's; a model only picked them
      "articleId": 51234, "articleTitle": "Parlamento aprova PNAES 2.0",
      "source": "publico.pt",           // the outlet
      "url": "https://www.publico.pt/…", // new: the original report
      "publishedAt": "…"
    }
  ]
}
```

- `news`: articles about this proposal, newest first (link to `/article/:id`). Often empty: most
  proposals never make the news. Hide the section when it's empty.
- `statements`: what parties and politicians said about it **according to the news**, newest first.
  `text` is always an **exact quote** from the article (never a paraphrase): show it in quotation
  marks with the speaker, the outlet and a link to the original report (`url`), e.g. «…» — Inês de
  Sousa Real, ao Público. Say these come from the news, not from the parliament's record. `party` is null when the article names no party, or one we
  can't tell apart (a coalition). Hide the section when it's empty.

## "Seguir" a proposal

Readers with an account can follow a proposal and get each vote on it in their inbox. The calls
(`PUT`/`DELETE /me/follows/budget_proposal/:id`, `GET /me/follows/budget_proposals`) and the
`budget_vote` notification are in engagement-api.md. The id is the proposal's `id` here, which
stays the same across syncs.

## GET /budget/:year/summary

Totals for the year, or for some days with `votedFrom` / `votedTo` (then only proposals voted
in those days and only those votes count: **the daily summary**).

```jsonc
{
  "year": 2027, "votedFrom": "2026-11-19", "votedTo": "2026-11-19",
  "proposals": 81, "votes": 84, "ambiguousVotes": 0,
  "jointProposals": 6,               // new: proposals by more than one party (each counts once here)
  "finalVoteIn": false,              // new: the votação final global is in
  "awaitingPublication": 0,          // new: after the final vote, proposals with no published result yet
  "proposalsWithTopic": 75,          // new: distinct proposals with at least one theme
  "multiTopicProposals": 20,         // new: proposals with more than one theme
  "results": { "approved": 11, "rejected": 70, "partially_approved": 0, "pending": 0, … },
  "parties": [
    {
      "party": { "slug": "ps", "acronym": "PS", "name": "Partido Socialista" },
      "proposals": 8,                                   // it authored, alone or with others
      "alone": 6, "joint": 2,                           // new: proposals = alone + joint
      "results": { "approved": 4, "rejected": 4, … },   // of those
      "votesOnOthers": { "favor": 12, "against": 15, "abstention": 48, "absent": 0 }
    }
  ],
  "topics": [{ "topic": "Saúde", "proposals": 12 }],
  "lastVotedOn": "2026-11-19", "syncedAt": "…",
  "bills": [ … ],                                       // as on GET /budget
  "afterVote": [ … ],                                   // see "After the vote"
  "schedule": [
    { "id": "ar-48688", "title": "Comissão de Orçamento, Finanças e Administração Pública", "kind": "committee", "stage": "committee",
      "startsAt": "2026-11-20T15:00:00.000Z", "endsAt": null, "allDay": false, "started": false },
    { "id": "ar-48677", "title": "Discussão de artigos remetidos a Plenário e normas avocadas", "kind": "parliament", "stage": "final_vote",
      "startsAt": "2026-11-24T10:00:00.000Z", "endsAt": null, "allDay": false, "started": false }
  ],
  "votingDays": [
    { "date": "2026-11-23", "venue": "committee", "proposals": 236, "pending": 236 },
    { "date": "2026-11-24", "venue": "plenary", "proposals": 2, "pending": 2 }
  ],
  "sourceUrl": "…"
}
```

- `votingDays`: **which proposals each day takes**, from the parliament's voting scripts (see
  "What's voted on which day" above), oldest first: per day and venue, how many proposals and how
  many of those still wait for a vote. For "Em votação hoje: 236 propostas", then list them with
  `GET /budget/:year/proposals?scheduledOn=2026-11-23&sort=scheduled`. Planned, not certain. Empty
  before the first script, and on a day's summary (`votedFrom`/`votedTo`).
- `schedule`: **when the remaining votes happen.** The open data doesn't say on which day each
  proposal will be voted (the scripts do: `votingDays`), only which sessions are for Budget votes. While proposals are still
  waiting, this lists those sessions in the next 14 days (from `/agenda`: the Budget committee,
  the plenary's "normas avocadas", the final overall vote). It's empty once everything is voted,
  and on a day's summary (`votedFrom`/`votedTo`).
- `stage`: what the session is for. `committee` (committee votes), `plenary` (proposals called
  up to the plenary, "normas avocadas"), `general_vote` (the debate and vote on the general
  principles), `final_vote` (**the session that ends with the final overall vote**: show its
  date in the header ahead of time), or null. The parliament's agenda rarely writes "votação final
  global": that vote closes the session whose agenda reads "Encerramento do debate na
  especialidade", so that session is `final_vote`. If none is `final_vote`, the agenda doesn't
  show it yet.
- `started`: the session has already begun. A session stays listed until it ends; the parliament
  almost never gives an end time (`endsAt` is then null), so a started session stays until the
  end of its day. Show "Começou às 10h00", not "a decorrer": we can't know it is still running.

- **Distinct totals (new):** `proposals` counts each proposal once. A joint proposal counts for
  every author in `parties[]`, so those add up to more than `proposals`: say "6 propostas
  conjuntas" (`jointProposals`) and use `alone`/`joint` per party. `topics[]` counts per theme,
  so a proposal with three themes is in three rows: use `proposalsWithTopic` as the total.
- **"Resultado por publicar" (new):** once `finalVoteIn` is true, `awaitingPublication` counts
  proposals still without a result in the open data (`pending` + `sent_to_plenary`). Show it as
  "N resultados por publicar" rather than as still to be voted. 0 before the final vote.
- **Vote order:** each proposal's `votes` are oldest first (by date, then the source's order),
  so the last one is the latest phase (committee, then plenary).
- `votesOnOthers` counts the group's own line on each vote (each part counts) on proposals it
  didn't author. A deputy voting apart doesn't change it.
- `parties` are ordered by seats, then acronym: not by how many proposals passed.

## After the vote

After the parliament approves proposals, the Government can announce it won't apply some of
them (for example, invoking the lei-travão). The team records these announcements by hand:
never an automatic summary, always dated and with a source.

**On the year:** `afterVote` on `GET /budget/:year/summary` and on each year of `GET /budget`:

```jsonc
"afterVote": [
  {
    "date": "2026-11-26",
    "text": "O Governo anunciou que não vai aplicar 5 normas aprovadas, incluindo o IVA 0% no cabaz alimentar, invocando a lei-travão.",
    "sourceName": "publico.pt",
    "sourceUrl": "https://…",
    "proposalIds": [25391, 25402]      // the proposals it's about; [] when none in particular
  }
]
```

- Newest first. `[]` when nothing is recorded.
- `text` says who announced what and the reason they gave, without judging it. Show it as
  written, with the date and "segundo {sourceName}" linking `sourceUrl`.

**On a proposal:** `implementation` on every item of `GET /budget/:year/proposals` and on
`/:id`:

```jsonc
"implementation": {
  "status": "not_applied",             // "applied" | "not_applied" | "disputed"
  "date": "2026-11-26",                // when it was announced
  "note": "O Governo invoca a lei-travão.",  // short; null when there's none
  "sourceName": "publico.pt",
  "sourceUrl": "https://…"
}
```

- `null` when nothing is known: show nothing.
- Only approved or partially approved proposals have one.
- A later announcement replaces an earlier one (say, the Government backing down: `applied`).
- **List them:** `GET /budget/:year/proposals?implementation=not_applied` (its `total` is the N in
  "As N propostas que o Governo diz que não vai aplicar").
- **`statements` doesn't replace this.** The news matching runs up to 30 days after a
  proposal's last vote. An article about the announcement can be linked to a proposal, and the
  minister's words then show in `statements` (as `speaker`, usually with no `party`), but only
  when the article's title or summary names that measure. An announcement about "5 normas"
  usually names one or two of them, and it never gives a status.

New notes arrive with a deploy, and the site is told to refresh (tag `budget`) when they change.

All four answers are public and cached for 5 minutes. The site is told to refresh (tag
`budget`, `docs/revalidate.md`) whenever the parliament's file changes.
