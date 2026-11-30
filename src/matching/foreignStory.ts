/*
 * Foreign politics that names a party like ours: "a derrota do Partido Socialista de Pedro Sánchez
 * nas eleições em Espanha" isn't about the PS. The party regex (matchParties.ts) catches a name
 * followed by a qualifier ("Partido Socialista espanhol"), but not an article that sets the country
 * once and then just says "o Partido Socialista". This looks at the whole article instead.
 *
 * An article is foreign when it names another country, its places or its politicians at least
 * FOREIGN_MIN times and nothing ties it to Portugal: no Portuguese place or institution here, and
 * (checked by the caller) no deputy, member of the Government, the President or a local official.
 * A Portuguese reaction ("o PS felicitou o PSOE") names someone of ours, so it stays.
 */

export const FOREIGN_MIN = 2;

const words = (list: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.join("|")})(?![\\p{L}\\p{N}])`, "gu");

const FOREIGN = words([
  // Countries with parties named like ours, and the big ones in our news.
  "Espanha", "espanh[oó]is", "espanhol", "espanholas?", "Madrid", "Catalunha",
  "Fran[çc]a", "franc[eê]s", "francesas?", "franceses", "Paris",
  "Alemanha", "alem[ãa]o", "alem[ãa]", "alem[ãa]es", "Berlim",
  "It[áa]lia", "italian[oa]s?", "Roma",
  "Reino Unido", "brit[âa]nic[oa]s?", "Londres",
  "Brasil", "brasileir[oa]s?", "Bras[íi]lia",
  "Estados Unidos", "norte-american[oa]s?", "Washington", "Casa Branca",
  "Rom[ée]nia", "romen[oa]s?", "Gr[ée]cia", "B[ée]lgica", "Pa[íi]ses Baixos", "Holanda", "Pol[óo]nia", "Hungria",
  "Angola", "angolan[oa]s?", "Mo[çc]ambique", "mo[çc]ambican[oa]s?", "Cabo Verde", "Venezuela", "Argentina",
  // Their parties and leaders.
  "PSOE", "S[áa]nchez", "Feij[óo]o", "Vox", "Sumar", "Podemos", "Puigdemont",
  "Macron", "Le Pen", "Bardella", "M[ée]lenchon",
  "Merz", "Scholz", "SPD", "AfD",
  "Meloni", "Starmer", "Farage", "Lula", "Bolsonaro", "Trump", "Biden", "Orb[áa]n",
]);

const PORTUGUESE = words([
  "Portugal", "portugu[eê]s", "portuguesas?", "portugueses", "nacional",
  "Assembleia da Rep[úu]blica", "S[ãa]o Bento", "Bel[ée]m",
  "Lisboa", "Porto", "Coimbra", "Braga", "Faro", "Madeira", "madeirenses?", "A[çc]ores", "a[çc]orian[oa]s?",
  "Governo Regional", "autarquias?", "aut[áa]rquicas", "c[âa]maras? municipa(?:l|is)",
  // Parties no other country has.
  "Chega", "Iniciativa Liberal", "Bloco de Esquerda", "CDS-PP", "PCP", "JPP",
]);

const count = (text: string, regex: RegExp) => [...text.matchAll(regex)].length;

/** Whether an article is about another country's politics (see above). `anchored`: someone of ours is named. */
export const isForeignStory = (article: { title: string; content: string }, anchored: boolean): boolean => {
  if (anchored) return false;
  const text = `${article.title}\n${article.content}`;
  return count(text, FOREIGN) >= FOREIGN_MIN && count(text, PORTUGUESE) === 0;
};
