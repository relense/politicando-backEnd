import Anthropic from "@anthropic-ai/sdk";

/*
 * The model's two jobs for the leadership watch: reading a news article for claims about who
 * leads a party, and reading a party's own page for who it says leads it. Both answer in a fixed
 * JSON shape; null means no usable answer (the caller tries again later).
 */

export const CLAIM_STATUSES = ["elected", "interim", "resigned", "annulled", "candidacy", "congress", "rumor"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export interface Claim {
  /** One of the slugs the model was given. */
  party: string;
  status: ClaimStatus;
  /** Who: the elected, the interim, the one leaving, the candidate. "" for a congress or an annulment. */
  person: string;
  /** The post as the article words it: "porta-voz", "secretário-geral". */
  title: string;
  /** YYYY-MM-DD when the article gives the day (the vote, the congress); "" otherwise. */
  date: string;
}

export interface PartyBrief {
  slug: string;
  acronym: string;
  name: string;
  /** "Porta-voz do LIVRE: Isabel Mendes Lopes e Jorge Pinto" */
  current: string;
}

export interface ArticleToRead {
  source: string;
  publishedAt: Date;
  title: string;
  text: string;
}

export interface PageLeaders {
  /** False when the page doesn't say who leads the party (wrong page, or text the bot can't see). */
  found: boolean;
  leaders: { name: string; title: string }[];
}

export interface LeadershipReader {
  claims(article: ArticleToRead, parties: PartyBrief[]): Promise<Claim[] | null>;
  page(party: PartyBrief, url: string, text: string): Promise<PageLeaders | null>;
}

const NEWS_PROMPT = `Trabalhas num site português de informação política, neutro, que mantém a lista de quem lidera
cada partido (o cargo máximo nacional: presidente, secretário-geral, porta-voz, coordenador).

Recebes uma notícia e os partidos a que diz respeito, com quem a nossa lista dá como líder. Diz o
que a notícia afirma sobre a liderança NACIONAL desses partidos. Uma entrada por facto:
- "elected": alguém foi eleito, reeleito ou designado para o cargo máximo, com resultado já
  conhecido (a votação aconteceu). Também quando a notícia trata alguém como o novo líder em funções.
- "interim": alguém assume o cargo interinamente.
- "resigned": o líder demitiu-se, renunciou ou anunciou que sai.
- "annulled": um tribunal ou órgão do partido anulou a eleição da liderança.
- "candidacy": alguém é ou será candidato à liderança (a votação ainda não aconteceu).
- "congress": vai haver (ou houve) congresso, convenção ou eleições internas para a liderança;
  "date" é o dia (o último dia, se durar vários), quando a notícia o diz.
- "rumor": especulação, possibilidade, "poderá vir a ser".
Não contam: líderes parlamentares, estruturas distritais ou locais, juventudes partidárias,
governo, câmaras municipais, nem outros cargos que não o máximo. Uma notícia que só cita o
líder atual a falar de outro assunto: lista vazia. Na dúvida entre "elected" e "candidacy",
escolhe "candidacy".
"party" é um dos identificadores dados. "person" é o nome completo como aparece ("" para
congress e annulled). "title" é o cargo como a notícia o escreve. "date" é o dia do facto em
AAAA-MM-DD só quando a notícia o diz (uma data, "hoje", "ontem", "no sábado" contam a partir da data
da notícia); se não disser, "". Nunca uses a data da notícia só por ser a da notícia.`;

const PAGE_PROMPT = `Recebes o texto de uma página do site oficial de um partido português. Diz quem a página
indica como titular do cargo máximo nacional do partido (presidente, secretário-geral, porta-voz ou
porta-vozes, coordenador). Copia os nomes como aparecem. Se a página não indicar claramente quem é
(página errada, texto incompleto, só menciona a pessoa noutro contexto), "found": false e lista vazia.
Não uses o que sabes: só o que a página diz.`;

const MAX_TEXT = 12_000;

const ask = async (client: Anthropic, model: string, system: string, content: string, schema: Record<string, unknown>) => {
  const response = await client.messages.create({
    model,
    max_tokens: 1_000,
    thinking: { type: "disabled" },
    output_config: { effort: "low", format: { type: "json_schema", schema } },
    system,
    messages: [{ role: "user", content }],
  });
  if (response.stop_reason !== "end_turn") return null;
  const text = response.content.find((block) => block.type === "text");
  if (!text || text.type !== "text") return null;
  try {
    return JSON.parse(text.text) as unknown;
  } catch {
    return null;
  }
};

const isDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
const text = (value: unknown, max = 120) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Only what can be trusted from an answer: known parties and statuses, tidy strings. */
export const cleanClaims = (raw: unknown, slugs: ReadonlySet<string>): Claim[] | null => {
  const list = (raw as { claims?: unknown } | null)?.claims;
  if (!Array.isArray(list)) return null;
  return list.flatMap((c: Record<string, unknown>) => {
    const status = c?.status as ClaimStatus;
    const party = text(c?.party);
    if (!slugs.has(party) || !CLAIM_STATUSES.includes(status)) return [];
    const person = text(c.person);
    // Everyone but a congress or an annulment has a person.
    if (!person && status !== "congress" && status !== "annulled") return [];
    return [{ party, status, person, title: text(c.title), date: isDate(c.date) ? c.date : "" }];
  });
};

export const cleanPage = (raw: unknown): PageLeaders | null => {
  const r = raw as { found?: unknown; leaders?: unknown } | null;
  if (typeof r?.found !== "boolean" || !Array.isArray(r.leaders)) return null;
  const leaders = r.leaders.flatMap((l: Record<string, unknown>) => (text(l?.name) ? [{ name: text(l.name), title: text(l.title) }] : []));
  return { found: r.found && leaders.length > 0, leaders };
};

export const claudeLeadershipReader = (apiKey: string, model = "claude-haiku-5-5"): LeadershipReader => {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 60_000 });
  return {
    claims: async (article, parties) => {
      const raw = await ask(
        client,
        model,
        NEWS_PROMPT,
        [
          "PARTIDOS:",
          ...parties.map((p) => `- ${p.slug}: ${p.acronym} (${p.name}). A nossa lista: ${p.current}`),
          "",
          `NOTÍCIA (${article.source}, ${article.publishedAt.toISOString().slice(0, 10)}): ${article.title}`,
          article.text.slice(0, MAX_TEXT),
        ].join("\n"),
        {
          type: "object",
          properties: {
            claims: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  party: { type: "string", enum: parties.map((p) => p.slug) },
                  status: { type: "string", enum: [...CLAIM_STATUSES] },
                  person: { type: "string" },
                  title: { type: "string" },
                  date: { type: "string" },
                },
                required: ["party", "status", "person", "title", "date"],
                additionalProperties: false,
              },
            },
          },
          required: ["claims"],
          additionalProperties: false,
        },
      );
      return cleanClaims(raw, new Set(parties.map((p) => p.slug)));
    },
    page: async (party, url, pageText) => {
      const raw = await ask(client, model, PAGE_PROMPT, [`PARTIDO: ${party.acronym} (${party.name})`, `PÁGINA: ${url}`, "", pageText.slice(0, MAX_TEXT)].join("\n"), {
        type: "object",
        properties: {
          found: { type: "boolean" },
          leaders: {
            type: "array",
            items: { type: "object", properties: { name: { type: "string" }, title: { type: "string" } }, required: ["name", "title"], additionalProperties: false },
          },
        },
        required: ["found", "leaders"],
        additionalProperties: false,
      });
      return cleanPage(raw);
    },
  };
};

export const leadershipReaderFromEnv = (env: NodeJS.ProcessEnv = process.env): LeadershipReader | null =>
  env.ANTHROPIC_API_KEY ? claudeLeadershipReader(env.ANTHROPIC_API_KEY) : null;
