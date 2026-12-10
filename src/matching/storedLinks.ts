import { isRoundup, type ArticleKind } from "../ingestion/kind.js";
import {
  countMentions,
  isLinkable,
  matchDeputies,
  matchNames,
  type MatchablePerson,
  type MatchableDeputy,
  type MatchableParty,
  type MatchedOn,
} from "./matchParties.js";

export interface StoredArticle {
  title: string;
  excerpt: string;
  url: string;
  kind: ArticleKind;
}

export interface LinkMatchables {
  parties: MatchableParty[];
  deputies: MatchableDeputy[];
  government: MatchablePerson<string>[];
  president: MatchablePerson<string>[];
  local: MatchablePerson<string>[];
}

type Place = Exclude<MatchedOn, "body">;
/** Where the name was found, and how often (a headline mention counts double), which orders the links. */
export interface Link {
  matchedOn: Place;
  mentions: number;
}

export interface StoredLinks {
  parties: Map<number, Link>;
  deputies: Map<number, Link>;
  government: Map<string, Link>;
  president: Map<string, Link>;
  local: Map<string, Link>;
}

const placeMap = <Id>(found: { id: Id; matchedOn: MatchedOn; mentions: number }[]) =>
  new Map(found.filter(isLinkable).map((m) => [m.id, { matchedOn: m.matchedOn as Place, mentions: m.mentions }]));

/**
 * Who a stored article (headline and excerpt only) is linked to under the rules the scanner
 * applies to new articles: named in the headline or excerpt, never from a roundup. Already
 * judged political when stored, so there's no party gate: a party mention only unlocks short
 * names ("Ventura" next to Chega). A party counts when named, or when a member it links is.
 */
export const storedArticleLinks = (article: StoredArticle, m: LinkMatchables): StoredLinks => {
  if (isRoundup(article.url, article.kind, article.title)) {
    return { parties: new Map(), deputies: new Map(), government: new Map(), president: new Map(), local: new Map() };
  }
  const text = { title: article.title, content: article.excerpt };
  const all = `${article.title}\n${article.excerpt}`;
  const mentioned = (partyId: number) => m.parties.some((p) => p.id === partyId && countMentions(all, [p]) > 0);
  const deputies = placeMap(matchDeputies(text, m.deputies, mentioned).map((d) => ({ ...d, id: d.deputyId })));
  const parties = new Map<number, Link>();
  for (const party of m.parties) {
    const [inTitle, inExcerpt] = [countMentions(article.title, [party]), countMentions(article.excerpt, [party])];
    if (inTitle + inExcerpt > 0) parties.set(party.id, { matchedOn: inTitle > 0 ? "title" : "excerpt", mentions: inTitle * 2 + inExcerpt });
  }
  for (const d of m.deputies) {
    const link = deputies.get(d.id);
    if (!link || d.partyId === null) continue;
    const party = parties.get(d.partyId);
    if (party) party.mentions += link.mentions;
    else parties.set(d.partyId, { ...link });
  }
  return {
    parties,
    deputies,
    government: placeMap(matchNames(text, m.government)),
    president: placeMap(matchNames(text, m.president)),
    local: placeMap(matchNames(text, m.local)),
  };
};
