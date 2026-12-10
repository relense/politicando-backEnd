/**
 * Shorter names the press uses for members of the Government, keyed by their name on the
 * portal. The full name always counts. A `standalone` name counts on its own: only
 * distinctive forms ("Miranda Sarmento", never a lone surname, and never one that is also a
 * place or another public figure, like "Castelo Branco", "Espírito Santo" or "Marques Mendes").
 * A `withContext` name counts only when the article also has one of the `context` words or
 * the full name, and never in an `exclude` phrase.
 *
 * "Montenegro" is also a country, written with an article ("o Montenegro", "no
 * Montenegro"); the Prime Minister is named without one ("Montenegro disse").
 */
export const GOVERNMENT_ALIASES: Readonly<
  Record<string, { standalone?: string[]; withContext?: string[]; context?: RegExp; exclude?: RegExp }>
> = {
  // Checked against headlines (2026-12): the press names these ministers by two surnames.
  "Joaquim Miranda Sarmento": { standalone: ["Miranda Sarmento"] },
  "António Leitão Amaro": { standalone: ["Leitão Amaro"] },
  "Carlos Abreu Amorim": { standalone: ["Abreu Amorim"] },
  "Miguel Pinto Luz": { standalone: ["Pinto Luz"] },
  "Manuel Castro Almeida": { standalone: ["Castro Almeida"] },
  "Maria do Rosário Palma Ramalho": { standalone: ["Palma Ramalho", "Rosário Palma Ramalho"] },
  "Margarida Balseiro Lopes": { standalone: ["Balseiro Lopes"] },
  "Maria da Graça Carvalho": { standalone: ["Graça Carvalho"] },
  "Rita Alarcão Júdice": { standalone: ["Rita Júdice", "Alarcão Júdice"] },
  "Luís Montenegro": {
    withContext: ["Montenegro"],
    context: /primeiro-ministro|Governo|PSD|executivo|São Bento/i,
    exclude: /(?<![\p{L}])(?:[Oo]|[DdNn]o|[Aa]o|[Pp]elo)\s+Montenegro(?![\p{L}])/gu,
  },
};
