# Government API (Government page)

Base URL: `/api/v2` (locally `http://localhost:4000/api/v2`). The live OpenAPI spec is at `/docs`.
Data comes from the official Government portal, portugal.gov.pt, and is refreshed daily. It
covers the Prime Minister, ministers and secretaries of state, with past holders.
Text fields are stored as received: escape them when rendering.

Members of the Government are **not deputies**: they have their own IDs (32 hex characters,
the portal's), photos and pages. When someone was elected to this legislature and left
their seat to join the Government, `deputyId` links to their record (`GET /deputies/:id`).

## `GET /government`

One call for the whole page, ministries in protocol order (the order the portal uses).

```jsonc
{
  "government": {
    "code": "gc25",
    "name": "XXV Governo Constitucional",
    "startDate": "2025-06-05",
    "updatedAt": "2026-11-15T08:54:27.902Z"         // last sync
  },
  "primeMinister": { /* member, see below */ },
  "ministries": [
    {
      "area": "primeiro-ministro",                  // the PM's office comes first
      "name": "Primeiro-Ministro",
      "minister": { /* the Prime Minister */ },
      "secretaries": []                             // secretaries of state reporting to the PM, if any
    },
    {
      "area": "financas",
      "name": "Finanças",
      "minister": {
        "id": "f831cf8a3b3946edbd18cdf98253b3e2",
        "name": "Joaquim Miranda Sarmento",
        "title": "Ministro de Estado e das Finanças",
        "kind": "minister",                         // prime_minister | minister | secretary_of_state
        "gender": "M",                              // M | F | null
        "photoUrl": "https://edge.sitecorecloud.io/…/Joaquim-Miranda-Sarmento.jpg?h=1029&iar=0&w=800",
        "startDate": "2025-06-05",
        "endDate": null,                            // null while in office
        "deputyId": null,
        "party": "psd",                             // party slug, or null when unknown
        "partySource": "curated"                    // "deputy" | "curated" | null
      },
      "secretaries": [ /* members, kind "secretary_of_state", in the portal's order */ ]
    }
  ],
  "former": [                                       // people who left this government, latest first
    { /* member */ "name": "Maria Lúcia Amaral", "title": "Ministra da Administração Interna",
      "endDate": "2026-02-11", "areaName": "Administração Interna" }
  ]
}
```

- `minister` can be `null` if a ministry has no minister in office (e.g. between appointments).
- **Party is often unknown.** The portal doesn't publish party membership, and many members
  are independents. `party` comes from their deputy record (`partySource: "deputy"`) or from
  a short list we keep by hand, with only members whose party membership is public record
  (`"curated"`, e.g. the Prime Minister). `null` means unknown, not independent: don't infer
  it, and don't label them "Independente".
- Photos are portraits (about 800×1000) hosted by the portal. They're lighter than deputy
  photos, but still load them lazily.

### Party of members who aren't deputies

`party` comes from parliament for former deputies (`partySource: "deputy"`) or from our
curated list (`"curated"`, public record only). The new `independent: true` means public record
says they belong to no party. **`party: null` with `independent: false` means we don't know**:
show nothing rather than "independente". Six of the 17 ministers are in that state, until each
one's status is confirmed from a source.

### What each ministry and member does (new)

For readers who know nothing about politics. Each ministry in `GET /government` has:

```jsonc
{
  "area": "negocios-estrangeiros",
  "name": "Negócios Estrangeiros",
  "summary": "Trata da política externa de Portugal, das relações com outros países, das embaixadas e consulados e da política europeia.",  // or null
  "source": {                                                         // or null
    "label": "Decreto-Lei n.º 87-A/2025, artigo 11.º (orgânica do XXV Governo)",
    "url": "https://diariodarepublica.pt/dr/detalhe/decreto-lei/87-a-2025-926483751"
  },
  "aiGenerated": true,          // summary (and the members' summary) written by AI from the source: label it
  "minister": { /* member */ "summary": "Conduz a política externa e a política europeia do País." },
  "secretaries": [ { /* member */ "summary": null } ]
}
```

- Every member (minister, secretary of state, former) has `summary`: the «O que faz» line, or
  `null` when not written yet.
- **Secretaries of state** have no powers of their own: their minister (or the Prime Minister)
  delegates them by a despacho in the Diário da República, 2.ª série. Their `summary` and `role`
  are written strictly from the despacho(s) delegating in their post since they took office, and
  link to it. A secretary of state whose despacho hasn't been found stays `null` (nothing is
  guessed from the title). New and amended delegations are picked up from the Diário da
  República's daily feed (twice a day), and the texts are written again when they change.
- Where it comes from: a daily job reads the Government's organic decree-law (Decreto-Lei
  n.º 87-A/2025, and the paragraphs later decrees rewrote) from the Diário da República, and an
  AI model writes these texts strictly from the ministry's article. They're stored: the page
  never waits on the Diário da República. A text is written again only when its article or the
  post's title changes.

## `GET /government/members/:id`

```jsonc
{
  "id": "6d6019aee9774dde80cc8342401a7065",
  "name": "Luís Montenegro",
  "gender": "M",
  "photoUrl": "https://…",
  "bio": ["Luis Montenegro nasceu no Porto…", "Licenciado em direito…"],  // official, plain-text paragraphs
  "links": [{ "network": "X", "url": "https://x.com/LMontenegro_PT" }],  // the portal's own first, then Website, Wikipedia,
                                                  // X, Instagram, Facebook, Wikidata from Wikidata (by a unique exact name,
                                                  // or their deputy record). For the JSON-LD Person's sameAs
  "inOffice": true,
  "deputy": null,                                   // { id, name, party } when linked
  "positions": [                                    // every post held, latest first
    { "title": "Primeiro-Ministro", "kind": "prime_minister", "area": "primeiro-ministro",
      "areaName": "Primeiro-Ministro", "government": "gc25", "startDate": "2025-06-05",
      "endDate": null, "url": "https://portugal.gov.pt/pt/gc25/primeiro-ministro/acerca" }
  ],
  "articles": [ /* latest 10 articles naming them, same shape as /articles */ ]
}
```

Also (new):

```jsonc
  "role": {                                   // what their post does (the current one, else the last); or null
    "title": "Ministro Adjunto e da Reforma do Estado",
    "oneLiner": "Coordena as políticas que tornam o Estado e a Administração Pública mais simples, mais modernos e mais digitais…",  // «Numa frase»
    "duties": [ { "title": "Moderniza a Administração Pública", "text": "…" } ],  // 2–4 cards, «O que faz este cargo»
    "titleNote": null,                        // «Porquê "de Estado"?», or null
    "source": { "label": "Decreto-Lei n.º 87-A/2025, artigo 16.º (orgânica do XXV Governo)", "url": "https://diariodarepublica.pt/…" },
    "aiGenerated": true                       // label it
  },
  "inPractice": [                             // «Na prática», latest first, up to 10
    { "date": "2026-12-15", "text": "O Ministro da Agricultura e Mar apresenta a revisão do regime jurídico da caça…",
      "url": "https://portugal.gov.pt/pt/gc25/comunicacao/noticias/…", "sourceLabel": "portugal.gov.pt", "aiGenerated": true }
  ]
```

- `role` is `null` until the job has run, and for a secretary of state with no delegation found
  yet. A secretary of state's `source` is their despacho: `{ "label": "Despacho n.º 8869-D/2025",
  "url": "https://diariodarepublica.pt/dr/detalhe/despacho/…" }` (or the despacho's PDF on
  files.diariodarepublica.pt); with amendments, `"Despacho n.º 8869-D/2025 e Despacho n.º 120/2026"`.
  `titleNote` is always `null` for them.
- `titleNote` only where the law itself says what the word implies: for «de Estado» (the
  ministers' order in the law, and who stands in for the Prime Minister). The law says nothing
  about «Adjunto», so there's no note for it.
- `inPractice` comes from the Government's own news and communiqués on portugal.gov.pt. Each
  page says which members it's about; one that names only a ministry goes to the minister in
  office that day. Council of Ministers communiqués name no one, so they aren't here. `text` is
  one neutral sentence an AI model wrote from the page (without the Government's own praise);
  `aiGenerated: false` means it's the page's headline. Items with nothing concrete (a
  congratulation, a schedule) are left out. Every item has its `url`.

404 for an unknown ID, 400 for a malformed one.

## News

- Every article now has `government: [{ id, name }]`, the members named in it.
- `GET /articles?governmentMember=<id>` lists their news, with the usual cursor paging.
- Matching uses full names ("Joaquim Miranda Sarmento"). The Prime Minister is also matched
  as "Montenegro" when the article is political (mentions the Government, the PSD, "primeiro-
  ministro"...), but not "no Montenegro" (the country). Other short names and "o primeiro-ministro"
  on its own aren't matched, so counts are a lower bound. A name shared with a sitting deputy
  isn't matched at all, because the news would mostly be about the deputy.
