# Elections API (every national election and referendum since 1975)

Base URL: `/api/v2`. Spec at `/docs`.

Official results from the Ministry of Internal Administration (www.eleicoes.mai.gov.pt),
for every place: the whole country, districts, municipalities and, for juntas de freguesia,
parishes. Use it for an elections menu, result pages with maps, and drill-down from the
country to a town.

| Type | Elections | Bodies (`organ`) |
|---|---|---|
| `legislativas` | 1975 (Constituinte), 1976, 1979, 1980, 1983, 1985, 1987, 1991, 1995, 1999, 2002, 2005, 2009, 2011, 2015, 2019, 2022, 2024, 2025 | `AR`: Assembleia da República |
| `europeias` | 1987, 1989, 1994, 1999, 2004, 2009 (`PE`), 2014, 2019 (`EUR`), 2024 (`PE`) | European Parliament |
| `presidenciais` | 1976, 1980, 1986 (two rounds), 1991, 1996, 2001, 2006, 2011, 2016, 2021, 2026 (two rounds) | `PR` |
| `autarquicas` | 2013, 2017, 2021, 2025 | `CM` câmara, `AM` assembleia municipal, `AF` assembleia de freguesia |
| `regionais` | Açores: 1976–2024, every election. Madeira: 1976–2025, every election | `ALRAA` (Açores), `ALRAM` (Madeira) |
| `referendo` | 1998 (aborto), 1998 (regionalização), 2007 (aborto) | `RN`; the regionalização had a second question, `RN2` |

Not yet available: autárquicas before 2013.

Election ids are `<type>-<year>`, e.g. `legislativas-2025`. Regionais add the region
(`regionais-acores-2024`, `regionais-madeira-2025`), referendums the subject
(`referendo-1998-ivg`, `referendo-1998-regionalizacao`, `referendo-2007-ivg`), and second rounds
end in `-2a-volta` (`presidenciais-1986-2a-volta`).

### The archive: elections from the CNE's official maps

Everything before the results site (2011), and everything it never covered (regionais,
referendums), comes from the CNE's official maps (*mapas oficiais*), with every rectification
applied. `sourceUrl` is the map itself (a PDF). Figures are as published; a handful of obvious
misprints, which the map's own other figures correct (a row's percentage, the column total),
are fixed, with a comment by the election in `src/elections/archive/`.

- **Depth:** most have the whole electorate only (`deepestLevel: "country"`: no map, no
  drill-down). **Europeias 1999, 2004 and 2009** also have every district, the Açores, Madeira
  and abroad: `deepestLevel: "district"`, so they get the district map. The top place's
  children are `LOCAL-500000` (Território nacional) and `FOREIGN-600000` (Estrangeiro).
- **Presidenciais 1976–2006:** `list` is the name the candidate was known by ("Ramalho Eanes",
  "Mário Soares"), `name` their full name. `partySlugs` is empty: candidates, not parties
  (colour them neutrally, as for 2011 on). 1986 went to a second round (Soares beat Freitas do
  Amaral), so it has two elections, like 2026.
- **Regionais:** the top place is the region (`LOCAL-400000` Açores, `LOCAL-300000` Madeira),
  not the country. **Madeira 1976–2004** elected its deputies by municipality, so those years
  have the 11 municipalities (`deepestLevel: "municipality"`, with seats per municipality, and
  `/dhondt?place=LOCAL-310300` works for Funchal). Since 2007 Madeira is a single círculo. The
  Açores' círculos are islands, which aren't places yet: region totals only. `turnout.totalMandates` is the assembly's size, which changed over time, so
  draw the hemicycle from it. `mandates` is each list's total seats, the Açores' compensation
  círculo included (since 2008).
- **Referendums:** `lists` are the answers, `Sim` and `Não`; `validPct` is the headline figure.
  `election.questions` has the question asked, by organ: show it. None reached 50% turnout, so
  none was binding (say so). The 1998 regionalização asked two questions: `RN`, the general
  one, everywhere; `RN2`, about the voter's own region, only on the mainland (so its
  registered voters are fewer). Switch with `?organ=RN2`. On the RN2 count, blank means blank
  answers to that question.
- `podium` (in `GET /elections`): the top three, for cards that show more than the winner.

### Legislativas 1975–2009 (whole country only)

These come from the CNE's official maps (*mapas oficiais*) rather than the MAI site, and only
the national totals exist: the response has the same shape as other elections, but
`deepestLevel` is `country`, `place.key` is `GLOBAL-990000` and `children` is empty. Don't
offer a map or a drill-down for these.

- `legislativas-1975` is named **"Assembleia Constituinte 1975"**: it elected the assembly that
  wrote the Constitution, not a parliament. Keep it in the seats animation, but label it.
- `turnout.totalMandates` changes over time: **250** in 1975 (one more seat went to Macau,
  listed as ADIM) and 1979–1987, **263** in 1976, **230** since 1991. Draw the hemicycle
  from `totalMandates`, not a fixed 230.
- Before 1979 blank votes were counted with the null ones, so `blank` is `0` for 1975 and 1976.
- `list` is the acronym printed on the ballot (`PPD` in 1975, `PPD/PSD` later, `AD`, `APU`,
  `FRS`, `CDU`/`PCP-PEV`, `B.E.`…). Use `partySlugs` to colour and link: `AD` is
  `["psd","cds-pp","ppm"]`, `APU` is `["pcp"]` (`["pcp","pev"]` from 1983), `FRS` is `["ps"]`,
  `PCP-PEV` is `["pcp","pev"]`. Parties that no longer exist (UDP, PRD, MDP/CDE, PSN…) have
  `partySlugs: []`: show them by `name` in a neutral colour.
- In 1979 and 1980 the PSD and CDS ran alone in the Azores and Madeira, so those years have
  both an `AD` row and separate `PSD` and `CDS` rows.
- Figures are exactly as published. In a few maps the lists plus blank and null votes are
  off from `voters` by a handful of votes (2002 is the worst, 804); percentages are worked
  out from the published figures.

## `GET /elections?type=`

The elections menu, newest first.

```jsonc
{
  "items": [{
    "id": "legislativas-2025",
    "type": "legislativas",
    "name": "Legislativas 2025",
    "date": "2025-05-18",
    "organs": ["AR"],                   // the first one is the main body
    "sourceUrl": "https://www.eleicoes.mai.gov.pt/legislativas2025/",
    "turnout": { "registered": 10850000, "voters": 6340000, "turnoutPct": 58.23,
                 "blank": 80000, "null": 90000, "totalMandates": 230 },
    "winner": { /* a list result, see below */ },
    "podium": [ /* the top three list results, winner first */ ],
    "questions": null,                  // referendums: { "RN": "Concorda com…?" }
    "imported": true                    // false while the import is still running
  }]
}
```

### New fields

- `deepestLevel`: `country`, `district`, `municipality` or `parish`: the most detailed level
  with results. Show the map and the drill-down only to that level.
- `round`: presidenciais only, `1` or `2`. Second rounds have ids ending in `-2a-volta`:
  2026 is `presidenciais-2026` (18 January) and `presidenciais-2026-2a-volta` (8 February,
  Seguro against Ventura). Earlier presidential elections had a single round.
- `upcoming: [{ type, name, year, date, confirmed, imported: false, window, basis }]`: the next
  election of each kind, soonest first, including regionais in the Açores and Madeira. None has
  an official date yet (`date: null`, `confirmed: false`). `window` says when the law requires
  it, in Portuguese, for "Próximas eleições". We set `date` when the decree comes out.
- Lists that the source names "-" now use their acronym.

## `GET /elections/:id?organ=` and `GET /elections/:id/places/:key?organ=`

Results in one place, plus the places inside it, ready for a map. Without a place, you get
the top level: the total including votes abroad (`GLOBAL-990000`) or, for autárquicas,
mainland and islands (`LOCAL-500000`). `organ` defaults to the main body; send it to switch
between câmara, assembleia municipal and freguesia.

```jsonc
{
  "election": { "id": "legislativas-2025", "type": "legislativas", "name": "…", "date": "…", "organs": ["AR"], "sourceUrl": "…" },
  "organ": "AR",
  "place": { "key": "LOCAL-010100", "name": "Águeda", "level": "municipality", "dicofre": "0101" },
  "breadcrumb": [                      // from the top down, for "Total › Território nacional › Aveiro"
    { "key": "GLOBAL-990000", "name": "Total", "level": "global", "dicofre": null }, "…"
  ],
  "turnout": { "registered": 40000, "voters": 23000, "turnoutPct": 57.5, "blank": 300, "null": 250, "totalMandates": null },
  "lists": [{                          // most votes first
    "list": "PPD/PSD.CDS-PP",          // as on the ballot (a candidate's name in presidenciais)
    "name": "AD - COLIGAÇÃO PSD/CDS",  // autárquicas: the list's local name ("Viva Cascais")
    "partySlugs": ["psd", "cds-pp"],   // our parties in it: use for colours and links; [] if none
    "coalition": true,
    "citizens": false,                 // citizens' group (independents), autárquicas
    "votes": 9000,
    "pct": 39.1,                       // of all votes, blank and null included
    "validPct": 40.4,                  // of valid votes: the usual headline figure
    "mandates": 2,                     // seats won here, when there are seats here
    "presidents": null                 // autárquicas: câmaras/juntas won inside this area
  }],
  "children": [{                       // alphabetical; empty at the deepest level
    "key": "LOCAL-010103", "name": "Aguada de Cima", "level": "parish", "dicofre": "010103",
    "turnoutPct": 61.2,
    "winner": { "list": "PS", "partySlugs": ["ps"], "votes": 300, "validPct": 77.9 }
  }]
}
```

Errors: `404` for an unknown election or a place with no results; `400` for a body that the
election doesn't have (e.g. `organ=CM` in legislativas).

### Places and keys

| Level | Key | `dicofre` |
|---|---|---|
| `global` | `GLOBAL-990000` (total, with abroad) | null |
| `national` | `LOCAL-500000` (mainland and islands) | null |
| `foreign` | `FOREIGN-600000`, then `FOREIGN-800000` Europe, `FOREIGN-900000` outside Europe | null |
| `district` | `LOCAL-xx0000` (and the islands' regions) | `xx` |
| `municipality` | `LOCAL-xxyy00` | `xxyy` |
| `parish` | `LOCAL-xxyyzz` (`AUTARQUICAS2025-n` for parishes restored in 2025) | `xxyyzz` (null for restored ones) |

`dicofre` is the official INE/DGT code, which also identifies features in the CAOP map
boundaries (GeoJSON from DGT), so `children[].dicofre` can colour a map by winner.

- Legislativas, europeias and presidenciais go down to municipalities. Autárquicas go to
  municipalities for `CM`/`AM` and to parishes for `AF`.
- Parish boundaries change over time. The 2013 reform merged many parishes, and in 2025 about
  300 were restored. So a parish key that exists in 2013 may not exist in 2021.
- **Autárquicas 2025:** the site gives no official codes, so places are matched by name to
  earlier elections. The restored parishes are new: their key looks like
  `AUTARQUICAS2025-1234` and `dicofre` is `null`, so they can't be coloured on a map by
  code yet. Their results are complete.
- In autárquicas, one acronym can stand for different local lists (`PPD/PSD.CDS-PP` runs as
  "Viva Cascais" in one town and "MAIA EM PRIMEIRO" in another). `name` is the local name
  on that ballot. In national totals for such acronyms, it is the acronym itself.
- In legislativas, seats are won per district (*círculo*): `mandates` at district level
  and in the total, not at municipality level.

## `GET /elections/:id/dhondt?place=&organ=&seats=`

The seats recomputed from the votes with the d'Hondt method, which Portugal uses for
parliament, the European Parliament and câmaras municipais. Use it for a "how seats are
won" explainer, and to show how close each list came to one more seat.

`place` must elect seats: a district (*círculo*) or `FOREIGN-800000`/`FOREIGN-900000` in
legislativas, the top level in europeias, a municipality for `organ=CM`. Pass `seats` to
simulate a different number (1-250), for "what if this district had 10 deputies?".

```jsonc
{
  "election": { /* … */ }, "organ": "AR",
  "place": { "key": "LOCAL-110000", "name": "Lisboa", "level": "district", "dicofre": "11" },
  "seats": 48,
  "simulated": false,
  "matchesOfficial": true,             // always true on real data so far; null when simulated
  "lastSeat": { "list": "PAN", "quotient": 23369 },        // the quotient that won the 48th seat
  "firstLoser": { "list": "PS", "quotient": 23191.69 },    // the first one that missed out
  "lists": [{                          // most seats first
    "list": "PS", "name": "Partido Socialista", "partySlugs": ["ps"], "votes": 301492,
    "seats": 12, "officialSeats": 12,
    "quotients": [301492, 150746, 100497.33, 75373, 60298.4, 50248.67],  // votes ÷ 1…6
    "votesShortOfNextSeat": 2306       // all else equal; null if it won every seat
  }]
}
```

How to explain it: each list's votes are divided by 1, 2, 3…, and the seats go to the
largest results, one by one. A tie for the last seat goes to the list with fewer votes
(Lei Eleitoral da AR, art. 16.º). That is why small parties need many more votes per seat
in small districts: in Portalegre (2 seats) a list needs about a third of the votes, while
in Lisboa (48 seats) about 2% can be enough.

## `GET /elections/:id/candidates?place=&list=`

Who was on each list in a círculo, in order, and who got in. Available for **legislativas
2022, 2024 and 2025** and **europeias 2024**, which the results site publishes; older
elections return 404.

```jsonc
{
  "election": { /* … */ },
  "place": { "key": "LOCAL-130000", "name": "Porto", "level": "district", "dicofre": "13" },
  "circles": [ /* every círculo with lists: for a selector */ ],
  "lists": [{                          // most seats first
    "list": "PS", "name": "Partido Socialista", "partySlugs": ["ps"],
    "seats": 11,                       // draw the cut-off line after this many candidates
    "candidates": [                    // efetivos, in order
      { "position": 1, "name": "Fernando Manuel Ferreira Araújo", "elected": true, "deputyId": null },
      { "position": 12, "name": "Isabel Sofia Alves Andrade", "elected": false, "deputyId": 6710 }
    ],
    "alternates": [ /* suplentes, same shape */ ]
  }]
}
```

- `place` is required for legislativas (a district, `FOREIGN-800000` or `FOREIGN-900000`).
  Europeias have a single national list, which is the default.
- `elected` is who won a seat on election night. `deputyId` links to the deputy record
  (`GET /deputies/:id`): someone below the line with a `deputyId` took a seat later, replacing
  someone. That's worth showing ("entrou por substituição"). Elected candidates with no
  `deputyId` mostly went to the Government instead, or are spelled differently in the two
  sources.
- Names come in capitals from the source and are shown in proper case. A few particles may
  look odd ("D'ávila").
- Matching to deputies uses the full name. When spellings differ, it only matches within the
  same círculo and party, so it misses a few rather than linking the wrong person.

## `GET /places/:key`

A place with its parent and children, plus who represents it (mayor, council, deputies),
recent results and contracts. See `docs/places-api.md`.

## Page ideas

- **Menu:** `GET /elections`, grouped by `type`, with the winner's colour and turnout.
- **Election page:** bar of `lists` (seats for AR/PE, `validPct` otherwise), map of
  `children` coloured by `winner.partySlugs[0]`, click to drill down.
- **Compare:** fetch the same place in two elections (e.g. `legislativas-2024` and
  `legislativas-2025`) and show the swing.
