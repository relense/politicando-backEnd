/*
 * Who leads each party with seats in parliament. No open source says this (the parliament's
 * data only names each parliamentary group's leader), so it's kept by hand. Update it, and
 * LEADERS_AS_OF, when a party changes leader.
 *
 * `since` is the day they were elected to the post (YYYY-MM-DD), always with the report that
 * says so in `sinceSource`; null when no source gave a date. Never guessed.
 *
 * src/parties/watch notices when this goes stale (docs/leadership-watch.md): leadership news
 * and a monthly read of each party's `checkUrl` raise possible changes in the admin feedback
 * inbox. A person checks them and updates this file; nothing changes it automatically.
 * No `checkUrl` for Chega (its site refuses bots), Livre (its bodies page names the spokespeople
 * without saying they are) or the Bloco (same, for the coordinator): the news covers them.
 */

export const LEADERS_AS_OF = "2026-12-10";

export interface Leader {
  name: string;
  /** Set when they sit in parliament now. */
  deputyId: number | null;
  /** Set when they're in the Government now. */
  governmentMemberId: string | null;
  /** When they were elected to the post (YYYY-MM-DD), from `sinceSource`; null when no source says. */
  since: string | null;
  sinceSource: string | null;
}

export interface PartyLeader extends Leader {
  party: string;
  title: string;
  /** Who shares the post, for parties led jointly (Livre's two spokespeople). */
  coLeaders?: Leader[];
  /**
   * When who leads the party is in question (a court annulled the leadership's election, a
   * contested vote): what happened, in a sentence for readers, and the report that says so.
   */
  disputed?: { note: string; source: string };
  /**
   * The party's own page that names its leader, read once a month to confirm the list
   * (src/parties/watch/sites.ts). Null when no page the bot can read says it.
   */
  checkUrl: string | null;
}

export const PARTY_LEADERS_LIST: readonly PartyLeader[] = [
  {
    party: "psd", checkUrl: "https://www.psd.pt/pt/presidente", name: "Luís Montenegro", title: "Presidente do PSD", deputyId: null, governmentMemberId: "6d6019aee9774dde80cc8342401a7065",
    since: "2022-05-28", sinceSource: "https://rr.pt/noticia/politica/2022/05/28/luis-montenegro-e-o-novo-lider-do-psd/286237/",
  },
  {
    party: "chega", checkUrl: null, name: "André Ventura", title: "Presidente do CHEGA", deputyId: 6535, governmentMemberId: null,
    since: "2019-06-30", sinceSource: "https://observador.pt/2019/06/30/chega-chama-gnr-condenado-por-matar-jovem-cigano-para-liderar-lista-no-porto/",
  },
  {
    party: "ps", checkUrl: "https://ps.pt/orgaos-do-partido-socialista/secretariado-nacional/", name: "José Luís Carneiro", title: "Secretário-Geral do Partido Socialista", deputyId: 2105, governmentMemberId: null,
    since: "2025-06-28",
    sinceSource: "https://www.rtp.pt/noticias/politica/somos-um-partido-de-oposicao-a-este-governo-jose-luis-carneiro-e-o-novo-secretario-geral-do-ps_n1665589",
  },
  {
    party: "il", checkUrl: "https://iniciativaliberal.pt/pessoas/comissao-executiva/", name: "Mariana Leitão", title: "Presidente da Iniciativa Liberal", deputyId: 7973, governmentMemberId: null,
    since: "2025-07-19", sinceSource: "https://eco.sapo.pt/2025/07/19/mariana-leitao-eleita-presidente-da-iniciativa-liberal-com-73-dos-votos/",
  },
  {
    // Two spokespeople since the 17th congress (2026-07-12), when Jorge Pinto replaced Rui Tavares.
    // Isabel Mendes Lopes has been one since 2024 (re-elected then); no source found gives that day.
    party: "livre", checkUrl: null, name: "Isabel Mendes Lopes", title: "Porta-voz do LIVRE", deputyId: 7356, governmentMemberId: null,
    since: null, sinceSource: null,
    coLeaders: [
      {
        name: "Jorge Pinto", deputyId: 8869, governmentMemberId: null,
        since: "2026-07-12", sinceSource: "https://www.dnoticias.pt/2026/7/12/498735-isabel-mendes-lopes-e-jorge-pinto-eleitos-porta-vozes-do-livre-por-larga-maioria/",
      },
    ],
  },
  {
    party: "pcp", checkUrl: "https://www.pcp.pt/secret%C3%A1rio-geral-do-pcp", name: "Paulo Raimundo", title: "Secretário-Geral do PCP", deputyId: 8719, governmentMemberId: null,
    since: "2022-11-12", sinceSource: "https://rr.pt/noticia/politica/2022/11/12/paulo-raimundo-eleito-secretario-geral-do-pcp-por-unanimidade/307782/",
  },
  {
    party: "cds-pp", checkUrl: "https://www.cds.pt/orgaosnacionais.html", name: "Nuno Melo", title: "Presidente do CDS-PP", deputyId: null, governmentMemberId: "8c442f363dee49d7b0edeaa841b51c80",
    since: "2022-04-03", sinceSource: "https://www.dnoticias.pt/2022/4/3/304581-partido-confirma-hoje-nuno-melo-como-lider-e-elege-orgaos-nacionais/",
  },
  {
    party: "be", checkUrl: null, name: "José Manuel Pureza", title: "Coordenador do Bloco de Esquerda", deputyId: null, governmentMemberId: null,
    since: "2025-11-30", sinceSource: "https://rr.pt/noticia/politica/2025/11/30/novo-coordenador-do-bloco-diz-que-e-preciso-outro-caminho-que-comeca-na-greve-geral/449967/",
  },
  {
    // First elected in 2021. Her re-election (December 2025) was annulled by the Constitutional
    // Court in July 2026 and the party called a new congress; she still acts as spokesperson.
    party: "pan", disputed: {
      note: "O Tribunal Constitucional anulou a eleição dos órgãos nacionais do PAN de dezembro de 2025 e recusou o recurso do partido. Está marcado um novo congresso.",
      source: "https://www.rtp.pt/noticias/politica/tc-recusa-recurso-do-pan-e-mantem-invalidade-da-eleicao-dos-orgaos-nacionais_n1764860",
    },
    checkUrl: "https://www.pan.com.pt/estrutura/", name: "Inês de Sousa Real", title: "Porta-voz do PAN", deputyId: 6864, governmentMemberId: null,
    since: "2021-06-06", sinceSource: "https://eco.sapo.pt/2021/06/06/ines-sousa-real-eleita-porta-voz-do-pan/",
  },
  // The party's founder; no source found gives the day he became secretary-general.
  { party: "jpp", checkUrl: "https://juntospelopovo.pt/orgaos-nacionais/", name: "Élvio Sousa", title: "Secretário-Geral do JPP", deputyId: null, governmentMemberId: null, since: null, sinceSource: null },
];

export const leaderOf = (party: string) => PARTY_LEADERS_LIST.find((l) => l.party === party) ?? null;
