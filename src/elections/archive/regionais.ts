import type { ArchiveElection } from "./index.js";

/*
 * Regionais: the Legislative Assemblies of the Açores (ALRAA) and Madeira (ALRAM), every election
 * since 1976, from the CNE's maps. Totals for the whole region; seats are the region's total,
 * compensation círculo included.
 */
export const ARCHIVE_REGIONAIS: ArchiveElection[] = [
  // Mapa oficial published in DR I série n.º 175, 2.º suplemento, 28-07-1976 (CNE). The same PDF also holds the Madeira map; only the Açores map (Anexo A) was used.
  // The map gives blank and null votes as one figure ("votos em branco e votos nulos"): it is in "null", and "blank" is null.
  // Círculo seats are the sum of the mandates printed (the map has no per-círculo seat column): Corvo 2, Faial 4, Flores 3, Graciosa 3, Pico 4, Santa Maria 3, S. Jorge 3, S. Miguel 13, Terceira 8.
  // Lists that did not stand in a círculo (shown as –) are omitted from it.
  {
    id: "regionais-acores-1976", type: "regionais", name: "Regionais dos Açores 1976", date: "1976-06-27",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alras_1976.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 162677, voters: 109826, blank: null, null: 3180, seats: 43,
    lists: [
      { list: "PPD", name: "Partido Popular Democrático", partySlugs: ["psd"], coalition: false, votes: 59114, mandates: 27 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 36049, mandates: 14 },
      { list: "CDS", name: "Centro Democrático Social", partySlugs: ["cds-pp"], coalition: false, votes: 8291, mandates: 2 },
      { list: "PCP", name: "Partido Comunista Português", partySlugs: ["pcp"], coalition: false, votes: 2387, mandates: 0 },
      { list: "MRPP", name: "Movimento Reorganizativo do Partido do Proletariado", partySlugs: ["pctp-mrpp"], coalition: false, votes: 638, mandates: 0 },
      { list: "MES", name: "Movimento de Esquerda Socialista", partySlugs: [], coalition: false, votes: 167, mandates: 0 },
    ],
  },
  // Mapa oficial published in DR I série n.º 246 (suplemento), 23-10-1980 (CNE, 23-10-1980).
  // APU (Aliança Povo Unido) was PCP with the MDP/CDE in 1980; only the PCP is one of our parties.
  // The map prints PPD/PSD in Terceira as "01,93 %" (misprint for 51,93 %); the vote count is used as printed.
  // Corvo, PPD/PSD: the map prints 145 votes, but its own 52,52 %, the Corvo voters (238) and the regional PPD/PSD total (68 960) all give 125, so 125 is used.
  // Lists that did not stand in a círculo (shown as –) are omitted from it.
  {
    id: "regionais-acores-1980", type: "regionais", name: "Regionais dos Açores 1980", date: "1980-10-05",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alraa_1980.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 156128, voters: 120248, blank: 1214, null: 2745, seats: 43,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 68960, mandates: 30 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 32790, mandates: 12 },
      { list: "CDS", name: "Centro Democrático Social", partySlugs: ["cds-pp"], coalition: false, votes: 5379, mandates: 1 },
      { list: "APU", name: "Aliança Povo Unido", partySlugs: ["pcp"], coalition: true, votes: 3862, mandates: 0 },
      { list: "UDA/PDA", name: "Partido Democrático do Atlântico", partySlugs: [], coalition: false, votes: 2750, mandates: 0 },
      { list: "UDP", name: "União Democrática Popular", partySlugs: [], coalition: false, votes: 1924, mandates: 0 },
      { list: "PCTP/MRPP", name: "Partido Comunista dos Trabalhadores Portugueses", partySlugs: ["pctp-mrpp"], coalition: false, votes: 624, mandates: 0 },
    ],
  },
  // Mapa oficial published in DR I série n.º 257 (suplemento), 6-11-1984 (CNE, 5-11-1984).
  // Lists that did not stand in a círculo (shown as –) are omitted from it.
  {
    id: "regionais-acores-1984", type: "regionais", name: "Regionais dos Açores 1984", date: "1984-10-14",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alraa_1984.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 171027, voters: 106638, blank: 911, null: 1886, seats: 44,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 60162, mandates: 28 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 25835, mandates: 13 },
      { list: "CDS", name: "Centro Democrático Social", partySlugs: ["cds-pp"], coalition: false, votes: 8442, mandates: 2 },
      { list: "APU", name: "Aliança Povo Unido", partySlugs: ["pcp", "pev"], coalition: true, votes: 5643, mandates: 1 },
      { list: "UDA/PDA", name: "Partido Democrático do Atlântico", partySlugs: [], coalition: false, votes: 1668, mandates: 0 },
      { list: "UDP", name: "União Democrática Popular", partySlugs: [], coalition: false, votes: 1286, mandates: 0 },
      { list: "PCTP/MRPP", name: "Partido Comunista dos Trabalhadores Portugueses", partySlugs: ["pctp-mrpp"], coalition: false, votes: 764, mandates: 0 },
      { list: "PPM", name: "Partido Popular Monárquico", partySlugs: ["ppm"], coalition: false, votes: 41, mandates: 0 },
    ],
  },
  // Mapa oficial published in DR I série n.º 263 (suplemento), 14-11-1988 (CNE, 10-11-1988).
  // São Jorge figures are those obtained after the vote was repeated on 30 October 1988 in the freguesia of Santo Antão (footnote on the map).
  // Lists that did not stand in a círculo (shown as –) are omitted from it.
  {
    id: "regionais-acores-1988", type: "regionais", name: "Regionais dos Açores 1988", date: "1988-10-09",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alraa_1988.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 180214, voters: 106049, blank: 890, null: 1211, seats: 51,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 51503, mandates: 26 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 37625, mandates: 22 },
      { list: "CDS", name: "Partido do Centro Democrático Social", partySlugs: ["cds-pp"], coalition: false, votes: 7472, mandates: 2 },
      { list: "CDU", name: "Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 4053, mandates: 1 },
      { list: "PDA", name: "Partido Democrático do Atlântico", partySlugs: [], coalition: false, votes: 1409, mandates: 0 },
      { list: "UDP", name: "União Democrática Popular", partySlugs: [], coalition: false, votes: 815, mandates: 0 },
      { list: "PDC", name: "Partido da Democracia Cristã", partySlugs: [], coalition: false, votes: 470, mandates: 0 },
      { list: "PCTP/MRPP", name: "Partido Comunista dos Trabalhadores Portugueses", partySlugs: ["pctp-mrpp"], coalition: false, votes: 439, mandates: 0 },
      { list: "PPM", name: "Partido Popular Monárquico", partySlugs: ["ppm"], coalition: false, votes: 162, mandates: 0 },
    ],
  },
  // Mapa oficial published in DR I série-B n.º 247 (suplemento), 26-10-1992 (CNE, 23-10-1992). The same PDF also holds the Madeira map; only the Açores map was used.
  // AD-A (Aliança Democrática-Açores): the map does not list its member parties; it is taken as the CDS–PPM coalition (partySlugs cds-pp, ppm) — verify.
  // Lists that did not stand in a círculo (shown as –) are omitted from it.
  // The map doesn't say which parties made up AD-A, so it isn't linked to any.
  {
    id: "regionais-acores-1992", type: "regionais", name: "Regionais dos Açores 1992", date: "1992-10-11",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alras_1992.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 183477, voters: 114023, blank: 584, null: 1333, seats: 51,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 61110, mandates: 28 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 41519, mandates: 21 },
      { list: "AD-A", name: "Aliança Democrática-Açores", partySlugs: [], coalition: true, votes: 5217, mandates: 1 },
      { list: "PCP/PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 2626, mandates: 1 },
      { list: "PDA", name: "Partido Democrático do Atlântico", partySlugs: [], coalition: false, votes: 1610, mandates: 0 },
      { list: "PDC", name: "Partido da Democracia Cristã", partySlugs: [], coalition: false, votes: 24, mandates: 0 },
    ],
  },
  // Mapa Oficial n.º 3-B/96 (DR I-B n.º 246, 23-10-1996). The same PDF also holds the Madeira map; only the Açores map was used.
  {
    id: "regionais-acores-1996", type: "regionais", name: "Regionais dos Açores 1996", date: "1996-10-13",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alraa_1996.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 191477, voters: 113293, blank: 705, null: 624, seats: 52,
    lists: [
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 51906, mandates: 24 },
      { list: "PPD/PSD", name: "Partido Social Democrata", partySlugs: ["psd"], coalition: false, votes: 46449, mandates: 24 },
      { list: "CDS-PP", name: "CDS — Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 8346, mandates: 3 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 3940, mandates: 1 },
      { list: "UDP", name: "União Democrática Popular", partySlugs: [], coalition: false, votes: 983, mandates: 0 },
      { list: "PDA", name: "Partido Democrático do Atlântico", partySlugs: [], coalition: false, votes: 340, mandates: 0 },
    ],
  },
  // Mapa Oficial n.º 3/2000 (DR I-A n.º 255, 4-11-2000).
  // PPM/PDA ran as CDA — Convergência Democrática Açoriana (PPM + Partido Democrático do Atlântico); only the PPM is one of our parties.
  // The CDU (PCP/PEV) did not stand in Corvo (n. c.).
  {
    id: "regionais-acores-2000", type: "regionais", name: "Regionais dos Açores 2000", date: "2000-10-15",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alraa_2000.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 188543, voters: 100484, blank: 895, null: 862, seats: 52,
    lists: [
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 49438, mandates: 30 },
      { list: "PPD/PSD", name: "Partido Social Democrata", partySlugs: ["psd"], coalition: false, votes: 32642, mandates: 18 },
      { list: "CDS-PP", name: "CDS — Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 9605, mandates: 2 },
      { list: "PCP/PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 4856, mandates: 2 },
      { list: "BE", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 1387, mandates: 0 },
      { list: "PPM/PDA", name: "CDA — Convergência Democrática Açoriana", partySlugs: ["ppm"], coalition: true, votes: 799, mandates: 0 },
    ],
  },
  // Mapa oficial published in DR I-A n.º 259, 4-11-2004 (CNE, 26-10-2004).
  // PSD and CDS-PP ran together as "Coligação Açores" (PPD/PSD.CDS-PP; written PSD/PPD.CDS-PP in the list of elected members).
  // Lists did not stand in every círculo (n. c.); absent lists are omitted from those círculos.
  // The map prints PDA in São Miguel as 92,19 % (obvious misprint; 248 votes is about 0,46 %); the vote count is used as printed.
  {
    id: "regionais-acores-2004", type: "regionais", name: "Regionais dos Açores 2004", date: "2004-10-17",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alraa_2004.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 191127, voters: 105556, blank: 879, null: 780, seats: 52,
    lists: [
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 60140, mandates: 31 },
      { list: "PPD/PSD.CDS-PP", name: "Coligação Açores", partySlugs: ["psd", "cds-pp"], coalition: true, votes: 38883, mandates: 21 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 2942, mandates: 0 },
      { list: "BE", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 1022, mandates: 0 },
      { list: "MPT", name: "Partido da Terra", partySlugs: ["mpt"], coalition: false, votes: 369, mandates: 0 },
      { list: "PPM", name: "Partido Popular Monárquico", partySlugs: ["ppm"], coalition: false, votes: 293, mandates: 0 },
      { list: "PDA", name: "Partido Democrático do Atlântico", partySlugs: [], coalition: false, votes: 248, mandates: 0 },
    ],
  },
  // Mapa oficial published in DR 1.ª série n.º 212, 31-10-2008 (CNE, 28-10-2008).
  // First election with the Círculo Regional de Compensação (5 seats): its votes are the sum of the island círculos, so it is listed in circles with mandates only (BE 2, CDS-PP 1, PCP-PEV 1, PPD-PSD 1). Totals are the map's "Totais gerais".
  // In São Miguel the printed list votes + blank + null add up to 44 511, one more than the 44 510 voters printed; the same one-vote gap is in the regional totals (90 031 vs 90 030). Every party total equals the sum of its círculos, so the figures are as printed.
  // MPT did not stand in the smaller islands (n. c.).
  {
    id: "regionais-acores-2008", type: "regionais", name: "Regionais dos Açores 2008", date: "2008-10-19",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alraacores_2008.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 192943, voters: 90030, blank: 1685, null: 770, seats: 57,
    lists: [
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 44940, mandates: 30 },
      { list: "PPD-PSD", name: "Partido Social Democrata", partySlugs: ["psd"], coalition: false, votes: 27254, mandates: 18 },
      { list: "CDS-PP", name: "CDS — Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 7857, mandates: 5 },
      { list: "BE", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 2972, mandates: 2 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 2829, mandates: 1 },
      { list: "MPT", name: "MPT — Partido da Terra", partySlugs: ["mpt"], coalition: false, votes: 674, mandates: 0 },
      { list: "PDA", name: "Partido Democrático do Atlântico", partySlugs: [], coalition: false, votes: 627, mandates: 0 },
      { list: "PPM", name: "Partido Popular Monárquico", partySlugs: ["ppm"], coalition: false, votes: 423, mandates: 1 },
    ],
  },
  // Mapa oficial published in DR 1.ª série n.º 207, 25-10-2012 (CNE, 24-10-2012).
  // Círculo Regional de Compensação (5 seats): BE 1, CDS-PP 1, PCP-PEV 1, PPD/PSD 1, PS 1; listed in circles with mandates only (its votes are the island totals).
  // The table header prints "PPM-PND" while the legend says "PPM-PDA — Plataforma de Cidadania"; since the PDA also ran on its own list, "PPM-PND" (PPM with the Partido da Nova Democracia) was kept. PPM ran alone in Corvo.
  // Lists that did not stand in a círculo (n.c.) are omitted from it.
  {
    id: "regionais-acores-2012", type: "regionais", name: "Regionais dos Açores 2012", date: "2012-10-14",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alraa_2012_mapa.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 225127, voters: 107756, blank: 3444, null: 1319, seats: 57,
    lists: [
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 52827, mandates: 31 },
      { list: "PPD/PSD", name: "Partido Social Democrata", partySlugs: ["psd"], coalition: false, votes: 35572, mandates: 20 },
      { list: "CDS-PP", name: "CDS — Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 6110, mandates: 3 },
      { list: "BE", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 2428, mandates: 1 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 2045, mandates: 1 },
      { list: "PPM-PND", name: "Plataforma de Cidadania", partySlugs: ["ppm"], coalition: true, votes: 1066, mandates: 0 },
      { list: "MPT", name: "Partido da Terra", partySlugs: ["mpt"], coalition: false, votes: 833, mandates: 0 },
      { list: "PAN", name: "Partido pelos Animais e pela Natureza", partySlugs: ["pan"], coalition: false, votes: 680, mandates: 0 },
      { list: "PDA", name: "Partido Democrático do Atlântico", partySlugs: [], coalition: false, votes: 532, mandates: 0 },
      { list: "PTP", name: "Partido Trabalhista Português", partySlugs: ["ptp"], coalition: false, votes: 471, mandates: 0 },
      { list: "PCTP/MRPP", name: "Partido Comunista dos Trabalhadores Portugueses", partySlugs: ["pctp-mrpp"], coalition: false, votes: 343, mandates: 0 },
      { list: "PPM", name: "Partido Popular Monárquico", partySlugs: ["ppm"], coalition: false, votes: 86, mandates: 1 },
    ],
  },
  // Mapa oficial published in DR 1.ª série n.º 204, 24-10-2016 (CNE, 21-10-2016).
  // Círculo Regional de Compensação (5 seats): B.E. 1, CDS-PP 2, PPD/PSD 1, PS 1; listed in circles with mandates only (its votes are the island totals).
  // The map has no per-círculo seat column; círculo seats are the sum of the mandates printed (São Miguel 20, São Jorge 3, …).
  // The map says the PPM value shown in the compensation círculo is not the result of the division, with no effect on the seat distribution.
  // Lists that did not stand in a círculo (n. c.) are omitted from it.
  {
    id: "regionais-acores-2016", type: "regionais", name: "Regionais dos Açores 2016", date: "2016-10-16",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/alraa_2016_mapa_oficial_resultados_6_2016.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 228162, voters: 93194, blank: 2697, null: 2227, seats: 57,
    lists: [
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 43274, mandates: 30 },
      { list: "PPD/PSD", name: "Partido Social Democrata", partySlugs: ["psd"], coalition: false, votes: 28793, mandates: 19 },
      { list: "CDS-PP", name: "CDS — Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 6674, mandates: 4 },
      { list: "B.E.", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 3414, mandates: 2 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 2437, mandates: 1 },
      { list: "PAN", name: "Pessoas — Animais — Natureza", partySlugs: ["pan"], coalition: false, votes: 1342, mandates: 0 },
      { list: "PPM", name: "Partido Popular Monárquico", partySlugs: ["ppm"], coalition: false, votes: 866, mandates: 1 },
      { list: "PURP", name: "Partido Unido dos Reformados e Pensionistas", partySlugs: [], coalition: false, votes: 451, mandates: 0 },
      { list: "MPT", name: "Partido da Terra", partySlugs: ["mpt"], coalition: false, votes: 343, mandates: 0 },
      { list: "PCTP/MRPP", name: "Partido Comunista dos Trabalhadores Portugueses", partySlugs: ["pctp-mrpp"], coalition: false, votes: 299, mandates: 0 },
      { list: "L/TDA", name: "LIVRE/Tempo de Avançar", partySlugs: ["livre"], coalition: false, votes: 227, mandates: 0 },
      { list: "PDR", name: "Partido Democrático Republicano", partySlugs: [], coalition: false, votes: 83, mandates: 0 },
      { list: "MAS", name: "Movimento Alternativa Socialista", partySlugs: ["mas"], coalition: false, votes: 67, mandates: 0 },
    ],
  },
  // Mapa Oficial n.º 3-A/2020 (DR 1.ª série n.º 215, 4-11-2020).
  // Círculo Regional de Compensação (5 seats): B.E. 1, CDS-PP 1, CH 1, IL 1, PAN 1; listed in circles with mandates only (its votes are the island totals).
  // In Corvo the PPM and CDS-PP ran together as "Mais Corvo" (PPM.CDS-PP), kept as a separate list as on the map.
  // Círculo seats are the sum of the mandates printed (the map has no per-círculo seat row).
  // Lists that did not stand in a círculo (n.c.) are omitted from it.
  {
    id: "regionais-acores-2020", type: "regionais", name: "Regionais dos Açores 2020", date: "2020-10-25",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/2020_alraa_mapa_oficial_resultados.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 229002, voters: 103998, blank: 2618, null: 1247, seats: 57,
    lists: [
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 40703, mandates: 25 },
      { list: "PPD/PSD", name: "Partido Social Democrata", partySlugs: ["psd"], coalition: false, votes: 35094, mandates: 21 },
      { list: "CDS-PP", name: "CDS — Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 5739, mandates: 3 },
      { list: "CH", name: "Chega", partySlugs: ["chega"], coalition: false, votes: 5262, mandates: 2 },
      { list: "B.E.", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 3962, mandates: 2 },
      { list: "PPM", name: "Partido Popular Monárquico", partySlugs: ["ppm"], coalition: false, votes: 2415, mandates: 1 },
      { list: "IL", name: "Iniciativa Liberal", partySlugs: ["il"], coalition: false, votes: 2012, mandates: 1 },
      { list: "PAN", name: "Pessoas-Animais-Natureza", partySlugs: ["pan"], coalition: false, votes: 2005, mandates: 1 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 1741, mandates: 0 },
      { list: "A", name: "Aliança", partySlugs: [], coalition: false, votes: 422, mandates: 0 },
      { list: "L", name: "Livre", partySlugs: ["livre"], coalition: false, votes: 362, mandates: 0 },
      { list: "MPT", name: "Partido da Terra", partySlugs: ["mpt"], coalition: false, votes: 157, mandates: 0 },
      { list: "PCTP/MRPP", name: "Partido Comunista dos Trabalhadores Portugueses", partySlugs: ["pctp-mrpp"], coalition: false, votes: 144, mandates: 0 },
      { list: "PPM.CDS-PP", name: "Mais Corvo", partySlugs: ["ppm", "cds-pp"], coalition: true, votes: 115, mandates: 1 },
    ],
  },
  // Mapa Oficial n.º 1-B/2024 (DR 1.ª série n.º 30, 12-02-2024).
  // Declaração de Retificação n.º 14/2024 (DR 1.ª série n.º 43, 29-02-2024) applied: it only corrects the name of a PS deputy elected in São Miguel ("Carlos Emanuel Rego Silva"); no figures change.
  // PSD, CDS-PP and PPM ran together as PPD/PSD.CDS-PP.PPM ("PSD/CDS/PPM").
  // MPT.ALIANÇA (Alternativa 21): the candidature was rejected (c.r.) everywhere except Santa Maria, where the map prints 4 votes; its total column says "c.r.", so the regional figure of 4 is taken from Santa Maria (it is included in the printed valid-vote total of 111 726).
  // Círculo Regional de Compensação (5 seats): B.E. 1, CH 2, IL 1, PAN 1; listed in circles with mandates only (its votes are the island totals).
  // Círculo seats are the sum of the mandates printed (the map has no per-círculo seat row).
  // Lists that did not stand in a círculo (n.c.) are omitted from it.
  {
    id: "regionais-acores-2024", type: "regionais", name: "Regionais dos Açores 2024", date: "2024-02-04",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/2024_alraa_mapa_oficial_resultados.pdf",
    organ: "ALRAA", top: "LOCAL-400000", registered: 229909, voters: 115655, blank: 2522, null: 1407, seats: 57,
    lists: [
      { list: "PPD/PSD.CDS-PP.PPM", name: "PSD/CDS/PPM", partySlugs: ["psd", "cds-pp", "ppm"], coalition: true, votes: 48672, mandates: 26 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 41538, mandates: 23 },
      { list: "CH", name: "Chega", partySlugs: ["chega"], coalition: false, votes: 10627, mandates: 5 },
      { list: "B.E.", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 2936, mandates: 1 },
      { list: "IL", name: "Iniciativa Liberal", partySlugs: ["il"], coalition: false, votes: 2482, mandates: 1 },
      { list: "PAN", name: "Pessoas-Animais-Natureza", partySlugs: ["pan"], coalition: false, votes: 1907, mandates: 1 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 1821, mandates: 0 },
      { list: "L", name: "Livre", partySlugs: ["livre"], coalition: false, votes: 735, mandates: 0 },
      { list: "JPP", name: "Juntos pelo Povo", partySlugs: ["jpp"], coalition: false, votes: 626, mandates: 0 },
      { list: "ADN", name: "Alternativa Democrática Nacional", partySlugs: ["adn"], coalition: false, votes: 378, mandates: 0 },
      { list: "MPT.ALIANÇA", name: "Alternativa 21", partySlugs: ["mpt"], coalition: true, votes: 4, mandates: 0 },
    ],
  },
  // Map (DR I série n.º 175, 2.º suplemento, 28-07-1976, Anexo, p. 1764-(6)) is a scan holding both the Açores and Madeira maps; only the Madeira table is transcribed.
  // The map prints blank and null votes in one column ('Votos em branco e votos nulos'): blank is null and null holds the combined 1 367.
  // The circle table prints CDS's 2 mandates on the Câmara de Lobos row, but the list of elected deputies on the same map gives both CDS seats to Funchal (Funchal 19 seats: CDS 2, PPD 9, PS 7, UDP 1; Câmara de Lobos 4 seats: PPD 4). The circles here follow the deputies list (an obvious misplaced figure); the regional totals are unaffected.
  // Acronyms as printed in 1976: PPD (now PPD/PSD), MRPP (later PCTP/MRPP), CDS (now CDS-PP).
  // Circle seats taken from the list of elected deputies (Calheta 2, Câmara de Lobos 4, Funchal 19, Machico 3, Ponta do Sol 2, Porto Moniz 1, Porto Santo 1, Ribeira Brava 2, Santa Cruz 4, Santana 2, S. Vicente 1).
  {
    id: "regionais-madeira-1976", type: "regionais", name: "Regionais da Madeira 1976", date: "1976-06-27",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alras_1976.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 143403, voters: 107265, blank: null, null: 1367, seats: 41,
    lists: [
      { list: "PPD", name: "Partido Popular Democrático", partySlugs: ["psd"], coalition: false, votes: 63963, mandates: 29 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 23968, mandates: 8 },
      { list: "CDS", name: "Centro Democrático Social", partySlugs: ["cds-pp"], coalition: false, votes: 10185, mandates: 2 },
      { list: "UDP", name: "União Democrática Popular", partySlugs: [], coalition: false, votes: 5466, mandates: 2 },
      { list: "PCP", name: "Partido Comunista Português", partySlugs: ["pcp"], coalition: false, votes: 1959, mandates: 0 },
      { list: "MRPP", name: "Movimento Reorganizativo do Partido do Proletariado", partySlugs: ["pctp-mrpp"], coalition: false, votes: 357, mandates: 0 },
    ],
    areas: [
      { placeKey: "LOCAL-310100", registered: 8600, voters: 6794, blank: null, null: 77, seats: 2, lists: [{ list: "PPD", votes: 5433, mandates: 2 }, { list: "CDS", votes: 696, mandates: 0 }, { list: "PS", votes: 488, mandates: 0 }, { list: "PCP", votes: 51, mandates: 0 }, { list: "UDP", votes: 49, mandates: 0 }] },
      { placeKey: "LOCAL-310200", registered: 14496, voters: 11180, blank: null, null: 171, seats: 4, lists: [{ list: "PPD", votes: 8096, mandates: 4 }, { list: "PS", votes: 1607, mandates: 0 }, { list: "CDS", votes: 833, mandates: 0 }, { list: "UDP", votes: 345, mandates: 0 }, { list: "PCP", votes: 128, mandates: 0 }] },
      { placeKey: "LOCAL-310300", registered: 65447, voters: 47291, blank: null, null: 594, seats: 19, lists: [{ list: "PPD", votes: 20826, mandates: 9 }, { list: "PS", votes: 15861, mandates: 7 }, { list: "CDS", votes: 6165, mandates: 2 }, { list: "UDP", votes: 2263, mandates: 1 }, { list: "PCP", votes: 1289, mandates: 0 }, { list: "MRPP", votes: 293, mandates: 0 }] },
      { placeKey: "LOCAL-310400", registered: 10892, voters: 8192, blank: null, null: 117, seats: 3, lists: [{ list: "PPD", votes: 4337, mandates: 2 }, { list: "UDP", votes: 2453, mandates: 1 }, { list: "PS", votes: 972, mandates: 0 }, { list: "CDS", votes: 200, mandates: 0 }, { list: "PCP", votes: 113, mandates: 0 }] },
      { placeKey: "LOCAL-310500", registered: 5686, voters: 4574, blank: null, null: 27, seats: 2, lists: [{ list: "PPD", votes: 3994, mandates: 2 }, { list: "PS", votes: 356, mandates: 0 }, { list: "CDS", votes: 124, mandates: 0 }, { list: "UDP", votes: 41, mandates: 0 }, { list: "PCP", votes: 32, mandates: 0 }] },
      { placeKey: "LOCAL-310600", registered: 2514, voters: 2090, blank: null, null: 13, seats: 1, lists: [{ list: "PPD", votes: 1746, mandates: 1 }, { list: "PS", votes: 210, mandates: 0 }, { list: "CDS", votes: 112, mandates: 0 }, { list: "PCP", votes: 5, mandates: 0 }, { list: "UDP", votes: 4, mandates: 0 }] },
      { placeKey: "LOCAL-320100", registered: 2479, voters: 1863, blank: null, null: 18, seats: 1, lists: [{ list: "PPD", votes: 1022, mandates: 1 }, { list: "PS", votes: 710, mandates: 0 }, { list: "CDS", votes: 70, mandates: 0 }, { list: "PCP", votes: 30, mandates: 0 }, { list: "UDP", votes: 13, mandates: 0 }] },
      { placeKey: "LOCAL-310700", registered: 8002, voters: 5898, blank: null, null: 129, seats: 2, lists: [{ list: "PPD", votes: 4766, mandates: 2 }, { list: "PS", votes: 653, mandates: 0 }, { list: "CDS", votes: 189, mandates: 0 }, { list: "PCP", votes: 99, mandates: 0 }, { list: "UDP", votes: 62, mandates: 0 }] },
      { placeKey: "LOCAL-310800", registered: 13682, voters: 10317, blank: null, null: 122, seats: 4, lists: [{ list: "PPD", votes: 6902, mandates: 3 }, { list: "PS", votes: 2137, mandates: 1 }, { list: "CDS", votes: 791, mandates: 0 }, { list: "UDP", votes: 164, mandates: 0 }, { list: "PCP", votes: 137, mandates: 0 }, { list: "MRPP", votes: 64, mandates: 0 }] },
      { placeKey: "LOCAL-310900", registered: 6759, voters: 5508, blank: null, null: 36, seats: 2, lists: [{ list: "PPD", votes: 4294, mandates: 2 }, { list: "PS", votes: 559, mandates: 0 }, { list: "CDS", votes: 531, mandates: 0 }, { list: "PCP", votes: 47, mandates: 0 }, { list: "UDP", votes: 41, mandates: 0 }] },
      { placeKey: "LOCAL-311000", registered: 4846, voters: 3558, blank: null, null: 63, seats: 1, lists: [{ list: "PPD", votes: 2547, mandates: 1 }, { list: "CDS", votes: 474, mandates: 0 }, { list: "PS", votes: 415, mandates: 0 }, { list: "UDP", votes: 31, mandates: 0 }, { list: "PCP", votes: 28, mandates: 0 }] },
    ],
  },
  // Scanned map (DR I série n.º 244, 21-10-1980, p. 3536-(3)).
  // Printing error corrected: the totals row prints UDA/PDA = 2 212, but its circle figures add up to 2 122, the printed 1,71 % (of voters) matches 2 122, and only 2 122 makes the votes add up to the 124 062 voters. 2 122 is used.
  // Printing error corrected: the Santa Cruz row prints 129 null votes, but its printed 1,90 %, the row sum and the regional null total (2 256) all give 229. 229 is used in the circle.
  // APU = PCP + MDP/CDE in 1980 (the MDP/CDE is not one of our parties). PSD and CDS ran separately in Madeira (no AD).
  // UDA/PDA = Partido Democrático do Atlântico (map legend). Percentages on this map are of voters.
  {
    id: "regionais-madeira-1980", type: "regionais", name: "Regionais da Madeira 1980", date: "1980-10-05",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alram_1980.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 153439, voters: 124062, blank: 841, null: 2256, seats: 44,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 81051, mandates: 35 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 18606, mandates: 5 },
      { list: "CDS", name: "Centro Democrático Social", partySlugs: ["cds-pp"], coalition: false, votes: 8016, mandates: 1 },
      { list: "UDP", name: "União Democrática Popular", partySlugs: [], coalition: false, votes: 6804, mandates: 2 },
      { list: "APU", name: "Aliança Povo Unido", partySlugs: ["pcp"], coalition: true, votes: 3877, mandates: 1 },
      { list: "UDA/PDA", name: "Partido Democrático do Atlântico", partySlugs: [], coalition: false, votes: 2122, mandates: 0 },
      { list: "PCTP/MRPP", name: "Partido Comunista dos Trabalhadores Portugueses", partySlugs: ["pctp-mrpp"], coalition: false, votes: 489, mandates: 0 },
    ],
    areas: [
      { placeKey: "LOCAL-310100", registered: 8361, voters: 7104, blank: 31, null: 99, seats: 2, lists: [{ list: "PPD/PSD", votes: 5388, mandates: 2 }, { list: "CDS", votes: 1033, mandates: 0 }, { list: "PS", votes: 366, mandates: 0 }, { list: "UDA/PDA", votes: 99, mandates: 0 }, { list: "APU", votes: 38, mandates: 0 }, { list: "UDP", votes: 36, mandates: 0 }, { list: "PCTP/MRPP", votes: 14, mandates: 0 }] },
      { placeKey: "LOCAL-310200", registered: 15135, voters: 12455, blank: 64, null: 349, seats: 4, lists: [{ list: "PPD/PSD", votes: 9156, mandates: 4 }, { list: "PS", votes: 1423, mandates: 0 }, { list: "CDS", votes: 527, mandates: 0 }, { list: "UDP", votes: 408, mandates: 0 }, { list: "APU", votes: 246, mandates: 0 }, { list: "UDA/PDA", votes: 242, mandates: 0 }, { list: "PCTP/MRPP", votes: 40, mandates: 0 }] },
      { placeKey: "LOCAL-310300", registered: 72235, voters: 57103, blank: 415, null: 928, seats: 21, lists: [{ list: "PPD/PSD", votes: 32119, mandates: 13 }, { list: "PS", votes: 11921, mandates: 5 }, { list: "CDS", votes: 3944, mandates: 1 }, { list: "UDP", votes: 3385, mandates: 1 }, { list: "APU", votes: 2813, mandates: 1 }, { list: "UDA/PDA", votes: 1318, mandates: 0 }, { list: "PCTP/MRPP", votes: 260, mandates: 0 }] },
      { placeKey: "LOCAL-310400", registered: 12546, voters: 10197, blank: 47, null: 174, seats: 4, lists: [{ list: "PPD/PSD", votes: 6332, mandates: 3 }, { list: "UDP", votes: 2327, mandates: 1 }, { list: "PS", votes: 857, mandates: 0 }, { list: "APU", votes: 171, mandates: 0 }, { list: "CDS", votes: 164, mandates: 0 }, { list: "UDA/PDA", votes: 75, mandates: 0 }, { list: "PCTP/MRPP", votes: 50, mandates: 0 }] },
      { placeKey: "LOCAL-310500", registered: 5647, voters: 4900, blank: 19, null: 50, seats: 2, lists: [{ list: "PPD/PSD", votes: 4263, mandates: 2 }, { list: "CDS", votes: 230, mandates: 0 }, { list: "PS", votes: 221, mandates: 0 }, { list: "UDP", votes: 61, mandates: 0 }, { list: "APU", votes: 47, mandates: 0 }, { list: "PCTP/MRPP", votes: 9, mandates: 0 }] },
      { placeKey: "LOCAL-310600", registered: 2524, voters: 2116, blank: 7, null: 29, seats: 1, lists: [{ list: "PPD/PSD", votes: 1589, mandates: 1 }, { list: "CDS", votes: 336, mandates: 0 }, { list: "PS", votes: 130, mandates: 0 }, { list: "APU", votes: 13, mandates: 0 }, { list: "UDP", votes: 7, mandates: 0 }, { list: "PCTP/MRPP", votes: 5, mandates: 0 }] },
      { placeKey: "LOCAL-320100", registered: 2653, voters: 2313, blank: 35, null: 25, seats: 1, lists: [{ list: "PPD/PSD", votes: 1302, mandates: 1 }, { list: "PS", votes: 876, mandates: 0 }, { list: "CDS", votes: 45, mandates: 0 }, { list: "APU", votes: 18, mandates: 0 }, { list: "UDP", votes: 8, mandates: 0 }, { list: "PCTP/MRPP", votes: 4, mandates: 0 }] },
      { placeKey: "LOCAL-310700", registered: 7952, voters: 6539, blank: 85, null: 195, seats: 2, lists: [{ list: "PPD/PSD", votes: 5179, mandates: 2 }, { list: "PS", votes: 508, mandates: 0 }, { list: "CDS", votes: 278, mandates: 0 }, { list: "APU", votes: 133, mandates: 0 }, { list: "UDA/PDA", votes: 69, mandates: 0 }, { list: "UDP", votes: 63, mandates: 0 }, { list: "PCTP/MRPP", votes: 29, mandates: 0 }] },
      { placeKey: "LOCAL-310900", registered: 6880, voters: 5485, blank: 23, null: 76, seats: 2, lists: [{ list: "PPD/PSD", votes: 4463, mandates: 2 }, { list: "CDS", votes: 377, mandates: 0 }, { list: "PS", votes: 370, mandates: 0 }, { list: "UDA/PDA", votes: 68, mandates: 0 }, { list: "UDP", votes: 52, mandates: 0 }, { list: "APU", votes: 47, mandates: 0 }, { list: "PCTP/MRPP", votes: 9, mandates: 0 }] },
      { placeKey: "LOCAL-311000", registered: 5000, voters: 3773, blank: 27, null: 102, seats: 1, lists: [{ list: "PPD/PSD", votes: 2562, mandates: 1 }, { list: "CDS", votes: 612, mandates: 0 }, { list: "PS", votes: 369, mandates: 0 }, { list: "APU", votes: 54, mandates: 0 }, { list: "UDP", votes: 31, mandates: 0 }, { list: "PCTP/MRPP", votes: 16, mandates: 0 }] },
      { placeKey: "LOCAL-310800", registered: 14506, voters: 12077, blank: 88, null: 229, seats: 4, lists: [{ list: "PPD/PSD", votes: 8698, mandates: 4 }, { list: "PS", votes: 1565, mandates: 0 }, { list: "CDS", votes: 470, mandates: 0 }, { list: "UDP", votes: 426, mandates: 0 }, { list: "APU", votes: 297, mandates: 0 }, { list: "UDA/PDA", votes: 251, mandates: 0 }, { list: "PCTP/MRPP", votes: 53, mandates: 0 }] },
    ],
  },
  // Scanned map (DR I série n.º 251, 29-10-1984, p. 3340-(3)).
  // The column header misprints 'PCPT/MRPP' (legend: 'PCTP/RMPP'); written as PCTP/MRPP.
  // The legend also lists UDA/PDA, but the table has no PDA column (it did not run).
  // APU (PCP + MDP/CDE; the PEV is not named on the map, but has been part of the APU since 1983) — partySlugs ['pcp','pev'] per the brief's post-1983 rule.
  {
    id: "regionais-madeira-1984", type: "regionais", name: "Regionais da Madeira 1984", date: "1984-10-14",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alram_1984.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 169419, voters: 121024, blank: 691, null: 1750, seats: 50,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 81872, mandates: 40 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 18553, mandates: 6 },
      { list: "CDS", name: "Centro Democrático Social", partySlugs: ["cds-pp"], coalition: false, votes: 7420, mandates: 1 },
      { list: "UDP", name: "União Democrática Popular", partySlugs: [], coalition: false, votes: 6668, mandates: 2 },
      { list: "APU", name: "Aliança Povo Unido", partySlugs: ["pcp", "pev"], coalition: true, votes: 3310, mandates: 1 },
      { list: "PCTP/MRPP", name: "Partido Comunista dos Trabalhadores Portugueses", partySlugs: ["pctp-mrpp"], coalition: false, votes: 760, mandates: 0 },
    ],
    areas: [
      { placeKey: "LOCAL-310100", registered: 8916, voters: 6654, blank: 14, null: 82, seats: 3, lists: [{ list: "PPD/PSD", votes: 5204, mandates: 3 }, { list: "CDS", votes: 826, mandates: 0 }, { list: "PS", votes: 437, mandates: 0 }, { list: "APU", votes: 45, mandates: 0 }, { list: "UDP", votes: 29, mandates: 0 }, { list: "PCTP/MRPP", votes: 17, mandates: 0 }] },
      { placeKey: "LOCAL-310200", registered: 16930, voters: 12143, blank: 27, null: 247, seats: 5, lists: [{ list: "PPD/PSD", votes: 9735, mandates: 5 }, { list: "PS", votes: 1206, mandates: 0 }, { list: "CDS", votes: 387, mandates: 0 }, { list: "UDP", votes: 303, mandates: 0 }, { list: "APU", votes: 152, mandates: 0 }, { list: "PCTP/MRPP", votes: 86, mandates: 0 }] },
      { placeKey: "LOCAL-310300", registered: 80349, voters: 55378, blank: 440, null: 798, seats: 23, lists: [{ list: "PPD/PSD", votes: 33113, mandates: 15 }, { list: "PS", votes: 11403, mandates: 5 }, { list: "CDS", votes: 3588, mandates: 1 }, { list: "UDP", votes: 3332, mandates: 1 }, { list: "APU", votes: 2297, mandates: 1 }, { list: "PCTP/MRPP", votes: 407, mandates: 0 }] },
      { placeKey: "LOCAL-310400", registered: 13992, voters: 10304, blank: 25, null: 155, seats: 4, lists: [{ list: "PPD/PSD", votes: 6534, mandates: 3 }, { list: "UDP", votes: 2573, mandates: 1 }, { list: "PS", votes: 638, mandates: 0 }, { list: "CDS", votes: 176, mandates: 0 }, { list: "APU", votes: 121, mandates: 0 }, { list: "PCTP/MRPP", votes: 82, mandates: 0 }] },
      { placeKey: "LOCAL-310500", registered: 6047, voters: 4751, blank: 11, null: 24, seats: 2, lists: [{ list: "PPD/PSD", votes: 3821, mandates: 2 }, { list: "CDS", votes: 447, mandates: 0 }, { list: "PS", votes: 369, mandates: 0 }, { list: "APU", votes: 36, mandates: 0 }, { list: "UDP", votes: 33, mandates: 0 }, { list: "PCTP/MRPP", votes: 10, mandates: 0 }] },
      { placeKey: "LOCAL-310600", registered: 2732, voters: 2072, blank: 7, null: 22, seats: 1, lists: [{ list: "PPD/PSD", votes: 1552, mandates: 1 }, { list: "CDS", votes: 308, mandates: 0 }, { list: "PS", votes: 146, mandates: 0 }, { list: "APU", votes: 19, mandates: 0 }, { list: "UDP", votes: 11, mandates: 0 }, { list: "PCTP/MRPP", votes: 7, mandates: 0 }] },
      { placeKey: "LOCAL-320100", registered: 2898, voters: 2296, blank: 19, null: 20, seats: 1, lists: [{ list: "PPD/PSD", votes: 1351, mandates: 1 }, { list: "PS", votes: 851, mandates: 0 }, { list: "CDS", votes: 27, mandates: 0 }, { list: "APU", votes: 14, mandates: 0 }, { list: "UDP", votes: 9, mandates: 0 }, { list: "PCTP/MRPP", votes: 5, mandates: 0 }] },
      { placeKey: "LOCAL-310700", registered: 8647, voters: 6296, blank: 27, null: 110, seats: 2, lists: [{ list: "PPD/PSD", votes: 5062, mandates: 2 }, { list: "PS", votes: 573, mandates: 0 }, { list: "CDS", votes: 343, mandates: 0 }, { list: "APU", votes: 76, mandates: 0 }, { list: "UDP", votes: 71, mandates: 0 }, { list: "PCTP/MRPP", votes: 34, mandates: 0 }] },
      { placeKey: "LOCAL-310900", registered: 7435, voters: 5360, blank: 22, null: 64, seats: 2, lists: [{ list: "PPD/PSD", votes: 4342, mandates: 2 }, { list: "PS", votes: 467, mandates: 0 }, { list: "CDS", votes: 364, mandates: 0 }, { list: "UDP", votes: 46, mandates: 0 }, { list: "APU", votes: 34, mandates: 0 }, { list: "PCTP/MRPP", votes: 21, mandates: 0 }] },
      { placeKey: "LOCAL-311000", registered: 5541, voters: 3682, blank: 12, null: 61, seats: 2, lists: [{ list: "PPD/PSD", votes: 2543, mandates: 2 }, { list: "CDS", votes: 559, mandates: 0 }, { list: "PS", votes: 437, mandates: 0 }, { list: "UDP", votes: 31, mandates: 0 }, { list: "APU", votes: 21, mandates: 0 }, { list: "PCTP/MRPP", votes: 18, mandates: 0 }] },
      { placeKey: "LOCAL-310800", registered: 15932, voters: 12088, blank: 87, null: 167, seats: 5, lists: [{ list: "PPD/PSD", votes: 8615, mandates: 4 }, { list: "PS", votes: 2026, mandates: 1 }, { list: "APU", votes: 495, mandates: 0 }, { list: "CDS", votes: 395, mandates: 0 }, { list: "UDP", votes: 230, mandates: 0 }, { list: "PCTP/MRPP", votes: 73, mandates: 0 }] },
    ],
  },
  // Scanned map (DR I série n.º 250, suplemento, 28-10-1988, p. 4388-(3)); low-quality scan, every circle row and column checked against the printed totals (all add up).
  // Câmara de Lobos PS: printed '1 730' with a percentage that reads '3,51' (13,51 % fits); the votes add up with 1 730.
  {
    id: "regionais-madeira-1988", type: "regionais", name: "Regionais da Madeira 1988", date: "1988-10-09",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alram_1988.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 185340, voters: 125383, blank: 922, null: 1444, seats: 53,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 78185, mandates: 41 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 21058, mandates: 7 },
      { list: "CDS", name: "Centro Democrático Social", partySlugs: ["cds-pp"], coalition: false, votes: 10263, mandates: 2 },
      { list: "UDP", name: "União Democrática Popular", partySlugs: [], coalition: false, votes: 9687, mandates: 3 },
      { list: "CDU", name: "Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 2549, mandates: 0 },
      { list: "PDA", name: "Partido Democrático do Atlântico", partySlugs: [], coalition: false, votes: 779, mandates: 0 },
      { list: "PCTP/MRPP", name: "Partido Comunista dos Trabalhadores Portugueses", partySlugs: ["pctp-mrpp"], coalition: false, votes: 496, mandates: 0 },
    ],
    areas: [
      { placeKey: "LOCAL-310100", registered: 9595, voters: 6638, blank: 18, null: 70, seats: 3, lists: [{ list: "PPD/PSD", votes: 4776, mandates: 3 }, { list: "CDS", votes: 1118, mandates: 0 }, { list: "PS", votes: 563, mandates: 0 }, { list: "CDU", votes: 48, mandates: 0 }, { list: "UDP", votes: 45, mandates: 0 }] },
      { placeKey: "LOCAL-310200", registered: 18755, voters: 12805, blank: 57, null: 197, seats: 5, lists: [{ list: "PPD/PSD", votes: 9482, mandates: 5 }, { list: "PS", votes: 1730, mandates: 0 }, { list: "UDP", votes: 544, mandates: 0 }, { list: "CDS", votes: 511, mandates: 0 }, { list: "CDU", votes: 284, mandates: 0 }] },
      { placeKey: "LOCAL-310300", registered: 87726, voters: 58428, blank: 584, null: 615, seats: 25, lists: [{ list: "PPD/PSD", votes: 31905, mandates: 15 }, { list: "PS", votes: 12571, mandates: 6 }, { list: "UDP", votes: 5439, mandates: 2 }, { list: "CDS", votes: 4394, mandates: 2 }, { list: "CDU", votes: 1746, mandates: 0 }, { list: "PDA", votes: 779, mandates: 0 }, { list: "PCTP/MRPP", votes: 395, mandates: 0 }] },
      { placeKey: "LOCAL-310400", registered: 15718, voters: 9768, blank: 54, null: 117, seats: 4, lists: [{ list: "PPD/PSD", votes: 5599, mandates: 3 }, { list: "UDP", votes: 2923, mandates: 1 }, { list: "PS", votes: 721, mandates: 0 }, { list: "CDS", votes: 268, mandates: 0 }, { list: "CDU", votes: 86, mandates: 0 }] },
      { placeKey: "LOCAL-310500", registered: 6441, voters: 4649, blank: 12, null: 31, seats: 2, lists: [{ list: "PPD/PSD", votes: 3479, mandates: 2 }, { list: "CDS", votes: 877, mandates: 0 }, { list: "PS", votes: 154, mandates: 0 }, { list: "UDP", votes: 74, mandates: 0 }, { list: "CDU", votes: 22, mandates: 0 }] },
      { placeKey: "LOCAL-310600", registered: 2889, voters: 2176, blank: 15, null: 13, seats: 1, lists: [{ list: "PPD/PSD", votes: 1634, mandates: 1 }, { list: "CDS", votes: 312, mandates: 0 }, { list: "PS", votes: 172, mandates: 0 }, { list: "CDU", votes: 15, mandates: 0 }, { list: "UDP", votes: 15, mandates: 0 }] },
      { placeKey: "LOCAL-320100", registered: 3344, voters: 2464, blank: 19, null: 21, seats: 1, lists: [{ list: "PPD/PSD", votes: 1328, mandates: 1 }, { list: "PS", votes: 1012, mandates: 0 }, { list: "CDS", votes: 54, mandates: 0 }, { list: "UDP", votes: 25, mandates: 0 }, { list: "CDU", votes: 5, mandates: 0 }] },
      { placeKey: "LOCAL-310700", registered: 9528, voters: 6505, blank: 41, null: 127, seats: 3, lists: [{ list: "PPD/PSD", votes: 4846, mandates: 3 }, { list: "CDS", votes: 648, mandates: 0 }, { list: "PS", votes: 588, mandates: 0 }, { list: "UDP", votes: 170, mandates: 0 }, { list: "CDU", votes: 85, mandates: 0 }] },
      { placeKey: "LOCAL-310800", registered: 17630, voters: 12913, blank: 81, null: 148, seats: 5, lists: [{ list: "PPD/PSD", votes: 8379, mandates: 4 }, { list: "PS", votes: 2869, mandates: 1 }, { list: "CDS", votes: 807, mandates: 0 }, { list: "UDP", votes: 339, mandates: 0 }, { list: "CDU", votes: 189, mandates: 0 }, { list: "PCTP/MRPP", votes: 101, mandates: 0 }] },
      { placeKey: "LOCAL-310900", registered: 7969, voters: 5412, blank: 30, null: 68, seats: 2, lists: [{ list: "PPD/PSD", votes: 4211, mandates: 2 }, { list: "CDS", votes: 637, mandates: 0 }, { list: "PS", votes: 357, mandates: 0 }, { list: "UDP", votes: 70, mandates: 0 }, { list: "CDU", votes: 39, mandates: 0 }] },
      { placeKey: "LOCAL-311000", registered: 5745, voters: 3625, blank: 11, null: 37, seats: 2, lists: [{ list: "PPD/PSD", votes: 2546, mandates: 2 }, { list: "CDS", votes: 637, mandates: 0 }, { list: "PS", votes: 321, mandates: 0 }, { list: "UDP", votes: 43, mandates: 0 }, { list: "CDU", votes: 30, mandates: 0 }] },
    ],
  },
  // Scanned map (DR I série-B n.º 247, suplemento, 26-10-1992, pp. 4960-(4)/(5)); the file also holds the Açores map, only the Madeira part is transcribed.
  // Printing error corrected: Porto Santo registered voters are printed as 3 498, but the printed turnout (74,63 % = 2 604/3 489) and the regional total (196 589) both give 3 489. 3 489 is used in the circle.
  // Legend: PCP/PEV-CDU — Coligação Democrática Unitária; PSN — Partido da Solidariedade Nacional; PDA — Partido Democrático do Atlântico.
  {
    id: "regionais-madeira-1992", type: "regionais", name: "Regionais da Madeira 1992", date: "1992-10-11",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alras_1992.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 196589, voters: 130799, blank: 903, null: 1674, seats: 57,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 74369, mandates: 39 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 29443, mandates: 12 },
      { list: "CDS", name: "Partido do Centro Democrático Social", partySlugs: ["cds-pp"], coalition: false, votes: 10582, mandates: 2 },
      { list: "UDP", name: "União Democrática Popular", partySlugs: [], coalition: false, votes: 6053, mandates: 2 },
      { list: "PCP/PEV", name: "Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 3868, mandates: 1 },
      { list: "PSN", name: "Partido da Solidariedade Nacional", partySlugs: [], coalition: false, votes: 3154, mandates: 1 },
      { list: "PDA", name: "Partido Democrático do Atlântico", partySlugs: [], coalition: false, votes: 753, mandates: 0 },
    ],
    areas: [
      { placeKey: "LOCAL-310100", registered: 9844, voters: 6475, blank: 23, null: 110, seats: 3, lists: [{ list: "PPD/PSD", votes: 4544, mandates: 3 }, { list: "CDS", votes: 1438, mandates: 0 }, { list: "PS", votes: 223, mandates: 0 }, { list: "UDP", votes: 86, mandates: 0 }, { list: "PCP/PEV", votes: 51, mandates: 0 }] },
      { placeKey: "LOCAL-310200", registered: 20322, voters: 13577, blank: 63, null: 208, seats: 6, lists: [{ list: "PPD/PSD", votes: 9559, mandates: 5 }, { list: "PS", votes: 2293, mandates: 1 }, { list: "CDS", votes: 545, mandates: 0 }, { list: "PCP/PEV", votes: 466, mandates: 0 }, { list: "UDP", votes: 443, mandates: 0 }] },
      { placeKey: "LOCAL-310300", registered: 92604, voters: 61228, blank: 498, null: 725, seats: 27, lists: [{ list: "PPD/PSD", votes: 29430, mandates: 14 }, { list: "PS", votes: 14435, mandates: 7 }, { list: "CDS", votes: 5558, mandates: 2 }, { list: "UDP", votes: 4268, mandates: 2 }, { list: "PCP/PEV", votes: 2793, mandates: 1 }, { list: "PSN", votes: 2768, mandates: 1 }, { list: "PDA", votes: 753, mandates: 0 }] },
      { placeKey: "LOCAL-310400", registered: 17080, voters: 10908, blank: 54, null: 117, seats: 5, lists: [{ list: "PPD/PSD", votes: 5881, mandates: 3 }, { list: "PS", votes: 4067, mandates: 2 }, { list: "UDP", votes: 365, mandates: 0 }, { list: "CDS", votes: 302, mandates: 0 }, { list: "PCP/PEV", votes: 122, mandates: 0 }] },
      { placeKey: "LOCAL-310500", registered: 6676, voters: 4646, blank: 18, null: 51, seats: 2, lists: [{ list: "PPD/PSD", votes: 3363, mandates: 2 }, { list: "CDS", votes: 746, mandates: 0 }, { list: "PS", votes: 275, mandates: 0 }, { list: "UDP", votes: 112, mandates: 0 }, { list: "PSN", votes: 57, mandates: 0 }, { list: "PCP/PEV", votes: 24, mandates: 0 }] },
      { placeKey: "LOCAL-310600", registered: 2938, voters: 2093, blank: 15, null: 28, seats: 1, lists: [{ list: "PPD/PSD", votes: 1544, mandates: 1 }, { list: "PS", votes: 252, mandates: 0 }, { list: "CDS", votes: 221, mandates: 0 }, { list: "UDP", votes: 18, mandates: 0 }, { list: "PCP/PEV", votes: 15, mandates: 0 }] },
      { placeKey: "LOCAL-320100", registered: 3489, voters: 2604, blank: 40, null: 25, seats: 1, lists: [{ list: "PPD/PSD", votes: 1497, mandates: 1 }, { list: "PS", votes: 919, mandates: 0 }, { list: "CDS", votes: 66, mandates: 0 }, { list: "PCP/PEV", votes: 31, mandates: 0 }, { list: "UDP", votes: 26, mandates: 0 }] },
      { placeKey: "LOCAL-310700", registered: 10445, voters: 7030, blank: 26, null: 123, seats: 3, lists: [{ list: "PPD/PSD", votes: 4657, mandates: 2 }, { list: "PS", votes: 1720, mandates: 1 }, { list: "CDS", votes: 306, mandates: 0 }, { list: "UDP", votes: 149, mandates: 0 }, { list: "PCP/PEV", votes: 49, mandates: 0 }] },
      { placeKey: "LOCAL-310800", registered: 19028, voters: 13294, blank: 108, null: 194, seats: 5, lists: [{ list: "PPD/PSD", votes: 7726, mandates: 4 }, { list: "PS", votes: 3571, mandates: 1 }, { list: "CDS", votes: 662, mandates: 0 }, { list: "UDP", votes: 453, mandates: 0 }, { list: "PSN", votes: 329, mandates: 0 }, { list: "PCP/PEV", votes: 251, mandates: 0 }] },
      { placeKey: "LOCAL-310900", registered: 8295, voters: 5513, blank: 42, null: 57, seats: 2, lists: [{ list: "PPD/PSD", votes: 3848, mandates: 2 }, { list: "PS", votes: 1182, mandates: 0 }, { list: "CDS", votes: 269, mandates: 0 }, { list: "UDP", votes: 73, mandates: 0 }, { list: "PCP/PEV", votes: 42, mandates: 0 }] },
      { placeKey: "LOCAL-311000", registered: 5868, voters: 3431, blank: 16, null: 36, seats: 2, lists: [{ list: "PPD/PSD", votes: 2320, mandates: 2 }, { list: "PS", votes: 506, mandates: 0 }, { list: "CDS", votes: 469, mandates: 0 }, { list: "UDP", votes: 60, mandates: 0 }, { list: "PCP/PEV", votes: 24, mandates: 0 }] },
    ],
  },
  // Map in DR I série-B n.º 246, suplemento, 23-10-1996, p. 3720-(3) (Mapa oficial 3-A/96; the file also starts the Açores map, not used).
  // Lists marked '–' in a circle did not run there and are left out of that circle.
  {
    id: "regionais-madeira-1996", type: "regionais", name: "Regionais da Madeira 1996", date: "1996-10-13",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alram_1996.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 208486, voters: 136050, blank: 991, null: 1534, seats: 59,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 77365, mandates: 41 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 33790, mandates: 13 },
      { list: "CDS-PP", name: "Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 9950, mandates: 2 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 5495, mandates: 2 },
      { list: "UDP", name: "União Democrática Popular", partySlugs: [], coalition: false, votes: 5485, mandates: 1 },
      { list: "PSN", name: "Partido da Solidariedade Nacional", partySlugs: [], coalition: false, votes: 875, mandates: 0 },
      { list: "PDA", name: "Partido Democrático do Atlântico", partySlugs: [], coalition: false, votes: 565, mandates: 0 },
    ],
    areas: [
      { placeKey: "LOCAL-310100", registered: 10355, voters: 6919, blank: 19, null: 62, seats: 3, lists: [{ list: "PPD/PSD", votes: 4839, mandates: 3 }, { list: "CDS-PP", votes: 1448, mandates: 0 }, { list: "PS", votes: 441, mandates: 0 }, { list: "UDP", votes: 54, mandates: 0 }, { list: "PCP-PEV", votes: 31, mandates: 0 }, { list: "PSN", votes: 25, mandates: 0 }] },
      { placeKey: "LOCAL-310200", registered: 22274, voters: 14431, blank: 58, null: 180, seats: 6, lists: [{ list: "PPD/PSD", votes: 10069, mandates: 5 }, { list: "PS", votes: 1837, mandates: 1 }, { list: "CDS-PP", votes: 906, mandates: 0 }, { list: "PCP-PEV", votes: 815, mandates: 0 }, { list: "UDP", votes: 464, mandates: 0 }, { list: "PSN", votes: 57, mandates: 0 }, { list: "PDA", votes: 45, mandates: 0 }] },
      { placeKey: "LOCAL-310300", registered: 96382, voters: 62403, blank: 548, null: 635, seats: 28, lists: [{ list: "PPD/PSD", votes: 30877, mandates: 15 }, { list: "PS", votes: 16948, mandates: 8 }, { list: "CDS-PP", votes: 4616, mandates: 2 }, { list: "PCP-PEV", votes: 4061, mandates: 2 }, { list: "UDP", votes: 3678, mandates: 1 }, { list: "PSN", votes: 536, mandates: 0 }, { list: "PDA", votes: 504, mandates: 0 }] },
      { placeKey: "LOCAL-310400", registered: 18576, voters: 11787, blank: 58, null: 134, seats: 5, lists: [{ list: "PPD/PSD", votes: 6534, mandates: 3 }, { list: "PS", votes: 4316, mandates: 2 }, { list: "CDS-PP", votes: 317, mandates: 0 }, { list: "UDP", votes: 303, mandates: 0 }, { list: "PCP-PEV", votes: 125, mandates: 0 }] },
      { placeKey: "LOCAL-310500", registered: 7308, voters: 4690, blank: 23, null: 38, seats: 2, lists: [{ list: "PPD/PSD", votes: 3172, mandates: 2 }, { list: "PS", votes: 751, mandates: 0 }, { list: "CDS-PP", votes: 529, mandates: 0 }, { list: "UDP", votes: 127, mandates: 0 }, { list: "PCP-PEV", votes: 29, mandates: 0 }, { list: "PSN", votes: 21, mandates: 0 }] },
      { placeKey: "LOCAL-310600", registered: 3116, voters: 2169, blank: 19, null: 32, seats: 1, lists: [{ list: "PPD/PSD", votes: 1394, mandates: 1 }, { list: "PS", votes: 602, mandates: 0 }, { list: "CDS-PP", votes: 100, mandates: 0 }, { list: "UDP", votes: 11, mandates: 0 }, { list: "PCP-PEV", votes: 6, mandates: 0 }, { list: "PSN", votes: 5, mandates: 0 }] },
      { placeKey: "LOCAL-320100", registered: 3821, voters: 2980, blank: 40, null: 26, seats: 1, lists: [{ list: "PPD/PSD", votes: 1686, mandates: 1 }, { list: "PS", votes: 1109, mandates: 0 }, { list: "CDS-PP", votes: 92, mandates: 0 }, { list: "UDP", votes: 15, mandates: 0 }, { list: "PCP-PEV", votes: 12, mandates: 0 }] },
      { placeKey: "LOCAL-310700", registered: 11135, voters: 7129, blank: 46, null: 117, seats: 3, lists: [{ list: "PPD/PSD", votes: 4909, mandates: 3 }, { list: "PS", votes: 1412, mandates: 0 }, { list: "CDS-PP", votes: 386, mandates: 0 }, { list: "UDP", votes: 168, mandates: 0 }, { list: "PCP-PEV", votes: 61, mandates: 0 }, { list: "PSN", votes: 30, mandates: 0 }] },
      { placeKey: "LOCAL-310800", registered: 20944, voters: 14547, blank: 114, null: 167, seats: 6, lists: [{ list: "PPD/PSD", votes: 8166, mandates: 4 }, { list: "PS", votes: 4129, mandates: 2 }, { list: "CDS-PP", votes: 1001, mandates: 0 }, { list: "UDP", votes: 532, mandates: 0 }, { list: "PCP-PEV", votes: 291, mandates: 0 }, { list: "PSN", votes: 147, mandates: 0 }] },
      { placeKey: "LOCAL-310900", registered: 8578, voters: 5417, blank: 44, null: 90, seats: 2, lists: [{ list: "PPD/PSD", votes: 3531, mandates: 2 }, { list: "PS", votes: 1384, mandates: 0 }, { list: "CDS-PP", votes: 199, mandates: 0 }, { list: "UDP", votes: 86, mandates: 0 }, { list: "PSN", votes: 42, mandates: 0 }, { list: "PCP-PEV", votes: 41, mandates: 0 }] },
      { placeKey: "LOCAL-311000", registered: 5997, voters: 3578, blank: 22, null: 53, seats: 2, lists: [{ list: "PPD/PSD", votes: 2188, mandates: 2 }, { list: "PS", votes: 861, mandates: 0 }, { list: "CDS-PP", votes: 356, mandates: 0 }, { list: "UDP", votes: 47, mandates: 0 }, { list: "PCP-PEV", votes: 23, mandates: 0 }, { list: "PDA", votes: 16, mandates: 0 }, { list: "PSN", votes: 12, mandates: 0 }] },
    ],
  },
  // Map in DR I série-A n.º 255, 04-11-2000 (Mapa Oficial n.º 4/2000), p. 6187.
  // Printing error corrected: the Ribeira Brava row prints UDP = '3' votes (2,74 %); the UDP regional total (6 210), the row sum (6 923 voters) and the 2,74 % (of voters) all give 190. 190 is used in the circle.
  {
    id: "regionais-madeira-2000", type: "regionais", name: "Regionais da Madeira 2000", date: "2000-10-15",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alram_2000.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 209541, voters: 129734, blank: 1136, null: 1640, seats: 61,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 72588, mandates: 41 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 27290, mandates: 13 },
      { list: "CDS-PP", name: "Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 12612, mandates: 3 },
      { list: "UDP", name: "União Democrática Popular", partySlugs: [], coalition: false, votes: 6210, mandates: 2 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 6015, mandates: 2 },
      { list: "PSN", name: "Partido da Solidariedade Nacional", partySlugs: [], coalition: false, votes: 2243, mandates: 0 },
    ],
    areas: [
      { placeKey: "LOCAL-310100", registered: 10319, voters: 6478, blank: 40, null: 73, seats: 3, lists: [{ list: "PPD/PSD", votes: 4294, mandates: 3 }, { list: "CDS-PP", votes: 1409, mandates: 0 }, { list: "PS", votes: 479, mandates: 0 }, { list: "UDP", votes: 85, mandates: 0 }, { list: "PCP-PEV", votes: 55, mandates: 0 }, { list: "PSN", votes: 43, mandates: 0 }] },
      { placeKey: "LOCAL-310200", registered: 22820, voters: 13983, blank: 65, null: 176, seats: 6, lists: [{ list: "PPD/PSD", votes: 9483, mandates: 5 }, { list: "PS", votes: 2114, mandates: 1 }, { list: "CDS-PP", votes: 940, mandates: 0 }, { list: "PCP-PEV", votes: 617, mandates: 0 }, { list: "UDP", votes: 462, mandates: 0 }, { list: "PSN", votes: 126, mandates: 0 }] },
      { placeKey: "LOCAL-310300", registered: 96978, voters: 58565, blank: 634, null: 707, seats: 28, lists: [{ list: "PPD/PSD", votes: 29417, mandates: 15 }, { list: "PS", votes: 11273, mandates: 6 }, { list: "CDS-PP", votes: 6264, mandates: 3 }, { list: "PCP-PEV", votes: 4391, mandates: 2 }, { list: "UDP", votes: 4267, mandates: 2 }, { list: "PSN", votes: 1612, mandates: 0 }] },
      { placeKey: "LOCAL-310400", registered: 18600, voters: 10929, blank: 63, null: 132, seats: 5, lists: [{ list: "PPD/PSD", votes: 6129, mandates: 3 }, { list: "PS", votes: 3423, mandates: 2 }, { list: "CDS-PP", votes: 577, mandates: 0 }, { list: "UDP", votes: 283, mandates: 0 }, { list: "PCP-PEV", votes: 246, mandates: 0 }, { list: "PSN", votes: 76, mandates: 0 }] },
      { placeKey: "LOCAL-310500", registered: 6012, voters: 4586, blank: 13, null: 38, seats: 2, lists: [{ list: "PPD/PSD", votes: 2706, mandates: 2 }, { list: "PS", votes: 1284, mandates: 0 }, { list: "CDS-PP", votes: 388, mandates: 0 }, { list: "UDP", votes: 92, mandates: 0 }, { list: "PSN", votes: 41, mandates: 0 }, { list: "PCP-PEV", votes: 24, mandates: 0 }] },
      { placeKey: "LOCAL-310600", registered: 3071, voters: 2159, blank: 14, null: 22, seats: 2, lists: [{ list: "PPD/PSD", votes: 1247, mandates: 1 }, { list: "PS", votes: 725, mandates: 1 }, { list: "CDS-PP", votes: 116, mandates: 0 }, { list: "PCP-PEV", votes: 14, mandates: 0 }, { list: "UDP", votes: 13, mandates: 0 }, { list: "PSN", votes: 8, mandates: 0 }] },
      { placeKey: "LOCAL-320100", registered: 3947, voters: 2706, blank: 29, null: 26, seats: 2, lists: [{ list: "PPD/PSD", votes: 1360, mandates: 1 }, { list: "PS", votes: 1167, mandates: 1 }, { list: "CDS-PP", votes: 70, mandates: 0 }, { list: "UDP", votes: 38, mandates: 0 }, { list: "PCP-PEV", votes: 8, mandates: 0 }, { list: "PSN", votes: 8, mandates: 0 }] },
      { placeKey: "LOCAL-310700", registered: 11102, voters: 6923, blank: 36, null: 129, seats: 3, lists: [{ list: "PPD/PSD", votes: 4792, mandates: 3 }, { list: "PS", votes: 945, mandates: 0 }, { list: "CDS-PP", votes: 697, mandates: 0 }, { list: "UDP", votes: 190, mandates: 0 }, { list: "PCP-PEV", votes: 80, mandates: 0 }, { list: "PSN", votes: 54, mandates: 0 }] },
      { placeKey: "LOCAL-310800", registered: 22147, voters: 14644, blank: 175, null: 189, seats: 6, lists: [{ list: "PPD/PSD", votes: 7684, mandates: 4 }, { list: "PS", votes: 3861, mandates: 2 }, { list: "CDS-PP", votes: 1433, mandates: 0 }, { list: "UDP", votes: 605, mandates: 0 }, { list: "PCP-PEV", votes: 503, mandates: 0 }, { list: "PSN", votes: 194, mandates: 0 }] },
      { placeKey: "LOCAL-310900", registered: 8577, voters: 5254, blank: 34, null: 100, seats: 2, lists: [{ list: "PPD/PSD", votes: 3342, mandates: 2 }, { list: "PS", votes: 1194, mandates: 0 }, { list: "CDS-PP", votes: 386, mandates: 0 }, { list: "UDP", votes: 104, mandates: 0 }, { list: "PCP-PEV", votes: 47, mandates: 0 }, { list: "PSN", votes: 47, mandates: 0 }] },
      { placeKey: "LOCAL-311000", registered: 5968, voters: 3507, blank: 33, null: 48, seats: 2, lists: [{ list: "PPD/PSD", votes: 2134, mandates: 2 }, { list: "PS", votes: 825, mandates: 0 }, { list: "CDS-PP", votes: 332, mandates: 0 }, { list: "UDP", votes: 71, mandates: 0 }, { list: "PSN", votes: 34, mandates: 0 }, { list: "PCP-PEV", votes: 30, mandates: 0 }] },
    ],
  },
  // Map in DR I série-A n.º 259, 04-11-2004 (Mapa Oficial n.º 5/2004), p. 6562. Only five lists appear on the map.
  {
    id: "regionais-madeira-2004", type: "regionais", name: "Regionais da Madeira 2004", date: "2004-10-17",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alram_2004.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 227774, voters: 137734, blank: 1425, null: 2269, seats: 68,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 73973, mandates: 44 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 37751, mandates: 19 },
      { list: "CDS-PP", name: "Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 9691, mandates: 2 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 7590, mandates: 2 },
      { list: "BE", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 5035, mandates: 1 },
    ],
    areas: [
      { placeKey: "LOCAL-310100", registered: 11003, voters: 7060, blank: 47, null: 107, seats: 3, lists: [{ list: "PPD/PSD", votes: 4781, mandates: 3 }, { list: "CDS-PP", votes: 1368, mandates: 0 }, { list: "PS", votes: 571, mandates: 0 }, { list: "PCP-PEV", votes: 115, mandates: 0 }, { list: "BE", votes: 71, mandates: 0 }] },
      { placeKey: "LOCAL-310200", registered: 27755, voters: 15832, blank: 123, null: 267, seats: 8, lists: [{ list: "PPD/PSD", votes: 10149, mandates: 6 }, { list: "PS", votes: 3077, mandates: 2 }, { list: "CDS-PP", votes: 914, mandates: 0 }, { list: "PCP-PEV", votes: 818, mandates: 0 }, { list: "BE", votes: 484, mandates: 0 }] },
      { placeKey: "LOCAL-310300", registered: 99590, voters: 58380, blank: 730, null: 975, seats: 29, lists: [{ list: "PPD/PSD", votes: 27216, mandates: 15 }, { list: "PS", votes: 16730, mandates: 9 }, { list: "PCP-PEV", votes: 5091, mandates: 2 }, { list: "CDS-PP", votes: 4394, mandates: 2 }, { list: "BE", votes: 3244, mandates: 1 }] },
      { placeKey: "LOCAL-310400", registered: 19800, voters: 12044, blank: 86, null: 134, seats: 6, lists: [{ list: "PPD/PSD", votes: 6722, mandates: 4 }, { list: "PS", votes: 4413, mandates: 2 }, { list: "CDS-PP", votes: 305, mandates: 0 }, { list: "PCP-PEV", votes: 215, mandates: 0 }, { list: "BE", votes: 169, mandates: 0 }] },
      { placeKey: "LOCAL-310500", registered: 7975, voters: 5076, blank: 24, null: 55, seats: 2, lists: [{ list: "PPD/PSD", votes: 2775, mandates: 1 }, { list: "PS", votes: 1788, mandates: 1 }, { list: "CDS-PP", votes: 303, mandates: 0 }, { list: "BE", votes: 80, mandates: 0 }, { list: "PCP-PEV", votes: 51, mandates: 0 }] },
      { placeKey: "LOCAL-310600", registered: 3181, voters: 2253, blank: 15, null: 23, seats: 2, lists: [{ list: "PPD/PSD", votes: 1448, mandates: 2 }, { list: "PS", votes: 680, mandates: 0 }, { list: "CDS-PP", votes: 58, mandates: 0 }, { list: "PCP-PEV", votes: 16, mandates: 0 }, { list: "BE", votes: 13, mandates: 0 }] },
      { placeKey: "LOCAL-320100", registered: 4242, voters: 2847, blank: 49, null: 31, seats: 2, lists: [{ list: "PPD/PSD", votes: 1580, mandates: 1 }, { list: "PS", votes: 1081, mandates: 1 }, { list: "CDS-PP", votes: 57, mandates: 0 }, { list: "PCP-PEV", votes: 30, mandates: 0 }, { list: "BE", votes: 19, mandates: 0 }] },
      { placeKey: "LOCAL-310700", registered: 11901, voters: 7347, blank: 61, null: 157, seats: 3, lists: [{ list: "PPD/PSD", votes: 4913, mandates: 3 }, { list: "PS", votes: 1372, mandates: 0 }, { list: "CDS-PP", votes: 473, mandates: 0 }, { list: "PCP-PEV", votes: 186, mandates: 0 }, { list: "BE", votes: 185, mandates: 0 }] },
      { placeKey: "LOCAL-310800", registered: 27288, voters: 17857, blank: 209, null: 311, seats: 8, lists: [{ list: "PPD/PSD", votes: 8884, mandates: 5 }, { list: "PS", votes: 5573, mandates: 3 }, { list: "CDS-PP", votes: 1263, mandates: 0 }, { list: "PCP-PEV", votes: 973, mandates: 0 }, { list: "BE", votes: 644, mandates: 0 }] },
      { placeKey: "LOCAL-310900", registered: 8864, voters: 5411, blank: 40, null: 122, seats: 3, lists: [{ list: "PPD/PSD", votes: 3608, mandates: 3 }, { list: "PS", votes: 1167, mandates: 0 }, { list: "CDS-PP", votes: 338, mandates: 0 }, { list: "BE", votes: 71, mandates: 0 }, { list: "PCP-PEV", votes: 65, mandates: 0 }] },
      { placeKey: "LOCAL-311000", registered: 6175, voters: 3627, blank: 41, null: 87, seats: 2, lists: [{ list: "PPD/PSD", votes: 1897, mandates: 1 }, { list: "PS", votes: 1299, mandates: 1 }, { list: "CDS-PP", votes: 218, mandates: 0 }, { list: "BE", votes: 55, mandates: 0 }, { list: "PCP-PEV", votes: 30, mandates: 0 }] },
    ],
  },
  // Mapa Oficial n.º 2/2007 (DR 1.ª série n.º 99, 23-05-2007). First election with a single regional círculo.
  // Declaração de Rectificação n.º 63/2007 (DR 1.ª série n.º 125, 02-07-2007) applied: it only adds the map's heading and corrects four PSD deputies' names; no figures change.
  // The map lists only these seven lists; the figures add up exactly to the voters. Cross-checked with the JORAM edition (JORAM I série n.º 58, 04-07-2007): same figures, though the JORAM table leaves out the PND row (its deputy is still listed).
  {
    id: "regionais-madeira-2007", type: "regionais", name: "Regionais da Madeira 2007", date: "2007-05-06",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alramadeira_2007.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 231606, voters: 140697, blank: 1148, null: 2019, seats: 47,
    lists: [
      { list: "PPD/PSD", name: "Partido Social Democrata", partySlugs: ["psd"], coalition: false, votes: 90377, mandates: 33 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 21692, mandates: 7 },
      { list: "PCP-PEV", name: "Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 7650, mandates: 2 },
      { list: "CDS-PP", name: "Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 7519, mandates: 2 },
      { list: "BE", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 4186, mandates: 1 },
      { list: "MPT", name: "MPT — Partido da Terra", partySlugs: ["mpt"], coalition: false, votes: 3175, mandates: 1 },
      { list: "PND", name: "Nova Democracia", partySlugs: [], coalition: false, votes: 2931, mandates: 1 },
    ],
  },
  // Mapa Oficial n.º 8/2011 (DR 1.ª série n.º 205, 25-10-2011). The map lists only these nine lists; figures add up exactly. Cross-checked with the JORAM edition.
  {
    id: "regionais-madeira-2011", type: "regionais", name: "Regionais da Madeira 2011", date: "2011-10-09",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_alram2011.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 256755, voters: 147337, blank: 1088, null: 2800, seats: 47,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 71561, mandates: 25 },
      { list: "CDS-PP", name: "CDS-Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 25975, mandates: 9 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 16942, mandates: 6 },
      { list: "PTP", name: "Partido Trabalhista Português", partySlugs: ["ptp"], coalition: false, votes: 10115, mandates: 3 },
      { list: "PCP-PEV", name: "CDU Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 5546, mandates: 1 },
      { list: "PND", name: "Nova Democracia", partySlugs: [], coalition: false, votes: 4825, mandates: 1 },
      { list: "PAN", name: "Partido pelos Animais e pela Natureza", partySlugs: ["pan"], coalition: false, votes: 3134, mandates: 1 },
      { list: "MPT", name: "Partido da Terra", partySlugs: ["mpt"], coalition: false, votes: 2839, mandates: 1 },
      { list: "BE", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 2512, mandates: 0 },
    ],
  },
  // Mapa Oficial n.º 1/2015 (DR 1.ª série n.º 70, 10-04-2015). Cross-checked with the JORAM edition.
  // 'Mudança' was the PS + PTP + PAN + MPT coalition; 'Plataforma dos Cidadãos' was PPM + PDA.
  // The map prints the CDU acronym as 'PCP -PEV'; written PCP-PEV.
  {
    id: "regionais-madeira-2015", type: "regionais", name: "Regionais da Madeira 2015", date: "2015-03-29",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/alram2015_mapa_resultados_dr.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 257232, voters: 127539, blank: 1116, null: 4323, seats: 47,
    lists: [
      { list: "PPD/PSD", name: "Partido Social-Democrata", partySlugs: ["psd"], coalition: false, votes: 56574, mandates: 24 },
      { list: "CDS-PP", name: "CDS — Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 17488, mandates: 7 },
      { list: "PS-PTP-PAN-MPT", name: "Mudança", partySlugs: ["ps", "ptp", "pan", "mpt"], coalition: true, votes: 14573, mandates: 6 },
      { list: "JPP", name: "Juntos pelo Povo", partySlugs: ["jpp"], coalition: false, votes: 13114, mandates: 5 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 7060, mandates: 2 },
      { list: "B.E.", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 4849, mandates: 2 },
      { list: "PND", name: "Nova Democracia", partySlugs: [], coalition: false, votes: 2635, mandates: 1 },
      { list: "PCTP/MRPP", name: "Partido Comunista dos Trabalhadores Portugueses", partySlugs: ["pctp-mrpp"], coalition: false, votes: 2137, mandates: 0 },
      { list: "MAS", name: "Movimento Alternativa Socialista", partySlugs: ["mas"], coalition: false, votes: 1715, mandates: 0 },
      { list: "PNR", name: "Partido Nacional Renovador", partySlugs: [], coalition: false, votes: 1052, mandates: 0 },
      { list: "PPM/PDA", name: "Plataforma dos Cidadãos", partySlugs: ["ppm"], coalition: true, votes: 903, mandates: 0 },
    ],
  },
  // Mapa Oficial n.º 9/2019 (DR 1.ª série n.º 187, 30-09-2019). Cross-checked with the JORAM edition.
  // The results table prints only full names; acronyms are taken from the deputies list where elected (PPD/PSD, PS, CDS-PP, PCP-PEV, JPP) and are the parties' usual ones otherwise.
  {
    id: "regionais-madeira-2019", type: "regionais", name: "Regionais da Madeira 2019", date: "2019-09-22",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/2019-alram_dr-mapa-resultados-oficiais.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 258005, voters: 143200, blank: 700, null: 2534, seats: 47,
    lists: [
      { list: "PPD/PSD", name: "Partido Social Democrata", partySlugs: ["psd"], coalition: false, votes: 56449, mandates: 21 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 51207, mandates: 19 },
      { list: "CDS-PP", name: "CDS — Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 8246, mandates: 3 },
      { list: "JPP", name: "Juntos pelo Povo", partySlugs: ["jpp"], coalition: false, votes: 7830, mandates: 3 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 2577, mandates: 1 },
      { list: "B.E.", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 2489, mandates: 0 },
      { list: "PAN", name: "PESSOAS — ANIMAIS — NATUREZA", partySlugs: ["pan"], coalition: false, votes: 2095, mandates: 0 },
      { list: "PURP", name: "Partido Unido dos Reformados e Pensionistas", partySlugs: [], coalition: false, votes: 1766, mandates: 0 },
      { list: "R.I.R.", name: "Reagir Incluir Reciclar", partySlugs: ["rir"], coalition: false, votes: 1749, mandates: 0 },
      { list: "PTP", name: "Partido Trabalhista Português", partySlugs: ["ptp"], coalition: false, votes: 1426, mandates: 0 },
      { list: "A", name: "ALIANÇA", partySlugs: [], coalition: false, votes: 766, mandates: 0 },
      { list: "IL", name: "Iniciativa Liberal", partySlugs: ["il"], coalition: false, votes: 762, mandates: 0 },
      { list: "CH", name: "CHEGA", partySlugs: ["chega"], coalition: false, votes: 619, mandates: 0 },
      { list: "PDR", name: "Partido Democrático Republicano", partySlugs: [], coalition: false, votes: 603, mandates: 0 },
      { list: "PCTP/MRPP", name: "Partido Comunista dos Trabalhadores Portugueses", partySlugs: ["pctp-mrpp"], coalition: false, votes: 601, mandates: 0 },
      { list: "MPT", name: "Partido da Terra", partySlugs: ["mpt"], coalition: false, votes: 507, mandates: 0 },
      { list: "PNR", name: "Partido Nacional Renovador", partySlugs: [], coalition: false, votes: 274, mandates: 0 },
    ],
  },
  // Mapa Oficial n.º 1-A/2023 (DR 1.ª série n.º 189, 28-09-2023).
  // Declaração de Retificação n.º 22/2023 (DR 1.ª série n.º 205, 23-10-2023) applied: 'Somos Madeira' → 'SOMOS MADEIRA', 'Alternativa Democrática Nacional' → 'ALTERNATIVA DEMOCRÁTICA NACIONAL', and the elected list heading 'Partido Social Democrata (PPD/PSD)' → 'SOMOS MADEIRA (PPD/PSD.CDS-PP)'. No figures change.
  // SOMOS MADEIRA was the PSD + CDS-PP coalition. Acronyms of non-elected lists are the parties' usual ones (the results table prints full names only).
  {
    id: "regionais-madeira-2023", type: "regionais", name: "Regionais da Madeira 2023", date: "2023-09-24",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/2023_alram_mapa_oficial_dr.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 253877, voters: 135446, blank: 842, null: 2828, seats: 47,
    lists: [
      { list: "PPD/PSD.CDS-PP", name: "SOMOS MADEIRA", partySlugs: ["psd", "cds-pp"], coalition: true, votes: 58394, mandates: 23 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 28840, mandates: 11 },
      { list: "JPP", name: "Juntos pelo Povo", partySlugs: ["jpp"], coalition: false, votes: 14933, mandates: 5 },
      { list: "CH", name: "CHEGA", partySlugs: ["chega"], coalition: false, votes: 12029, mandates: 4 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 3677, mandates: 1 },
      { list: "IL", name: "Iniciativa Liberal", partySlugs: ["il"], coalition: false, votes: 3555, mandates: 1 },
      { list: "PAN", name: "PESSOAS — ANIMAIS — NATUREZA", partySlugs: ["pan"], coalition: false, votes: 3046, mandates: 1 },
      { list: "B.E.", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 3035, mandates: 1 },
      { list: "PTP", name: "Partido Trabalhista Português", partySlugs: ["ptp"], coalition: false, votes: 1369, mandates: 0 },
      { list: "L", name: "LIVRE", partySlugs: ["livre"], coalition: false, votes: 858, mandates: 0 },
      { list: "R.I.R.", name: "Reagir Incluir Reciclar", partySlugs: ["rir"], coalition: false, votes: 727, mandates: 0 },
      { list: "MPT", name: "Partido da Terra", partySlugs: ["mpt"], coalition: false, votes: 696, mandates: 0 },
      { list: "ADN", name: "ALTERNATIVA DEMOCRÁTICA NACIONAL", partySlugs: ["adn"], coalition: false, votes: 617, mandates: 0 },
    ],
  },
  // Mapa Oficial n.º 3/2024 (DR 1.ª série n.º 106, 03-06-2024). Cross-checked with the JORAM edition.
  // The results table prints full names only; acronyms from the deputies list where elected, the parties' usual ones otherwise.
  {
    id: "regionais-madeira-2024", type: "regionais", name: "Regionais da Madeira 2024", date: "2024-05-26",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/2024_alram_mapa_oficial_dre.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 254522, voters: 135917, blank: 612, null: 2181, seats: 47,
    lists: [
      { list: "PPD/PSD", name: "Partido Social Democrata", partySlugs: ["psd"], coalition: false, votes: 49104, mandates: 19 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 28981, mandates: 11 },
      { list: "JPP", name: "Juntos pelo Povo", partySlugs: ["jpp"], coalition: false, votes: 22959, mandates: 9 },
      { list: "CH", name: "CHEGA", partySlugs: ["chega"], coalition: false, votes: 12562, mandates: 4 },
      { list: "CDS-PP", name: "CDS — Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 5374, mandates: 2 },
      { list: "IL", name: "Iniciativa Liberal", partySlugs: ["il"], coalition: false, votes: 3481, mandates: 1 },
      { list: "PAN", name: "PESSOAS — ANIMAIS — NATUREZA", partySlugs: ["pan"], coalition: false, votes: 2531, mandates: 1 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 2217, mandates: 0 },
      { list: "B.E.", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 1912, mandates: 0 },
      { list: "PTP", name: "Partido Trabalhista Português", partySlugs: ["ptp"], coalition: false, votes: 1222, mandates: 0 },
      { list: "L", name: "LIVRE", partySlugs: ["livre"], coalition: false, votes: 905, mandates: 0 },
      { list: "ADN", name: "ALTERNATIVA DEMOCRÁTICA NACIONAL", partySlugs: ["adn"], coalition: false, votes: 772, mandates: 0 },
      { list: "MPT", name: "Partido da Terra", partySlugs: ["mpt"], coalition: false, votes: 577, mandates: 0 },
      { list: "R.I.R.", name: "Reagir Incluir Reciclar", partySlugs: ["rir"], coalition: false, votes: 527, mandates: 0 },
    ],
  },
  // Mapa Oficial n.º 2/2025 (DR 1.ª série n.º 62, 28-03-2025). Identical to the JORAM edition (Mapa Oficial n.º 1/2025).
  // The results table prints full names only; acronyms from the deputies list where elected, the parties' usual ones otherwise (FM for Força Madeira is our abbreviation).
  {
    id: "regionais-madeira-2025", type: "regionais", name: "Regionais da Madeira 2025", date: "2025-03-23",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/2025_alram_mapa_oficial_dre.pdf",
    organ: "ALRAM", top: "LOCAL-300000", registered: 255380, voters: 142959, blank: 715, null: 2581, seats: 47,
    lists: [
      { list: "PPD/PSD", name: "Partido Social Democrata", partySlugs: ["psd"], coalition: false, votes: 62059, mandates: 23 },
      { list: "JPP", name: "Juntos pelo Povo", partySlugs: ["jpp"], coalition: false, votes: 30091, mandates: 11 },
      { list: "PS", name: "Partido Socialista", partySlugs: ["ps"], coalition: false, votes: 22351, mandates: 8 },
      { list: "CH", name: "CHEGA", partySlugs: ["chega"], coalition: false, votes: 7821, mandates: 3 },
      { list: "CDS-PP", name: "CDS — Partido Popular", partySlugs: ["cds-pp"], coalition: false, votes: 4289, mandates: 1 },
      { list: "IL", name: "Iniciativa Liberal", partySlugs: ["il"], coalition: false, votes: 3097, mandates: 1 },
      { list: "PCP-PEV", name: "CDU — Coligação Democrática Unitária", partySlugs: ["pcp", "pev"], coalition: true, votes: 2543, mandates: 0 },
      { list: "PAN", name: "PESSOAS — ANIMAIS — NATUREZA", partySlugs: ["pan"], coalition: false, votes: 2323, mandates: 0 },
      { list: "B.E.", name: "Bloco de Esquerda", partySlugs: ["be"], coalition: false, votes: 1586, mandates: 0 },
      { list: "L", name: "LIVRE", partySlugs: ["livre"], coalition: false, votes: 959, mandates: 0 },
      { list: "FM", name: "FORÇA MADEIRA", partySlugs: [], coalition: false, votes: 790, mandates: 0 },
      { list: "ADN", name: "ALTERNATIVA DEMOCRÁTICA NACIONAL", partySlugs: ["adn"], coalition: false, votes: 691, mandates: 0 },
      { list: "PPM", name: "Partido Popular Monárquico", partySlugs: ["ppm"], coalition: false, votes: 576, mandates: 0 },
      { list: "ND", name: "NOVA DIREITA", partySlugs: ["nova-direita"], coalition: false, votes: 487, mandates: 0 },
    ],
  },
];
