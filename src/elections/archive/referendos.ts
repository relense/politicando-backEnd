import type { ArchiveElection } from "./index.js";

/*
 * National referendums, from the CNE's maps. The questions are the ones the Assembleia da República
 * put (the maps don't print them). None reached 50% turnout, so none was binding.
 */
export const ARCHIVE_REFERENDOS: ArchiveElection[] = [
  // Mapa Oficial n.º 2/98 (Diário da República, I série-A, n.º 183, 10-8-1998).
  // The map does not print the question; the text given is the official referendum question (Resolução da AR that called the referendum), not read from the map.
  // Turnout 31,9% (below 50%), so the result was not binding.
  {
    id: "referendo-1998-ivg", type: "referendo", name: "Referendo sobre a despenalização do aborto 1998", date: "1998-06-28",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_rn_2_98.pdf",
    organ: "RN", top: "GLOBAL-990000", registered: 8496089, voters: 2709503, blank: 29057, null: 15562, seats: null,
    question: "Concorda com a despenalização da interrupção voluntária da gravidez, se realizada, por opção da mulher, nas 10 primeiras semanas, em estabelecimento de saúde legalmente autorizado?",
    lists: [
      { list: "Não", name: "Não", partySlugs: [], coalition: false, votes: 1356754, mandates: null },
      { list: "Sim", name: "Sim", partySlugs: [], coalition: false, votes: 1308130, mandates: null },
    ],
  },
  // Uses Declaração n.º 1/99 (Diário da República, I série-A, n.º 26, 1-2-1999; resultados_rn_4_98_rectificacao.pdf), which republished Mapa Oficial n.º 4/98 (resultados_rn_4_98.pdf, DR n.º 294, 22-12-1998) under Acórdão do Tribunal Constitucional n.º 1/99. Corrected figure: Região de Lisboa e Setúbal 'Sim' on question 2 = 447 898 (the original map printed 447 989, which did not add up). The question-1 national figures are identical in both maps.
  // Per the map's note, the 'blank' figures are blank answers to each question; the general count of fully blank ballots was not supplied by the assembleia de apuramento geral.
  // question2 has no national total on the map: its registered/voters/blank/null/Sim/Não are the sum of the eight mainland regions printed (computed by us). The regional question was only put on the mainland, so question2.registered (8 245 270) is lower than question 1's (8 640 026, which includes the Açores, Madeira and abroad). Per-region figures are in question2.regions.
  // Turnout 48,12% (below 50%), so the result was not binding.
  {
    id: "referendo-1998-regionalizacao", type: "referendo", name: "Referendo sobre a regionalização 1998", date: "1998-11-08",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_rn_4_98_rectificacao.pdf",
    organ: "RN", top: "GLOBAL-990000", registered: 8640026, voters: 4157447, blank: 96501, null: 76395, seats: null,
    question: "Concorda com a instituição em concreto das regiões administrativas?",
    lists: [
      { list: "Não", name: "Não", partySlugs: [], coalition: false, votes: 2530802, mandates: null },
      { list: "Sim", name: "Sim", partySlugs: [], coalition: false, votes: 1453749, mandates: null },
    ],
    second: { organ: "RN2", question: "Concorda com a instituição em concreto da região administrativa da sua área de recenseamento eleitoral?", registered: 8245270, voters: 4040718, blank: 133863, null: 73966, seats: null, lists: [
      { list: "Sim", name: "Sim", partySlugs: [], coalition: false, votes: 1383549, mandates: null },
      { list: "Não", name: "Não", partySlugs: [], coalition: false, votes: 2449340, mandates: null },
    ] },
  },
  // Mapa Oficial n.º 1/2007 (Diário da República, 1.ª série, n.º 43, 1-3-2007).
  // The map does not print the question; the text given is the official referendum question (Resolução da AR n.º 54-A/2006), not read from the map.
  // Turnout 43,57% (below 50%), so the result was not legally binding; the law was changed afterwards.
  {
    id: "referendo-2007-ivg", type: "referendo", name: "Referendo sobre a despenalização do aborto 2007", date: "2007-02-11",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_rn_1_2007.pdf",
    organ: "RN", top: "GLOBAL-990000", registered: 8814016, voters: 3840176, blank: 48094, null: 25884, seats: null,
    question: "Concorda com a despenalização da interrupção voluntária da gravidez, se realizada, por opção da mulher, nas primeiras 10 semanas, em estabelecimento de saúde legalmente autorizado?",
    lists: [
      { list: "Sim", name: "Sim", partySlugs: [], coalition: false, votes: 2231529, mandates: null },
      { list: "Não", name: "Não", partySlugs: [], coalition: false, votes: 1534669, mandates: null },
    ],
  },
];
