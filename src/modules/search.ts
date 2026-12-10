import { sql, type SQL } from "drizzle-orm";
import { escapeLike, searchWords } from "./articles/routes.js";

/*
 * Word search shared by the lists that take `q` (blog, agenda, votes, podcast). Same rule as
 * GET /initiatives: Portuguese stemming ("habitação" finds "habitacional"), or else every word
 * found somewhere in the text, ignoring case and accents ("orcamento" finds "Orçamento").
 */

/** Lowercase, without accents, as foldText does in JS (translate(): no extension to install). */
export const foldedSql = (text: SQL) => sql`translate(lower(${text}), 'áàâãäåéèêëíìîïóòôõöúùûüçñý', 'aaaaaaeeeeiiiiooooouuuucny')`;

export const matchesText = (text: SQL, q: string): SQL => {
  const words = searchWords(q);
  const folded = foldedSql(text);
  const everyWord = words.length > 0 ? sql.join(words.map((w) => sql`${folded} like ${`%${escapeLike(w)}%`}`), sql` and `) : sql`false`;
  return sql`(to_tsvector('portuguese', ${text}) @@ websearch_to_tsquery('portuguese', ${q}) or (${everyWord}))`;
};
