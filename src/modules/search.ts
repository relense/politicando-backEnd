import { sql, type SQL } from "drizzle-orm";
import { FOLD_LOWER_ARGS } from "../db/schema.js";
import { escapeLike, searchWords } from "./articles/routes.js";

/*
 * Word search shared by the lists that take `q` (blog, agenda, votes, podcast). Same rule as
 * GET /initiatives: Portuguese stemming ("habitação" finds "habitacional"), or else every word
 * found somewhere in the text, ignoring case and accents ("orcamento" finds "Orçamento").
 */

/** Lowercase, without accents, as foldText does in JS (translate(): no extension to install). */
export const foldedSql = (text: SQL) => sql`translate(lower(${text}), ${sql.raw(FOLD_LOWER_ARGS)})`;

/**
 * `stored`: the text's tsvector and folded copy when Postgres keeps them (initiatives.title_words
 * and title_folded), so they aren't worked out for every row on every search.
 */
export const matchesText = (text: SQL, q: string, { stems, folded: storedFolded }: { stems?: SQL; folded?: SQL } = {}): SQL => {
  const words = searchWords(q);
  const folded = storedFolded ?? foldedSql(text);
  const everyWord = words.length > 0 ? sql.join(words.map((w) => sql`${folded} like ${`%${escapeLike(w)}%`}`), sql` and `) : sql`false`;
  return sql`(${stems ?? sql`to_tsvector('portuguese', ${text})`} @@ websearch_to_tsquery('portuguese', ${q}) or (${everyWord}))`;
};
