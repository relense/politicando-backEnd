# Parties API (party list, "by power")

Base URL: `/api/v2`. Spec at `/docs`.

## `GET /parties?sort=name|seats|votes`

Every party we follow. `sort` defaults to `name`. `seats` and `votes` put the most first,
with ties in name order.

```jsonc
[{
  "slug": "psd",
  "acronym": "PSD",
  "name": "Partido Social Democrata",
  "website": "https://www.psd.pt/",
  "assemblySeats": 89,                 // seats in parliament now: its sitting deputies, counted at every parliament sync
  "seatsAsOf": "2026-12-12",           // the day of that count
  "governmentMembers": 14,             // people in the Government in office, see below
  "lastElection": {                    // latest legislativas with results; null if it didn't run
    "id": "legislativas-2025",         // GET /elections/legislativas-2025
    "date": "2025-05-18",
    "votes": 2008437,
    "validPct": 33.15,
    "mandates": 91,
    "lists": ["PPD/PSD.CDS-PP", "PPD/PSD.CDS-PP.PPM"],
    "coalition": true,
    "byList": [                        // new: each list's own result, and who ran in it
      { "list": "PPD/PSD.CDS-PP", "votes": 1950000, "validPct": 32.1, "mandates": 89, "parties": ["psd", "cds-pp"] }
    ],
    "partners": ["cds-pp", "ppm"]      // new: the other parties it ran with; [] alone
  },
  "leader": {                          // null for parties without seats
    "name": "Luís Montenegro",
    "title": "Presidente do PSD",
    "deputyId": null,                  // set: link to /deputados/:id
    "governmentMemberId": "6d6019…",   // set: link to the Government member page
    "photoUrl": "https://…",           // null when we have no photo (BE, JPP leaders)
    "since": "2022-05-28",             // new: when they were elected to the post; null when no source says (never guessed)
    "sinceSource": "https://rr.pt/…",  // new: the news report that gives `since`
    "coLeaders": [],                   // new: who shares the post (Livre: Jorge Pinto), same fields as the leader
    "asOf": "2026-12-10",              // when the curated list was last checked
    "verifiedAt": "2026-12-01",        // new: when the leadership was last confirmed (see below)
    "verifiedHow": "site",             // new: "list" (our check), "site" (the party's own page) or "news" (a re-election report)
    "verifiedSource": "https://www.psd.pt/pt/presidente", // new: the page or report; null for "list"
    "disputed": null                   // new: { note, source } when who leads is in question (PAN)
  },
  "asOf": "2026-12-09T07:04:11.000Z"   // new: seats and votes as of the last parliament sync
}]
```

- **Coalitions:** a party that ran in a coalition gets the coalition's whole result, and
  so does each partner. PSD, CDS-PP and PPM all show the AD's 2 million votes, with
  `coalition: true`. Say "in coalition" next to these numbers rather than adding them up.
  `mandates` are the coalition's seats too; `assemblySeats` is the party's own.
- **`assemblySeats` follows the parliament:** a deputy who leaves their party's group (a "não
  inscrito", like Bruno Nunes from the Chega in December 2026) stops counting for the party the
  day the parliament records it. Deputies outside any group aren't a party, so they're not in this
  list: `GET /parliament` gives them as the group `Ninsc` (`party: null`) with the deputies, for a
  "Não inscritos" card next to the parties.
- `votes` and `validPct` are summed over every list the party ran in: the AD ran under two
  names in 2025, with PPM in the Açores.
- `governmentMembers` counts people in office whose deputy record belongs to the party.
  Members who were never deputies aren't counted, so it's a lower bound: show it as
  "at least", or only as "in Government" when it's above zero.

- `leader` is curated by hand (no open source says who leads each party), for the ten
  parties with seats. A leader can be outside parliament: Montenegro and Nuno Melo link to
  their Government pages; the BE and JPP leaders have no page of ours, so show the name only.
- **`since` (new):** show "Presidente do PSD desde maio de 2022", linking `sinceSource` (the
  report of the vote). Every date comes with its source; null (hide it) for Isabel Mendes Lopes
  and Élvio Sousa, where no source gave the day.
- **`coLeaders` (new):** Livre is led by two spokespeople, Isabel Mendes Lopes (`leader`) and
  Jorge Pinto (`coLeaders[0]`). Show both, side by side, with the same title: each co-leader now
  carries its own `title` ("Porta-voz do LIVRE"), so label it with that, never "Líder". `[]` for every
  other party. (Rui Tavares stopped being spokesperson in July 2026; the list now says so.)
- **`verifiedAt` (new):** the latest of three confirmations: our own check of the list (`asOf`,
  `verifiedHow: "list"`), the monthly read of the party's own page (`"site"`), or a news report of
  the listed leader's re-election (`"news"`). Show it small, under the leader: "Verificado a 1 de
  dezembro de 2026", linking `verifiedSource` when set ("no site do partido" / "nas notícias").
  How the list is kept current: [leadership-watch.md](leadership-watch.md).
- **`disputed` (new):** `{ note, source }` when who leads the party is in question; null otherwise.
  Today only the PAN: the Constitutional Court annulled its leadership's December 2025 election.
  Show `note` (one sentence, in Portuguese) next to the leader, with a link to `source`, and keep
  the leader shown: they still act as leader.

## `GET /parties/:slug/votes`

How the party voted in parliament, newest first. Query: `phase` (`deciding`, the default:
votes that decide an initiative such as generalidade and votação final global; or `all`),
`position` (`favor`, `against`, `abstention`, `absent`, `split`), `page`, `limit` (≤ 100).
Paging is by page number, not cursor: `total` counts the matching votes, so the number of pages is
`ceil(total / limit)`.

```jsonc
{
  "party": { "slug": "ps", "acronym": "PS", "name": "Partido Socialista" },
  "legislature": "XVII",
  "summary": { "total": 2025, "favor": 1184, "against": 282, "abstention": 550, "absent": 0, "unknown": 9, "split": 36 },
  "agreement": [                       // other parties with seats, most aligned first
    { "party": { "slug": "jpp", "acronym": "JPP" }, "compared": 1823, "same": 1108,
      "bothFavor": 900, "bothAgainst": 120, "bothAbstained": 88,   // new: same = the three added up
      "from": "2025-06-10", "to": "2026-12-05",                     // new: first and last vote compared
      "pct": 60.8 }
  ],
  "agreementDefinition": "…",          // new: the method in one Portuguese paragraph; show it under the chart
  "asOf": "2026-12-09T07:04:11.000Z",  // new: the last parliament sync
  "items": [{
    "initiative": { /* initiative summary, as in GET /initiatives */ },
    "vote": { "id": "193280", "date": "2026-10-28", "phase": "Votação final global", "result": "Aprovado", "unanimous": false },
    "position": "favor",               // favor | against | abstention | null
    "split": false,                    // part of the group voted otherwise
    "basis": "group"                   // group | unanimous | absent | unknown
  }],
  "total": 2025
}
```

- The parliament records votes **by group**, so this is the group's position. When a group
  split ("3-PS" for, "PS" abstaining), `position` is what the group as a whole did and
  `split` is true: say "a maioria absteve-se; 3 deputados votaram a favor". The deputies
  who broke ranks are in the initiative's votes (`GET /initiatives/:id`, `named`).
- `basis: "unanimous"`: approved unanimously with no breakdown, counted as favour.
  `unknown`: the party isn't in the record for that vote (e.g. it had no group then).
- `agreement` leaves out unanimous votes (or everyone would look aligned) and votes where
  either party's position is unknown or absent. `pct` is null when there's nothing to compare.
  **Both abstaining counts as agreeing**: `same = bothFavor + bothAgainst + bothAbstained`.
  Show the breakdown (e.g. a stacked bar) and `agreementDefinition`, which says so, so a high
  share made of joint abstentions isn't read as two parties voting for the same things.
  `compared`, `from` and `to` are the inputs: "1823 votações comparadas, de 10/06/2025 a 05/12/2026".
- Ideas: a "vota mais vezes com…" bar chart from `agreement`; a tab on the party page with
  the list, filtered by position; the `summary` as a stacked bar.
