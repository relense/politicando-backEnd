# Places API (for the frontend): the map of officials

Every district, municipality and parish, with who represents it and what happens there. These
per-municipality pages are among our best search pages: give each its own URL
(e.g. `/sitios/LOCAL-060300` or a slug of the name) and put them in the sitemap
(`docs/seo.md`).

Keys are the same as in the elections API: `LOCAL-` plus the 6-digit DICOFRE code
(`LOCAL-060000` is Coimbra district, `LOCAL-060300` Coimbra municipality). Base path: `/api/v2`.

## GET /places

Query: `level` (`district`, `municipality` (default) or `parish`) and optionally `parent` (a
place key). For the map:

```json
{
  "items": [
    {
      "key": "LOCAL-060300",
      "name": "Coimbra",
      "level": "municipality",
      "parentKey": "LOCAL-060000",
      "dicofre": "0603",
      "mayor": {
        "id": "ana-aragao-coimbra",                 // their page: GET /local-officials/:id
        "name": "Ana Maria Pereira Abrunhosa Trigueiros de Aragão",
        "list": "PS.L.PAN",
        "label": "AVANÇAR COIMBRA",
        "parties": ["ps", "livre", "pan"],
        "election": "autarquicas-2025"
      }
    }
  ]
}
```

- **Colour the map** by `mayor.parties[0]` (the main party of the winning list). For
  citizens' groups `parties` is empty: use a neutral "independentes" colour.
- `mayor` is only set for municipalities. All 308 have one, from the 2025 autárquicas.
- Boundaries (GeoJSON) aren't served by us. Use the official CAOP files from DGT and join
  them on `dicofre`.

## GET /places/locate

For the "Usar a minha localização" button on `/sitios`: `GET /places/locate?lat=38.72&lon=-9.14`
returns the municipality containing the point.

```json
{ "key": "LOCAL-110600", "name": "Lisboa", "level": "municipality", "parentKey": "LOCAL-110000", "dicofre": "1106" }
```

- **404** `not_found`: the point isn't in Portugal (including the open sea).
- **400** `invalid_request`: `lat` or `lon` is missing, isn't a number, or is out of range.
- Built from CAOP 2024 (DGT), the same boundaries as the frontend's maps, simplified to about
  30 m. Points up to 1.5 km outside every outline count as in the nearest municipality, so
  beaches and harbours work.
- We don't log or store the coordinates: this route is left out of the request log.
- Use the browser's location API, then navigate to `/sitios/<key>`. If the visitor declines,
  or gets 404, keep the list or map.

## GET /places/:key

The place page. The first fields are the same as before (`key`, `name`, `level`, `dicofre`,
`parent`, `children`), so existing navigation keeps working. Then:

| field | what |
| --- | --- |
| `mayor` | Municipalities: the presidente da câmara, as in `/places` |
| `juntaPresident` | Parishes: the presidente da junta, `{ name, list, label, parties, election }` (no id: they have no pages). `null` elsewhere, and when the names aren't known |
| `council` | Seats from the latest autárquicas: `{ election, organs: [{ organ, totalMandates, seats: [{ list, label, parties, votes, validPct, mandates, members? }] }], source }`. `CM` is the câmara and `AM` the assembleia municipal; for a parish, `AF` is the assembleia de freguesia. `null` if there are no seats here. See **Who was elected** below |
| `deputies` | Deputies elected by the district (círculo) the place is in: `{ circle: { key, name }, items: [{ id, name, photoUrl, party }] }`. Link each to `/deputados/:id` |
| `elections` | The latest election of each type with results here, newest first: `[{ election, name, date, organ, turnoutPct, winner: { list, label, validPct } }]`. Link to the full results at `/elections/:election/places/:key` |
| `contracts.carriedOut` | `{ count, total }`: public contracts carried out here, from BASE since 2024. Link to `/contracts?place=:key` |
| `contracts.council` | Municipalities: the câmara as a public buyer, `{ nif, name, count, total, directAwards }`. Link to `/contracts/parties/:nif`; show "ajustes diretos: N". Both are computed by the weekly contracts import job and stored. `contracts` is `null` for parishes, and until that job has run after a deploy |

Non-local places (`GLOBAL-…`, `FOREIGN-…`) still answer, with the place-specific sections
empty.

### Who was elected (`members`)

Every seat lists the people its list elected, in list order:

```jsonc
"council": {
  "election": "autarquicas-2025",
  "organs": [{
    "organ": "CM", "totalMandates": 9,
    "seats": [{
      "list": "L.PS", "label": "SIM ACREDITA", "parties": ["livre", "ps"], "votes": 24545, "validPct": 72.68, "mandates": 7,
      "members": [
        { "name": "Nuno Alexandre Martins da Fonseca", "position": 1, "role": "presidente", "localOfficialId": "nuno-fonseca-felgueiras" },
        { "name": "António Fernando da Silva Fernandes", "position": 2, "role": null, "localOfficialId": null }
      ]
    }]
  }],
  "source": { "name": "CNE, Mapa Oficial n.º 2-B/2025", "url": "https://www.cne.pt/content/eleicoes-autarquicas-2025", "asOf": "2026-08-06" }
}
```

- **Source:** the CNE's official results map of the autárquicas of 12 October 2025, with its
  rectifications (`asOf` is the latest). It covers every câmara, assembleia municipal and
  assembleia de freguesia. Cite `council.source` under the names. It shows **who was elected,
  not later substitutions** (resignations, suspensions, people who didn't take their seat):
  no open register tracks those.
- **`members` absent:** no names are loaded for this body. Keep today's note.
- **`members: []`:** the map's names for this list don't add up to its seats (the map has gaps
  in about 60 of 3,875 bodies, e.g. one name missing), so we show none rather than the wrong
  people.
- **`role`:** `"presidente"` on the first name of the most-voted list in the câmara (the mayor)
  and in an assembleia de freguesia (the junta president). Otherwise `null`. The assembleia
  municipal elects its own presidente later, so the map doesn't say who.
- **`localOfficialId`:** set only for people with a page at `/autarcas/:id`, which for now
  means mayors.
- **Names** are in title case ("Maria José de Aguiar"), converted from the map's capitals.

## GET /local-officials/search

Everyone named in `council.organs[].seats[].members`, searched by name, for the search page.

`GET /local-officials/search?q=ana%20exemplo&limit=10&cursor=…`

```jsonc
{
  "items": [
    {
      "name": "Ana Exemplo da Silva",            // title case, as in members
      "organ": "AF",                             // CM | AM | AF
      "role": "presidente",                      // "presidente" or null, as in members
      "place": { "key": "LOCAL-130312", "name": "Margaride", "level": "parish" },
      "municipality": { "key": "LOCAL-130300", "name": "Felgueiras" },  // null when the place is the municipality
      "list": "PS", "label": "Partido Socialista", "parties": ["ps"],
      "localOfficialId": null,                   // set for mayors: /autarcas/:id
      "election": "autarquicas-2025"
    }
  ],
  "total": 3,                                    // every match, not just this page
  "nextCursor": "WzEsMCwx…"                      // the next page: ?cursor=…; null on the last page
}
```

- **`q`:** every word must appear in the name, ignoring case and accents, and parts of words
  count, as on `/articles?q=`. 3 to 200 characters, or 400 `invalid_request`.
- **`limit`:** 1 to 50 per page, default 10.
- **Paging:** pass `nextCursor` back as `?cursor=` with the same `q` for the next page, in the
  same order. `nextCursor` is `null` on the last page, and `total` is the same on every page.
  A cursor that isn't one: 400 `invalid_cursor`.
- **Order:** the best name match first: the exact full name, then more whole words, then
  more word starts ("mar" starts "Marlene", but is only inside "Damaris"). On a tie, a
  presidente comes first, then CM, AM, AF, then the shorter name.
- **Coverage:** the same people, source and caveats as "Who was elected" above: the latest
  autárquicas with names (2025), the CNE's map, no later substitutions. Lists whose names don't
  add up to their seats (`members: []`) aren't searchable either.
- Mayors appear here too, with their `localOfficialId`.

## GET /local-officials/:id

A mayor's own page (presidente da câmara), from `mayor.id`. Ids are readable and stable:
first and last name plus the municipality (`carlos-moedas-lisboa`).

```jsonc
{
  "id": "carlos-moedas-lisboa",
  "name": "Carlos Manuel Félix Moedas",          // in full, as on the ballot
  "shortName": "Carlos Moedas",                  // as the news writes it: use it in the title
  "role": "mayor",
  "title": "Presidente da Câmara Municipal de Lisboa",
  "place": { "key": "LOCAL-110600", "name": "Lisboa", "level": "municipality" },
  "district": { "key": "LOCAL-110000", "name": "Lisboa", "level": "district" },
  "list": "PPD/PSD.CDS-PP", "label": "Por ti, Lisboa", "parties": ["psd", "cds-pp"],
  "election": "autarquicas-2025",                // results: /elections/:id/places/:key
  "term": { "start": "2025-10-12", "end": "2029-10-12" },  // end: when the next autárquicas are due
  "current": true,
  "otherRoles": [                                // other public roles, from our records, by full name
    { "kind": "candidate", "title": "Candidatura às Legislativas 2024", "detail": "Nº 7 da lista PPD/PSD.CDS-PP, Lisboa",
      "date": "2024-03-10", "current": false, "elected": true, "link": "/elections/legislativas-2024/candidates" }
  ],                                             // a seat in parliament shows as kind "deputy", link "/deputies/:id"
  "articles": [/* the 10 latest news naming them, as on /articles */],
  "updatedAt": "2026-11-17T20:42:04Z"
}
```

404 for unknown ids. **Page title:** "{shortName}, presidente da Câmara Municipal de {place}"
ranks for both their name and "presidente da câmara de X". In the sitemap they're kind
`local-official`. For IndexNow (`docs/seo.md`) the backend announces them as
`/autarcas/:id`; tell us if the route is different.

## What isn't there (yet)

- **Parishes restored in 2025:** about 300 parishes were split back out in 2025. They have
  results and pages, but `dicofre` is null (no code in our older data), so they can't be
  joined to boundary files by code yet.

- **Pages for vereadores, deputados municipais and junta presidents:** they're named in
  `council` (see above), but only mayors have ids and pages.
- **Substitutions after the election, portfolios (pelouros) and vice-presidents:** the official
  map doesn't have them, and no open source does.
- Mayors before 2025.
- **Mayors' photos:** no official source publishes them in one place, so `mayor` has no
  `photoUrl`. Keep showing initials.

## Page ideas

- **Município page:** the mayor up top (photo: none from the source; use the party colour and
  initials), câmara composition as a seat bar, "Quem te representa no Parlamento" with the
  district's deputies, the last results, and a contracts box ("A câmara fez N contratos,
  X% por ajuste direto").
- **Map:** `GET /places` coloured by mayor's party; click → place page.
- Text for search: "Quem governa Coimbra? Presidente da câmara, vereadores, deputados e
  contratos públicos". Every page has the data to fill a unique title and description.
