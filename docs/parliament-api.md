# Parliament API (hemicycle page)

Base URL: `/api/v2` (locally `http://localhost:4000/api/v2`). The live OpenAPI spec is at `/docs`.
All data comes from the Assembleia da República's open data and is refreshed daily.
Text fields are stored as received: escape them when rendering.

## Seats: official blocks, estimated chairs

- **Known, official:** which party owns each of the 230 seats. The map is in
  Deliberação n.º 5-PL/2025 (approved 18 June 2025).
- **Not published:** which deputy sits in which chair. Each group decides that
  internally, so the backend **estimates** it. Within each party's official block the most
  important deputies take the front rows, nearest the middle of the block. Importance comes
  from party leaders, parliamentary group leaders, Mesa and committee posts, the Comissão
  Permanente and seniority. Every seat has a deputy.
- Estimated seats have `estimated: true` on the seat and `seatEstimated: true` on the deputy.
  Say so in the UI, e.g. "Lugar aproximado". If real seating data arrives, those flags turn
  `false` and no API change is needed.
- **Deputies outside any group (não inscritos), `group: "Ninsc"`, `party: null`:** someone
  who left their party's group, like Bruno Nunes leaving the Chega's in December 2026. They
  keep their seat, their vote and their mandate; they just belong to no group. The map has no
  block for them, so they take the seat their old group left empty (estimated, like the
  rest). That seat then carries `group: "Ninsc"` and `party: null`: colour it as "Não
  inscrito", not as the party whose block it's in. They count for everything a deputy counts
  for: the 230, majorities (116), their own vote in every division.
- **Party leaders sit in front from the deploy that changes the list:** the estimate is redone
  on every deploy, not only at the daily sync.
- `positions` lists a deputy's official posts, most important first (e.g. "Líder do grupo
  parlamentar", "Presidente da Comissão de Saúde"). These are good for the seat tooltip.

## `GET /parliament`

One call with everything the hemicycle needs.

```jsonc
{
  "legislature": "XVII",
  "updatedAt": "2026-11-15T07:32:10.813Z",        // last parliament sync
  "seatMap": {
    "source": "Deliberação n.º 5-PL/2025",
    "width": 1,
    "height": 0.6223,                              // x is 0..1, y is 0..height
    "seats": [
      { "number": 1, "group": "PCP", "party": "pcp", "x": 0.2809, "y": 0.6186, "deputyId": 817, "estimated": true }
      // 230 seats
    ]
  },
  "groups": [                                      // left to right, as in the chamber; Ninsc last
    { "group": "PS", "party": { "slug": "ps", "acronym": "PS", "name": "Partido Socialista" }, "seats": 58 },
    { "group": "Ninsc", "party": null, "seats": 1 }  // não inscritos, when there are any
  ],                                               // seats: the group's sitting deputies (was: its block on the map)
  "deputies": [                                    // the 230 sitting deputies, by name
    {
      "id": 7341,                                  // parliament's ID, stable for life
      "name": "Francisco César",
      "group": "PS",                               // as the parliament writes it
      "party": "ps",                               // our party slug (null for independents)
      "constituency": "Açores",
      "seat": 19,
      "seatEstimated": true,                       // seat estimated by importance, not official
      "positions": ["Líder do grupo parlamentar"], // official posts, most important first
      "parliamentRole": null,                      // e.g. "Vice-Presidente"
      "photoUrl": "https://cdn.politicando.pt/img/3f9a….webp"
    }
  ],
  "initiativeCounts": { "approved": 620, "rejected": 853, "in_progress": 859, "withdrawn": 29 }
}
```

How to draw it:
- The map is drawn as the public sees the chamber: left-wing parties on the left, the
  back row at `y = 0`, the rostrum and front rows at large `y`. Use `x, y` as floor
  positions for the 3D view. Distance from `(0.5, ~0.62)` approximates the row, if you
  want to raise the back rows.
- Colour each seat by `party`, the same slug used across the API and the frontend.
- `group` uses the parliament's acronyms (`CH`, `L`, `BE`). Use `party` for links and
  colours.
- `gender`: `"M"`, `"F"` or `null`, from the parliament's records (every deputy has it). Use
  it for "Deputado" / "Deputada", "eleito" / "eleita".

**Photos** come from our CDN (`https://cdn.politicando.pt/img/<hash>.webp`): parlamento.pt's
portrait shrunk to a WebP of at most 512 px (~20 KB), cached for a year. A photo that hasn't been
copied yet (a new deputy, the day they appear) is still parlamento.pt's address, a slow ~0.5 MB
PNG: handle both. The same goes for every person's `photoUrl` (Government, President, party
leaders) and the podcast's `imageUrl`: see `docs/cdn.md`.

## `GET /deputies/:id`

```jsonc
{
  // ...the same fields as in /parliament, plus:
  "fullName": "Francisco Miguel Vital Gomes do Vale César",
  "partyInfo": { "slug": "ps", "acronym": "PS", "name": "Partido Socialista" },
  "situation": "Efetivo",                          // or "Suspenso(Eleito)", "Renunciou"...
  "active": true,                                  // sitting now
  "gender": "M",
  "birthDate": "1978-11-11",
  "profession": "Economista (não inscrito na ordem)",
  "education": [{ "course": "Economia", "completed": true }],
  "roles": [{ "title": "Presidente do PS-Açores", "current": true }],
  "committees": [{ "name": "Comissão de Agricultura e Pescas", "acronym": "CAPes",
                   "membership": "Suplente", "role": null }],
  "pastLegislatures": ["XVI", "XV"],
  "positionDates": [                               // one per entry of `positions`, same titles, same order
    { "title": "Secretário-Geral do Partido Socialista", "since": "2025-06-28", "source": "https://www.rtp.pt/…" },
    { "title": "Líder do grupo parlamentar", "since": "2025-06-03", "source": "https://www.parlamento.pt/DeputadoGP/Paginas/Biografia.aspx?BID=2105" },
    { "title": "Membro da Comissão Permanente", "since": null, "source": null }
  ],
  "links": [                                       // from Wikidata, by the parliament's own ID; [] when none
    { "network": "Website", "url": "https://…" },  // order: Website, Wikipedia, X, Instagram, Facebook, Wikidata
    { "network": "Wikipedia", "url": "https://pt.wikipedia.org/wiki/…" },
    { "network": "Wikidata", "url": "https://www.wikidata.org/wiki/Q…" }
  ],                                               // put every url in the JSON-LD Person's sameAs
  "initiatives": { "total": 20, "approved": 1, "latest": [/* 10 initiative summaries */] },
  "articles": [/* the 10 latest news articles about them, same shape as /articles */],
  "asOf": "2026-12-09T07:04:11.000Z"              // new: data as of the last parliament sync; null before the first
}
```

`positionDates` says since when each current post is held, with the source that gives the day:

- The party post (Presidente, Secretário-Geral, Porta-voz…, co-leaders included): `since` and
  `sinceSource` from the curated leaders list (`src/parties/leaders.ts`).
- Group, Mesa and committee posts: the start date (`carDtInicio`) of the open post in the
  parliament's "Composição dos Órgãos" file, with the deputy's page on parlamento.pt as `source`.
- `since` and `source` are both `null` when no source gives the day: show the post alone. A date
  never comes without its source.
- The parliament's dates appear after the first parliament sync that has them.

`birthDate` is the parliament's (null when it doesn't publish one). Each mandate change
(suspension, resignation, end of mandate, return) is in the deputy's timeline on
`GET /people/deputy/:id/path` (see people-api.md), newest first, with a `status`.

404 if the ID is unknown. Deputies who left (resigned, suspended) still have a profile
with `active: false`.

## `GET /initiatives`

The "diplomas" section. Newest activity first, paginated like `/articles`.

Query: `status` (`approved` | `in_progress` | `rejected` | `withdrawn`), `party`
(author party slug), `deputy` (author deputy ID), `type` (e.g. `Projeto de Lei`),
`presidency` (`pending` | `promulgated` | `vetoed`: what the President did),
`topic` (a slug from `GET /initiatives/topics`),
`coverage` (`none` | `some`: whether any news was found about it), `cursor`, `limit`
(1-50, default 10). Returns `{ items, nextCursor }`.

- "Up for discussion" = `status=in_progress`.
- "Approved" = `status=approved`. `publishedAt` is set once it's published in the
  Diário da República.

```jsonc
{
  "id": 315671,
  "type": "Proposta de Lei",
  "number": "37",
  "title": "Orçamento do Estado para 2026",
  "status": "approved",
  "phase": "Lei (Publicação DR)",                  // latest stage, in Portuguese
  "phaseDate": "2025-12-30",
  "submittedAt": "2025-10-09",
  "publishedAt": "2025-12-30",
  "textUrl": "https://app.parlamento.pt/webutils/docs/doc.pdf?path=...&fich=...&Inline=true",   // or null
  "pageUrl": "https://www.parlamento.pt/ActividadeParlamentar/Paginas/DetalheIniciativa.aspx?BID=315671",
  "authors": {
    "parties": [],                                 // [{ slug, acronym, name }]
    "deputies": [],                                // [{ id, name, party }]
    "other": "Governo"                             // or a regional assembly, citizens...
  },
  "lastVote": {                                    // null if never voted
    "date": "2025-11-28", "phase": "Votação final global", "result": "Aprovado", "unanimous": false,
    "favor":      [{ "party": "psd", "count": null, "deputies": 89 }, { "party": "cds-pp", "count": null, "deputies": 2 }],
    "against":    [{ "party": "chega", "count": null, "deputies": 60 }, { "party": "ps", "count": 1, "deputies": 1 }],
    "abstention": [{ "party": "ps", "count": null, "deputies": 57 }],
    "absent": []
  },
  "presidency": {                                  // null until parliament sends it to Belém
    "status": "promulgated",                       // pending | promulgated | vetoed
    "sentAt": "2025-12-18", "promulgatedAt": "2025-12-22", "vetoedAt": null,
    "by": "Marcelo Rebelo de Sousa"                // President who decided (or is deciding)
  },
  "coverage": { "articles": 8, "sources": 6, "lastAt": "2026-11-14T20:20:00.000Z" },
  "topics": [{ "slug": "impostos", "label": "Impostos" }],   // [] when none fits
  "plain": {                                       // plain-language reading, see below
    "title": "Orçamento do Estado para 2026",
    "type": { "label": "Proposta de lei do Governo", "explainer": "Uma lei nova…", "makesLaw": true },
    "status": { "label": "Aprovada e publicada", "stage": "published" }
  }
}
```

**Official links.** Both open parlamento.pt: open them in a new tab.

- `pageUrl` (always set): the initiative's page on parlamento.pt, built from its `id`. The
  parliament addresses these pages by the same ID in every legislature. Show «Ver no site do
  Parlamento ↗».
- `textUrl` (or `null`): the PDF of the initiative's text, as submitted. Show «Ler o texto
  oficial ↗» when it's set. The open data stopped linking the text, so the daily parliament sync
  reads it from the initiative's page (the «Texto» / «Texto da iniciativa» attachment), newest
  first. It can be `null` for a few days after an initiative is submitted, or while older
  initiatives are being filled in. A page without a text is read again after a week.

`lastVote` is the latest vote, with the same lists as `votes` on `GET /initiatives/:id` (below),
each entry with `deputies`, how many deputies it stands for, so the vote can be drawn as one bar:

- `count` when the record gives one ("1 PS deputy voted against").
- For a whole group (`count: null`): the group's deputies sitting on the day of the vote, less
  those of its deputies listed elsewhere in the same vote. Above, PS had 58: 1 against, 57 abstained.
  Someone who changed group counts with the group they sat for that day.
- `null` when it isn't known: a group we have no seats for that day, or a record that lists one
  group whole under two positions. Leave the bar out then and show the acronyms only.
- Within each list, most deputies first (`null` last).
- A unanimous vote recorded without a breakdown has empty lists: show "Unanimidade".

These are the deputies a group had, not a head count of who was in the room: the parliament
doesn't record absences one by one.

`presidency` is the President's decision, taken from the parliament's own stages. Status
is the latest: a law that was vetoed, passed again by parliament and then promulgated
shows `promulgated`, but keeps `vetoedAt`. Show "vetado e depois promulgado" when both
dates are set.

**One initiative, several decrees.** Sometimes one initiative becomes several decrees, each
decided on its own. For example, initiative 315160 became the Nationality Law (decree 48,
promulgated) and a Penal Code change (decree 49, vetoed). Then:

- `presidency.decrees` lists each current decree: `{ number: "48/XVII", status, sentAt, promulgatedAt, vetoedAt }`.
  A decree that was vetoed and later passed again under a new number isn't listed.
- `status` is `promulgated` if any of them became law. Otherwise it's `pending` if any is still
  in Belém, and `vetoed` only if all were vetoed.
- `partial: true` means they ended differently. Show e.g. "Promulgada em parte: 1 de 2 decretos
  vetado", rather than "Vetada" or a bare "Promulgada".

`decrees` and `partial` are left out for a single decree. Only parliament decrees appear here; Government decrees don't pass through
the parliament's data. More in `docs/presidency-api.md`.

`coverage` is how much news we found about it. See "News about an initiative" below
for how approximate that is.

What the statuses mean:
- `approved`: passed its final vote, or published.
- `rejected`: its latest deciding vote failed.
- `in_progress`: everything else, including bills approved "na generalidade" that are
  still in committee.
- `withdrawn`: the authors withdrew it.

### Easy to understand: `plain` and `topics`

Every initiative summary, here and on deputy and President pages, has a `plain` reading
for readers who don't know parliamentary jargon. It comes from fixed rules, with no AI, so
it is predictable but never smarter than the title.

- `plain.title`: the title without the legal boilerplate. Parentheses citing the laws it
  changes are dropped, and so are trailing ", alterando a Lei n.º…" / ", procedendo à
  terceira alteração…" clauses. "Procede à alteração do Decreto-Lei n.º X, que define Y"
  becomes "Altera a lei que define Y". Show it as the headline, with `title` as the full
  official title underneath or on the detail page.
- `plain.type`: what this kind of initiative is. `label` replaces the official type name
  ("Projeto de Resolução" → "Recomendação"). Put `explainer` in a tooltip or an info box.
  `makesLaw: false` means approving it changes no law: a recommendation to the Government
  or an internal decision. Worth a visible hint, because approved recommendations are
  often mistaken for laws.
- `plain.status`: where it stands, in one phrase. `stage` is for icons or a progress bar:

| `stage` | Meaning |
|---|---|
| `submitted` | Entered, waiting to be debated |
| `committee` | Being examined by a committee |
| `consultation` | Public consultation, or waiting for an opinion (e.g. the autonomous regions) |
| `debate` | Scheduled or being debated in plenary |
| `approved_in_principle` | Passed the first vote (*generalidade*); the details are being worked out |
| `approved` | Passed its final vote |
| `awaiting_president` | Sent to the President, who hasn't decided yet |
| `vetoed` | Vetoed by the President |
| `promulgated` | Promulgated, waiting for publication |
| `published` | Published in the Diário da República (for recommendations: approved) |
| `rejected` / `not_admitted` / `withdrawn` | Ended without approval |

- `topics`: subjects found in the title by keyword, such as Habitação, Saúde or Impostos.
  About one in five initiatives fits none: show them under "Outros".

### Stage, search, sort and counts (new)

- `?stage=` filters by the step on the law's path: `submitted` (Entregue), `debate` (Em
  debate), `approved` (Aprovada), `president` (No Presidente), `vetoed` (Vetada), `published`
  (Lei), `rejected` (Rejeitada), `withdrawn` (Retirada). Each summary has the same key in
  `plain.status.group`.
- `?q=` searches title words (Portuguese stemming, so "habitação" finds "habitacional"), part
  of the title ignoring case and accents ("acessiv" finds "acessível"; before, accents had to
  match), or the exact number ("78").
- `?sort=newest|oldest` by latest activity. The cursor works both ways.
- The response now has `total` (everything matching the filters) and `stages:
  [{ key, label, plain, count }]`. Stage counts apply every filter **except** `stage`, so tabs
  keep their numbers when one is selected.
- `plain.title` is now `null` when there's nothing to simplify (about 90% of titles). Show
  the official title then, without repeating it.

### Presidency fields (new)

- `promulgationRecorded: false`: parliament's record skips the promulgation, but the law was
  published in the Diário da República, so it was promulgated. `promulgatedAt` is null then;
  show the publication date (`publishedAt`). Initiative 78 was one of these: it showed as
  "pending" for months but became law on 19 August 2026.
- `vetoKind`: `political` (the President's own objection) or `unconstitutionality` (after a
  Constitutional Court ruling), for the latest veto. `constitutionalCourt: [{ ruling, url }]`
  links the rulings.
- `vetoes: [{ date, kind, constitutionalCourt }]`: every veto, oldest first. The nationality
  law was vetoed after rulings 1133/2025 and 1134/2025, passed again, and vetoed again
  politically.
- **Not available:** when a law is *sent* to the Constitutional Court. Parliament's data only
  shows the ruling, cited on the veto. So while a decree is pending we can't tell if the
  deadline is paused. Show "à espera" with the date it arrived, without calling it late.

## `GET /initiatives/topics`

```jsonc
{ "items": [{ "slug": "habitacao", "label": "Habitação e urbanismo", "count": 105 }, …],  // fixed order
  "untagged": 492 }
```

Use it for topic chips. Then `GET /initiatives?topic=habitacao`.

## `GET /initiatives/:id`

The summary above plus `legislature`, `articles` (the 10 latest news articles about it),
`summary` («O que propõe», below) and every vote:

```jsonc
"summary": {                                      // null until there's a text to write it from
  "text": "Propõe reconhecer a profissão de bombeiro como de risco e desgaste rápido, com acesso à aposentação antecipada sem penalização…",
  "source": "https://app.parlamento.pt/webutils/docs/doc.pdf?path=…",   // the document it was written from (textUrl)
  "generated": true,                              // written by AI: say so discreetly
  "updatedAt": "2026-12-14"
}
```

- `text`: two or three short neutral sentences in European Portuguese on what the initiative
  proposes ("Propõe…", "Recomenda ao Governo…", "Dá assentimento…"), written by Claude Haiku
  from the first pages of its official text. Nothing that isn't in the text; no judgement.
- `null` while the initiative has no `textUrl` yet, or its text couldn't be read (a scan). The
  daily parliament sync writes up to 150 a day, newest first.
- No «Sumário» from the Diário da República yet: we don't read it.

```jsonc
"votes": [{
  "id": "182922", "date": "2026-09-25", "phase": "Votação na generalidade",
  "result": "Rejeitado", "unanimous": false,
  "favor":      [{ "party": "ps", "count": 1, "deputies": 1 }, { "party": "livre", "count": null, "deputies": 6 }],
  "against":    [{ "party": "psd", "count": null, "deputies": 89 }],
  "abstention": [{ "party": "ps", "count": null, "deputies": 57 }],
  "absent": [],                                    // groups recorded as absent
  "named": [{ "name": "Pedro Delgado Alves", "group": "PS", "position": "favor" }]
}]
```

- Votes are recorded **by party**. `count: null` means the whole group. A number means
  only that many of its deputies (here 1 PS deputy voted for, the rest of PS abstained).
- `named` lists deputies the parliament names because they voted apart from their group.
- For one deputy's votes, use `GET /deputies/:id/votes` (below) rather than working
  them out yourself.
- `party` is our slug, or the parliament's acronym for groups we don't list
  (e.g. independents, `Ninsc`).
- `deputies` is worked out as on `lastVote` (above). Here the lists keep the record's order.

## `GET /deputies/:id/votes`

How a deputy voted, newest first, paginated (`cursor`, `limit` 1-50, default 20). Only
votes from when they were sitting are included.

```jsonc
{
  "summary": {
    "favor": 1449, "against": 292, "abstention": 568, "absent": 0, "unknown": 30, "brokeRanks": 7,
    "votesRecorded": 7,                            // new: votes with an individual record (basis "named")
    "votesInferred": 2309,                         // new: positions taken from the group or a unanimous vote
    "againstCaucus": 7                             // new: individual records that differ from the group's position
  },
  "asOf": "2026-12-09T07:04:11.000Z",              // new: the last parliament sync (null before the first)
  "items": [{
    "initiative": { "id": 377001, "type": "Projeto de Lei", "number": "412", "title": "...", "status": "approved" },
    "vote": { "id": "190221", "date": "2026-10-28", "phase": "Votação na generalidade", "result": "Aprovado" },
    "position": "favor",                            // null when not known
    "basis": "group",
    "source": "caucus",                             // new: "individual" (named), "caucus" (group/unanimous), null (unknown/absent)
    "groupPosition": "favor"                        // new: how their group as a whole voted; null when the record doesn't say
  }],
  "nextCursor": "..."
}
```

The parliament votes by group and doesn't list every deputy's vote, so `basis` says how
each position is known. Show it in the UI (e.g. "voted with PS" vs "voted apart from
their group"):
- `named`: the record names them. These are the votes where they broke ranks.
- `group`: their whole group voted this way and they weren't named as an exception.
- `unanimous`: unanimous vote, recorded without a breakdown.
- `absent`: their group was recorded as absent (`position: null`).
- `unknown`: their group split without naming who voted which way (`position: null`).

**Voting against the caucus (new):** `againstCaucus` counts only votes with an individual
record (`source: "individual"`) where the deputy's position differs from `groupPosition`.
Positions inferred from the group can never differ from it, so they're left out on purpose.
Say so next to the number, e.g. "Votou contra a bancada em 9 de 9 votos com registo
individual (as restantes 2317 posições são as da bancada)". Never present it as a share of
all votes.

A deputy who changed group during the legislature is matched, for each vote, against the
group they sat for on that day (from the parliament's group history), so a "Nome (PCP)"
exception from before a move to PS still counts as `named`. The vote lists for deputies and
parties are kept in memory between parliament syncs.

## `GET /votes` (new)

The current legislature's plenary votes, **one item per vote**, newest first. An initiative
voted several times (general principles, then the final overall vote...) has one item per
vote. With `q`, it's the site search's votes section.

| query | what |
| --- | --- |
| `q` | Optional (1–200 characters). Words in the initiative's title (Portuguese stemming, or every word ignoring case and accents, as in `GET /initiatives`), or its number: `377` or `377/XVII` |
| `limit` | 1–50, default 10 |
| `cursor` | The `nextCursor` of the previous page (400 `invalid_cursor` if it isn't one) |

When `q` is a number, votes on initiatives with that number come first. Several types share
numbers (Projeto de Lei 377 and Projeto de Resolução 377), so show `initiative.type`. Titles
that merely contain the number come after them.

Each item is a vote in the same shape as `votes` on `GET /initiatives/:id`, plus its
initiative:

`GET /votes?q=arrendamento&limit=5`:

```jsonc
{
  "items": [
    {
      "id": "136457",
      "date": "2026-11-20",
      "phase": "Votação final global",
      "result": "Aprovado",
      "unanimous": false,
      "favor": [{ "party": "psd", "count": null }, { "party": "ps", "count": null }],
      "against": [{ "party": "chega", "count": null }],
      "abstention": [{ "party": "il", "count": null }],
      "absent": [],
      "named": [],
      "initiative": { "id": 315402, "type": "Projeto de Lei", "number": "377", "title": "Regime de arrendamento acessível" }
    }
  ],
  "nextCursor": "eyJvZmZzZXQiOjV9",
  "total": 12
}
```

Link each item to its initiative's page (`initiative.id`, as in `GET /initiatives/:id`). `result` is as the parliament
writes it ("Aprovado", "Rejeitado"...).

## News about a deputy

- Every article in `/articles` now has `deputies: [{ id, name, party }]`, next to `parties`.
- `GET /articles?deputy=7341` returns the news about one deputy (404 if unknown).

Articles are linked when they mention the deputy's full parliamentary name
("Francisco César"), or a short name the press uses for party leaders ("Ventura",
"Carneiro", "Aguiar-Branco"). Common surnames only count when the article also names the
deputy's party. Other surname-only mentions aren't linked.

## News about an initiative

- Every article in `/articles` has `initiatives: [{ id, type, number, title }]`.
- `GET /articles?initiative=377352` returns the news about one initiative (404 if unknown).
- Initiatives carry `coverage`, and `GET /initiatives?status=approved&coverage=none` lists
  approved initiatives nobody wrote about.

**This is approximate, so label it in the UI** (e.g. "notícias relacionadas"). The press
almost never cites an initiative's number, so links come from shared keywords between
the article and the official title. On the first 218 articles it linked 14, about 12 of
them correctly. It misses stories that describe a law in very different words from its
title, and it only sees the 20 outlets we scan. "No coverage" means "no articles found
in our sources", not "the media ignored it".
