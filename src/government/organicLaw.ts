/*
 * The Government's organic decree-law (Lei Orgânica): what each ministry is for and what its
 * minister directs, one article per ministry, plus the Prime Minister's powers. Read from the
 * official PDF in the Diário da República; amendments that rewrite an article are read too, and
 * their new paragraphs are given alongside the original.
 *
 * A new Government publishes a new decree: add it here (and its amendments as they come).
 */

export interface LegalDocument {
  /** "Decreto-Lei n.º 87-A/2025" */
  label: string;
  /** The official PDF (files.diariodarepublica.pt), which the job reads. */
  pdf: string;
  /** Its page on diariodarepublica.pt, for readers. */
  url: string;
}

export interface OrganicLaw extends LegalDocument {
  /** "orgânica do XXV Governo" */
  name: string;
  /** Article on the Prime Minister's powers. */
  primeMinisterArticle: number;
  amendments: LegalDocument[];
}

export const ORGANIC_LAWS: Record<string, OrganicLaw> = {
  gc25: {
    label: "Decreto-Lei n.º 87-A/2025",
    name: "orgânica do XXV Governo",
    pdf: "https://files.diariodarepublica.pt/1s/2025/07/14201/0000200027.pdf",
    url: "https://diariodarepublica.pt/dr/detalhe/decreto-lei/87-a-2025-926483751",
    primeMinisterArticle: 6,
    amendments: [
      {
        label: "Decreto-Lei n.º 131/2025",
        pdf: "https://files.diariodarepublica.pt/1s/2025/12/24700/0003900045.pdf",
        url: "https://files.diariodarepublica.pt/1s/2025/12/24700/0003900045.pdf",
      },
    ],
  },
};

export interface Article {
  number: number;
  heading: string;
  text: string;
}

/** Page furniture repeated on every page of a Diário da República PDF. */
const FURNITURE = [/^\d+\/\d+$/, /^(Decreto-Lei|Declaração de Retificação) n\.º [\d/-]+[A-Z]?(\/\d+)?$/, /^SUPLEMENTO$/, /^(SUPLEMENTO )?1\.ª série$/, /^N\.º \d+$/, /^\d{2}-\d{2}-\d{4}$/, /^\d{9}$/];

const tidy = (raw: string) =>
  raw
    .replace(/­/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !FURNITURE.some((pattern) => pattern.test(line)));

/** The decree's articles, by number, from its text (pdftotext). */
export const splitArticles = (raw: string) => {
  const lines = tidy(raw);
  const articles = new Map<number, Article>();
  let current: { number: number; lines: string[] } | null = null;
  const close = () => {
    if (!current || articles.has(current.number)) return;
    const [heading = "", ...body] = current.lines;
    articles.set(current.number, { number: current.number, heading, text: body.join("\n").trim() });
  };
  for (const line of lines) {
    const start = /^Artigo (\d+)\.º$/.exec(line);
    if (start) {
      close();
      current = { number: Number(start[1]), lines: [] };
    } else if (current) current.lines.push(line);
  }
  close();
  return articles;
};

/**
 * Articles an amending decree rewrites: «Artigo 15.º […] 10 — new text…» blocks. Paragraphs left
 * as "[...]" are unchanged, so only the rewritten ones are kept.
 */
export const amendedArticles = (raw: string, amends: string) => {
  const lines = tidy(raw);
  // Only the amending decree's articles that rewrite `amends` ("Decreto-Lei n.º 87-A/2025"): an
  // amending decree can change other decrees too. Its own articles start "Artigo 2.º" outside «».
  const sections: string[] = [];
  let quoted = false;
  let current: string[] | null = null;
  for (const line of lines) {
    if (!quoted && /^Artigo \d+\.º$/.test(line)) {
      if (current) sections.push(current.join("\n"));
      current = [];
      continue;
    }
    if (line.includes("«")) quoted = true;
    if (line.includes("»")) quoted = false;
    current?.push(line);
  }
  if (current) sections.push(current.join("\n"));
  const text = sections.filter((s) => /seguinte redação/.test(s) && s.split("«")[0]!.includes(amends)).join("\n");
  const changes = new Map<number, string>();
  for (const match of text.matchAll(/«Artigo (\d+)\.º\n([\s\S]*?)»/g)) {
    const kept = match[2]!
      .split("\n")
      .filter((line) => !/^(\d+ — |[a-z]\) )?\[\.\.\.\]$/.test(line) && line !== "[...]")
      .join("\n")
      .trim();
    if (kept) changes.set(Number(match[1]), [changes.get(Number(match[1])), kept].filter(Boolean).join("\n"));
  }
  return changes;
};

const normal = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/^ministr[oa]s?( de estado)?( adjunt[oa])?( e)?\s+/, "")
    .replace(/\b(e|da|de|do|das|dos)\b/g, " ")
    .replace(/[^a-z]+/g, " ")
    .trim();

/** The article on a ministry ("Negócios Estrangeiros", "Ministro da Presidência"), or null. */
export const articleForArea = (articles: Map<number, Article>, law: OrganicLaw, area: string, areaName: string) => {
  if (area === "primeiro-ministro") return articles.get(law.primeMinisterArticle) ?? null;
  const wanted = normal(areaName);
  // The ministries' own articles come after the general ones (composition, powers). Matched by
  // heading, or, when the PDF lost the heading, by the first sentence ("1 — O Ministério da
  // Defesa Nacional é o departamento…").
  const later = [...articles.values()].filter((article) => article.number > law.primeMinisterArticle);
  const opening = (article: Article) => /^1 — O Ministério (?:da |do |dos |das |de )?(.+?) é o departamento/.exec(`${article.heading} ${article.text}`)?.[1] ?? null;
  const found =
    later.find((article) => normal(article.heading) === wanted) ??
    later.find((article) => {
      const name = opening(article);
      return name !== null && normal(name) === wanted;
    }) ??
    null;
  if (found && found.heading.startsWith("1 — ")) return { ...found, heading: areaName, text: `${found.heading}\n${found.text}` };
  return found;
};
