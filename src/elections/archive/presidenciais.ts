import type { ArchiveElection } from "./index.js";

/*
 * Presidenciais 1976–2006, from the CNE's maps (2011 on come from the results site). `list` is the
 * name the candidate was known by, `name` their full name as printed.
 */
export const ARCHIVE_PRESIDENCIAIS: ArchiveElection[] = [
  // The map prints national totals only (no per-district breakdown).
  // Scanned map (DR I série n.º 156, suplemento, 6-7-1976); figures read from the page image.
  // Elected: António dos Santos Ramalho Eanes.
  {
    id: "presidenciais-1976", type: "presidenciais", name: "Presidenciais 1976", date: "1976-06-27",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_pr_1976.pdf",
    organ: "PR", top: "GLOBAL-990000", registered: 6467480, voters: 4881125, blank: 20253, null: 43242, seats: null,
    lists: [
      { list: "Ramalho Eanes", name: "António dos Santos Ramalho Eanes", partySlugs: [], coalition: false, votes: 2967137, mandates: null },
      { list: "Otelo Saraiva de Carvalho", name: "Otelo Nuno Romão Saraiva de Carvalho", partySlugs: [], coalition: false, votes: 792760, mandates: null },
      { list: "Pinheiro de Azevedo", name: "José Baptista Pinheiro de Azevedo", partySlugs: [], coalition: false, votes: 692147, mandates: null },
      { list: "Octávio Pato", name: "Octávio Floriano Rodrigues Pato", partySlugs: [], coalition: false, votes: 365586, mandates: null },
    ],
  },
  // The map prints national totals only (no per-district breakdown).
  // Scanned map on page 1 of the 24-page PDF (DR I série n.º 297, 3.º suplemento, 26-12-1980); the other pages are unrelated CTT/TLP tariffs. Printed valid total 5 780 242 matches the sum.
  // Elected: António dos Santos Ramalho Eanes.
  {
    id: "presidenciais-1980", type: "presidenciais", name: "Presidenciais 1980", date: "1980-12-07",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_pr_1980.pdf",
    organ: "PR", top: "GLOBAL-990000", registered: 6920869, voters: 5840332, blank: 16076, null: 44014, seats: null,
    lists: [
      { list: "Ramalho Eanes", name: "António dos Santos Ramalho Eanes", partySlugs: [], coalition: false, votes: 3262520, mandates: null },
      { list: "Soares Carneiro", name: "António da Silva Osório Soares Carneiro", partySlugs: [], coalition: false, votes: 2325481, mandates: null },
      { list: "Otelo Saraiva de Carvalho", name: "Otelo Nuno Romão Saraiva de Carvalho", partySlugs: [], coalition: false, votes: 85896, mandates: null },
      { list: "Galvão de Melo", name: "Carlos Galvão de Melo", partySlugs: [], coalition: false, votes: 48468, mandates: null },
      { list: "Pires Veloso", name: "António Elísio Capelo Pires Veloso", partySlugs: [], coalition: false, votes: 45132, mandates: null },
      { list: "Aires Rodrigues", name: "António Jorge Oliveira Aires Rodrigues", partySlugs: [], coalition: false, votes: 12745, mandates: null },
    ],
  },
  // The map prints national totals only (no per-district breakdown).
  // No candidate won a majority; the map declares Diogo Freitas do Amaral and Mário Soares the runoff candidates. 'elected' refers to the winner of the 2nd round (16-2-1986).
  // Elected: Mário Alberto Nobre Lopes Soares.
  {
    id: "presidenciais-1986", type: "presidenciais", name: "Presidenciais 1986 (1.ª volta)", date: "1986-01-26",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_pr_1986_primeiravolta.pdf",
    organ: "PR", top: "GLOBAL-990000", registered: 7617257, voters: 5742151, blank: 17709, null: 46334, seats: null,
    lists: [
      { list: "Freitas do Amaral", name: "Diogo Pinto de Freitas do Amaral", partySlugs: [], coalition: false, votes: 2629597, mandates: null },
      { list: "Mário Soares", name: "Mário Alberto Nobre Lopes Soares", partySlugs: [], coalition: false, votes: 1443683, mandates: null },
      { list: "Salgado Zenha", name: "Francisco de Almeida Salgado Zenha", partySlugs: [], coalition: false, votes: 1185867, mandates: null },
      { list: "Maria de Lurdes Pintasilgo", name: "Maria de Lurdes Ruivo da Silva Matos Pintasilgo", partySlugs: [], coalition: false, votes: 418961, mandates: null },
    ],
  },
  // The map prints national totals only (no per-district breakdown).
  // Map on the last page of the PDF (DR I série n.º 55, 7-3-1986). Registered voters printed as 7 612 733 (first round: 7 617 257).
  // Elected: Mário Alberto Nobre Lopes Soares.
  {
    id: "presidenciais-1986-2a-volta", type: "presidenciais", name: "Presidenciais 1986 (2.ª volta)", date: "1986-02-16",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_pr_1986_segundavolta.pdf",
    organ: "PR", top: "GLOBAL-990000", registered: 7612733, voters: 5937100, blank: 20436, null: 33844, seats: null,
    lists: [
      { list: "Mário Soares", name: "Mário Alberto Nobre Lopes Soares", partySlugs: [], coalition: false, votes: 3010756, mandates: null },
      { list: "Freitas do Amaral", name: "Diogo Pinto de Freitas do Amaral", partySlugs: [], coalition: false, votes: 2872064, mandates: null },
    ],
  },
  // The map prints national totals only (no per-district breakdown).
  // Rectificação n.º 7/91 (DR I série-A n.º 56, 8-3-1991; resultados_pr_1991_rectificacao.pdf, page 14) only rewords the last paragraph ('é proclamado eleito' -> 'é eleito Presidente da República o candidato Mário Alberto Nobre Lopes Soares'); no figures changed.
  // Elected: Mário Alberto Nobre Lopes Soares.
  {
    id: "presidenciais-1991", type: "presidenciais", name: "Presidenciais 1991", date: "1991-01-13",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_pr_1991.pdf",
    organ: "PR", top: "GLOBAL-990000", registered: 8202812, voters: 5098768, blank: 112877, null: 68037, seats: null,
    lists: [
      { list: "Mário Soares", name: "Mário Alberto Nobre Lopes Soares", partySlugs: [], coalition: false, votes: 3459521, mandates: null },
      { list: "Basílio Horta", name: "Basílio Adolfo Mendonça Horta da Franca", partySlugs: [], coalition: false, votes: 696379, mandates: null },
      { list: "Carlos Carvalhas", name: "Carlos Alberto do Vale Gomes Carvalhas", partySlugs: [], coalition: false, votes: 635373, mandates: null },
      { list: "Carlos Marques", name: "Carlos Manuel Marques da Silva", partySlugs: [], coalition: false, votes: 126581, mandates: null },
    ],
  },
  // The map prints national totals only (no per-district breakdown).
  // The map prints only the two candidates still standing; Jerónimo de Sousa and Alberto Matos, who withdrew before the vote, do not appear on it (any votes for them are not shown separately).
  // Elected: Jorge Fernando Branco de Sampaio.
  {
    id: "presidenciais-1996", type: "presidenciais", name: "Presidenciais 1996", date: "1996-01-14",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_pr_1996.pdf",
    organ: "PR", top: "GLOBAL-990000", registered: 8693636, voters: 5762978, blank: 63463, null: 69328, seats: null,
    lists: [
      { list: "Jorge Sampaio", name: "Jorge Fernando Branco de Sampaio", partySlugs: [], coalition: false, votes: 3035056, mandates: null },
      { list: "Cavaco Silva", name: "Aníbal António Cavaco Silva", partySlugs: [], coalition: false, votes: 2595131, mandates: null },
    ],
  },
  // The map prints national totals only (no per-district breakdown).
  // Mapa Oficial n.º 1/2001 is near the end of the 24-page DR issue (I série-A n.º 34, 9-2-2001). Printed valid total 4 321 899.
  // Elected: Jorge Fernando Branco de Sampaio.
  {
    id: "presidenciais-2001", type: "presidenciais", name: "Presidenciais 2001", date: "2001-01-14",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_pr_2001.pdf",
    organ: "PR", top: "GLOBAL-990000", registered: 8950905, voters: 4449800, blank: 82391, null: 45510, seats: null,
    lists: [
      { list: "Jorge Sampaio", name: "Jorge Fernando Branco de Sampaio", partySlugs: [], coalition: false, votes: 2401015, mandates: null },
      { list: "Ferreira do Amaral", name: "Joaquim Martins Ferreira do Amaral", partySlugs: [], coalition: false, votes: 1498948, mandates: null },
      { list: "António Abreu", name: "António Simões de Abreu", partySlugs: [], coalition: false, votes: 223196, mandates: null },
      { list: "Fernando Rosas", name: "Fernando José Mendes Rosas", partySlugs: [], coalition: false, votes: 129840, mandates: null },
      { list: "Garcia Pereira", name: "António Pestana Garcia Pereira", partySlugs: [], coalition: false, votes: 68900, mandates: null },
    ],
  },
  // The map prints national totals only (no per-district breakdown).
  // Printed valid total 5 487 347.
  // Elected: Aníbal António Cavaco Silva.
  {
    id: "presidenciais-2006", type: "presidenciais", name: "Presidenciais 2006", date: "2006-01-22",
    sourceUrl: "https://www.cne.pt/sites/default/files/dl/resultados_pr_2006.pdf",
    organ: "PR", top: "GLOBAL-990000", registered: 9085339, voters: 5590132, blank: 59636, null: 43149, seats: null,
    lists: [
      { list: "Cavaco Silva", name: "Aníbal António Cavaco Silva", partySlugs: [], coalition: false, votes: 2773431, mandates: null },
      { list: "Manuel Alegre", name: "Manuel Alegre de Melo Duarte", partySlugs: [], coalition: false, votes: 1138297, mandates: null },
      { list: "Mário Soares", name: "Mário Alberto Nobre Lopes Soares", partySlugs: [], coalition: false, votes: 785355, mandates: null },
      { list: "Jerónimo de Sousa", name: "Jerónimo Carvalho de Sousa", partySlugs: [], coalition: false, votes: 474083, mandates: null },
      { list: "Francisco Louçã", name: "Francisco Anacleto Louçã", partySlugs: [], coalition: false, votes: 292198, mandates: null },
      { list: "Garcia Pereira", name: "António Pestana Garcia Pereira", partySlugs: [], coalition: false, votes: 23983, mandates: null },
    ],
  },
];
