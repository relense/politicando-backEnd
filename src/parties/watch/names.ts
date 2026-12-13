import { PARTY_LEADERS_LIST, type PartyLeader } from "../leaders.js";

/** Lower case, no accents or punctuation, single spaces: "Inês de Sousa Real" → "ines de sousa real". */
export const nameKey = (name: string) =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const PARTICLES = new Set(["de", "da", "do", "das", "dos", "e"]);
const words = (name: string) => nameKey(name).split(" ").filter((w) => w && !PARTICLES.has(w));

/**
 * The same person, allowing for a name written shorter: "Isabel Lopes" and "Isabel Mendes Lopes"
 * match (every word of the shorter, in order, at least two), "Isabel Mendes" and "Rui Mendes" don't.
 */
export const sameName = (a: string, b: string) => {
  const [short, long] = [words(a), words(b)].sort((x, y) => x.length - y.length) as [string[], string[]];
  if (short.length === 0) return false;
  if (short.length === 1) return long.length === 1 && short[0] === long[0];
  if (short[0] !== long[0] || short.at(-1) !== long.at(-1)) return false;
  let i = 0;
  for (const w of long) if (w === short[i]) i++;
  return i === short.length;
};

/** Everyone our list says holds the post (Livre: both spokespeople). */
export const holdersOf = (leader: PartyLeader) => [leader.name, ...(leader.coLeaders ?? []).map((c) => c.name)];

export const leaderBySlug = (slug: string) => PARTY_LEADERS_LIST.find((l) => l.party === slug) ?? null;

/** For the model: "Porta-voz do LIVRE: Isabel Mendes Lopes e Jorge Pinto". */
export const describeLeader = (leader: PartyLeader) => `${leader.title}: ${holdersOf(leader).join(" e ")}`;
