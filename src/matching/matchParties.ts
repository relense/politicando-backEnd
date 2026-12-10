export const MIN_TOP_PARTY_MENTIONS = 2;
export const MIN_OTHER_PARTY_MENTIONS = 1;
export const MAX_PARTIES_PER_ARTICLE = 4;
/** A party in the headline is what the article is about, so it counts for more. */
export const TITLE_MENTION_WEIGHT = 2;

export interface MatchableParty {
  id: number;
  acronym: string;
  terms: string[];
}

/**
 * Where a name was found: the headline, the summary under it (the excerpt we store), or only
 * further down the page. Only headline and summary matches are linked to a person or party
 * page: a name deep in a long page (a roundup of the hour's news) says little about the article.
 */
export type MatchedOn = "title" | "excerpt" | "body";
export const isLinkable = (match: { matchedOn: MatchedOn }) => match.matchedOn !== "body";

/**
 * An article to match. `content` is everything under the headline (summary and body);
 * `lead` is the summary, as stored in the excerpt. Without `lead`, all of `content` counts as
 * the summary (re-matching stored articles, which keep only headline and excerpt).
 */
export interface MatchText {
  title: string;
  content: string;
  lead?: string;
}

export interface PartyMatch {
  partyId: number;
  mentions: number;
  matchedOn: MatchedOn;
}

/** A sitting deputy, matched by their parliamentary name ("Francisco César"). */
export interface MatchableDeputy {
  id: number;
  partyId: number | null;
  /** The full name and distinctive short names, which always count. */
  terms: string[];
  /** `terms` plus common short names ("Ventura"), used only when the article gives context. */
  contextTerms?: string[];
}

export interface DeputyMatch {
  deputyId: number;
  mentions: number;
  matchedOn: MatchedOn;
}

/**
 * A name followed by one of these is a foreign party: "Partido Socialista
 * francês", "CDU alemã", "PSD romeno", "Partido Socialista Europeu".
 */
const FOREIGN_QUALIFIER = [
  "alem[ãa]o?", "alem[ãa]es", "espanh[oó]l", "espanhola", "franc[eê]s", "francesa",
  "italian[oa]", "brit[âa]nic[oa]", "ingl[eê]s", "inglesa", "sueco", "sueca", "dinamarqu[eê]s",
  "dinamarquesa", "holand[eê]s", "holandesa", "belga", "grego", "grega", "romeno", "romena",
  "b[úu]lgaro", "b[úu]lgara", "h[úu]ngaro", "h[úu]ngara", "polaco", "polaca", "brasileir[oa]",
  "angolan[oa]", "mo[çc]ambican[oa]", "[Ee]uropeu", "[Ee]uropeia", "[Oo]per[áa]rio", "[Oo]brero", "de Merz",
  "de (?:Pedro )?S[áa]nchez", "de Macron", "de Lula", "de Starmer", "de Meloni",
  "d[aeo]s? (?:Alemanha|Espanha|Fran[çc]a|It[áa]lia|Reino Unido|Su[ée]cia|Dinamarca|Holanda|B[ée]lgica|Gr[ée]cia|Rom[ée]nia|Bulg[áa]ria|Hungria|Pol[óo]nia|Brasil|Angola|Mo[çc]ambique|Cabo Verde)",
].join("|");

const toPattern = (term: string) =>
  term
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"))
    .join("\\s+");

/**
 * Builds one regex for a party. Longer terms are tried first so "CDS-PP" isn't
 * seen as "CDS", and a term followed by another in brackets, such as
 * "Partido Socialista (PS)", is consumed as a single mention.
 */
export const buildPartyRegex = (terms: string[]): RegExp => {
  const patterns = [...new Set(terms.map((term) => term.trim()))]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(toPattern);
  if (patterns.length === 0) throw new Error("A party needs at least one term");
  const any = patterns.join("|");
  return new RegExp(
    // A term starting with a comma (", Chega") naturally follows a letter.
    `(?:(?<![\\p{L}\\p{N}])|(?=,))(?:${any})(?:\\s*\\((?:${any})\\))?(?![\\p{L}\\p{N}])` +
      `(?![-/]CSU)(?!\\s+(?:${FOREIGN_QUALIFIER})(?![\\p{L}\\p{N}]))`,
    "gu",
  );
};

const regexCache = new Map<string[], RegExp>();
const regexFor = (entity: { terms: string[] }) => {
  let regex = regexCache.get(entity.terms);
  if (!regex) {
    regex = buildPartyRegex(entity.terms);
    regexCache.set(entity.terms, regex);
  }
  return regex;
};

const count = (text: string, regex: RegExp) => [...text.matchAll(regex)].length;

/** Total mentions of any party, used to decide whether an article is worth opening. */
export const countMentions = (text: string, entities: { terms: string[] }[]) =>
  entities.reduce((total, entity) => total + count(text, regexFor(entity)), 0);

const weighted = (article: MatchText, regex: RegExp) =>
  count(article.title, regex) * TITLE_MENTION_WEIGHT + count(article.content, regex);

const placed = (article: MatchText, regex: RegExp): MatchedOn => {
  if (count(article.title, regex) > 0) return "title";
  return count(article.lead ?? article.content, regex) > 0 ? "excerpt" : "body";
};

/**
 * Deputies named in an article, most mentioned first. A common short name counts only
 * when the article also names the deputy's party (per `partyMentioned`) or uses one of
 * their always-counting names.
 */
export const matchDeputies = (
  article: MatchText,
  deputies: MatchableDeputy[],
  partyMentioned: (partyId: number) => boolean = () => false,
): DeputyMatch[] =>
  deputies
    .map((deputy) => {
      const plain = weighted(article, regexFor(deputy));
      const hasContext = plain > 0 || (deputy.partyId !== null && partyMentioned(deputy.partyId));
      const regex = deputy.contextTerms && hasContext ? regexFor({ terms: deputy.contextTerms }) : regexFor(deputy);
      return { deputyId: deputy.id, mentions: weighted(article, regex), matchedOn: placed(article, regex) };
    })
    .filter(({ mentions }) => mentions > 0)
    .sort((a, b) => b.mentions - a.mentions || a.deputyId - b.deputyId);

/** Someone matched by name: always by `terms`, by `contextTerms` only when `context` fits. */
export interface MatchablePerson<Id> {
  id: Id;
  terms: string[];
  contextTerms?: string[];
  /** The article must match this (or use a full term) for `contextTerms` to count. */
  context?: RegExp;
  /** Phrases removed before counting `contextTerms`, such as the country "o Montenegro". */
  exclude?: RegExp;
}

/**
 * People named in an article, most mentioned first. Used for members of the Government,
 * who are mostly named in full; a few have a short name that needs context.
 */
export const matchNames = <Id extends string | number>(
  article: MatchText,
  people: MatchablePerson<Id>[],
): { id: Id; mentions: number; matchedOn: MatchedOn }[] =>
  people
    .map((person) => {
      const full = regexFor(person);
      const plain = weighted(article, full);
      if (!person.contextTerms) return { id: person.id, mentions: plain, matchedOn: placed(article, full) };
      const all = `${article.title}\n${article.content}`;
      if (plain === 0 && !person.context?.test(all)) return { id: person.id, mentions: 0, matchedOn: "body" as MatchedOn };
      const strip = (text: string) => (person.exclude ? text.replace(person.exclude, " ") : text);
      const stripped: MatchText = {
        title: strip(article.title),
        content: strip(article.content),
        ...(article.lead === undefined ? {} : { lead: strip(article.lead) }),
      };
      const short = regexFor({ terms: person.contextTerms });
      const mentions = weighted(stripped, short);
      const [a, b] = [placed(article, full), placed(stripped, short)];
      const order: MatchedOn[] = ["title", "excerpt", "body"];
      return { id: person.id, mentions: Math.max(plain, mentions), matchedOn: order[Math.min(order.indexOf(a), order.indexOf(b))]! };
    })
    .filter(({ mentions }) => mentions > 0)
    .sort((a, b) => b.mentions - a.mentions || String(a.id).localeCompare(String(b.id)));

/**
 * Scores parties and deputies together. A deputy's mentions also count for their party,
 * but an article still needs at least one direct party mention to be kept, so a namesake
 * of a deputy in a football story doesn't make it political.
 */
export const matchArticle = (
  article: MatchText,
  parties: MatchableParty[],
  deputies: MatchableDeputy[] = [],
): { parties: PartyMatch[]; deputies: DeputyMatch[] } => {
  const direct = new Map(parties.map((party) => [party.id, weighted(article, regexFor(party))]));
  const deputyMatches = matchDeputies(article, deputies, (id) => (direct.get(id) ?? 0) > 0);
  const partyOf = new Map(deputies.map((deputy) => [deputy.id, deputy.partyId]));

  const anyDirect = [...direct.values()].some((mentions) => mentions > 0);
  if (!anyDirect) return { parties: [], deputies: [] };

  const total = new Map(direct);
  // A party not in the headline or summary is still placed there by a member who is.
  const viaMember = new Map<number, MatchedOn>();
  for (const { deputyId, mentions, matchedOn } of deputyMatches) {
    const partyId = partyOf.get(deputyId);
    if (partyId != null && total.has(partyId)) total.set(partyId, total.get(partyId)! + mentions);
    if (partyId != null && isLinkable({ matchedOn }) && viaMember.get(partyId) !== "title") viaMember.set(partyId, matchedOn);
  }
  const partyPlace = (party: MatchableParty): MatchedOn => {
    const own = placed(article, regexFor(party));
    return own === "body" ? (viaMember.get(party.id) ?? "body") : own;
  };

  const ranked = parties
    .map((party) => ({ party, mentions: total.get(party.id) ?? 0 }))
    .filter(({ mentions }) => mentions >= MIN_OTHER_PARTY_MENTIONS)
    .sort(
      (a, b) =>
        b.mentions - a.mentions || a.party.acronym.localeCompare(b.party.acronym),
    );

  const top = ranked[0];
  if (!top || top.mentions < MIN_TOP_PARTY_MENTIONS) return { parties: [], deputies: [] };

  // Every party found, most mentioned first: the caller links the first MAX_PARTIES_PER_ARTICLE
  // of those placed in the headline or summary (see `linkableParties`).
  return {
    parties: ranked.map(({ party, mentions }) => ({ partyId: party.id, mentions, matchedOn: partyPlace(party) })),
    deputies: deputyMatches,
  };
};

/** The parties an article is linked to: placed in its headline or summary, at most MAX_PARTIES_PER_ARTICLE. */
export const linkableParties = (matches: PartyMatch[]) => matches.filter(isLinkable).slice(0, MAX_PARTIES_PER_ARTICLE);

/** The parties an article names, wherever (the first MAX_PARTIES_PER_ARTICLE). */
export const matchParties = (article: MatchText, parties: MatchableParty[]): PartyMatch[] =>
  matchArticle(article, parties).parties.slice(0, MAX_PARTIES_PER_ARTICLE);
