import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../../db/client.js";
import {
  articles,
  deputies,
  governmentMembers,
  governmentMinistryTexts,
  governmentPositions,
  governmentPostRoles,
  governmentPracticeItems,
  governmentPracticeMembers,
  governments,
  parties,
} from "../../db/schema.js";
import { notFound } from "../../errors.js";
import { mergeLinks } from "../../people/wikidata.js";
import { articleColumns, articleSchema, visibleArticle } from "../articles/routes.js";
import { errorSchema } from "../shared.js";
import { memberParty } from "../../government/parties.js";
import { cdnImages } from "../../storage/mirrorImages.js";

const kindSchema = z.enum(["prime_minister", "minister", "secretary_of_state"]);

const memberSummarySchema = z.object({
  id: z.string().describe("The portal's ID for the person"),
  name: z.string(),
  title: z.string().describe('e.g. "Secretária de Estado dos Assuntos Fiscais"'),
  kind: kindSchema,
  gender: z.enum(["M", "F"]).nullable(),
  photoUrl: z.string().nullable().describe("Portrait: our CDN copy (cdn.politicando.pt), else portugal.gov.pt's"),
  startDate: z.string().nullable(),
  endDate: z.string().nullable().describe("Null while in office"),
  deputyId: z.number().nullable().describe("Their deputy record, when they were elected to this legislature"),
  party: z.string().nullable().describe("Party slug: from their deputy record, or our curated list; null when unknown"),
  partySource: z.enum(["deputy", "curated"]).nullable().describe("deputy: parliament's record; curated: kept by hand from public record"),
  independent: z.boolean().describe("True when public record says they belong to no party. party null and independent false: we don't know"),
  summary: z.string().nullable().describe("«O que faz»: one plain line on what the post does (written by AI from the organic decree-law); null when not written yet"),
});
const sourceSchema = z.object({ label: z.string(), url: z.string() });

const ministrySchema = z.object({
  area: z.string().describe('Portal slug, e.g. "financas"; "primeiro-ministro" for the PM\'s office'),
  name: z.string(),
  summary: z.string().nullable().describe("What the ministry deals with, in one plain sentence; null when not written yet"),
  source: sourceSchema.nullable().describe("Where the summary comes from: the article of the Government's organic decree-law"),
  aiGenerated: z.boolean().describe("summary (and the members' summary) were written by an AI model from the source: label it"),
  minister: memberSummarySchema.nullable().describe("The Prime Minister for the PM's office"),
  secretaries: z.array(memberSummarySchema),
});

const memberColumns = {
  id: governmentMembers.id,
  name: governmentMembers.name,
  title: governmentPositions.title,
  kind: governmentPositions.kind,
  gender: governmentMembers.gender,
  photoUrl: governmentMembers.photoUrl,
  startDate: governmentPositions.startDate,
  endDate: governmentPositions.endDate,
  deputyId: governmentMembers.deputyId,
  party: parties.slug,
  area: governmentPositions.area,
  areaName: governmentPositions.areaName,
  postUrl: governmentPositions.url,
};

type Photos = Awaited<ReturnType<typeof cdnImages>>;
type Row = { [K in keyof typeof memberColumns]: unknown } & { area: string; areaName: string; postUrl: string };
type Roles = Map<string, string>;
const summary = ({ area: _area, areaName: _areaName, postUrl, ...member }: Row, photos: Photos, roles: Roles) =>
  ({
    ...member,
    photoUrl: photos(member.photoUrl as string | null),
    ...memberParty(member.name as string, member.party as string | null),
    summary: roles.get(postUrl) ?? null,
  }) as z.infer<typeof memberSummarySchema>;

export const governmentRoutes =
  (db: Db): FastifyPluginAsyncZod =>
  async (app) => {
    const positionsOf = (code: string, current: boolean) =>
      db
        .select(memberColumns)
        .from(governmentPositions)
        .innerJoin(governmentMembers, eq(governmentMembers.id, governmentPositions.memberId))
        .leftJoin(deputies, eq(deputies.id, governmentMembers.deputyId))
        .leftJoin(parties, eq(parties.id, deputies.partyId))
        .where(
          and(
            eq(governmentPositions.government, code),
            current ? isNull(governmentPositions.endDate) : isNotNull(governmentPositions.endDate),
          ),
        )
        .orderBy(
          ...(current
            ? [asc(governmentPositions.areaRank), asc(governmentPositions.rank)]
            : [desc(governmentPositions.endDate)]),
          asc(governmentMembers.name),
        );

    app.get(
      "/government",
      {
        schema: {
          tags: ["government"],
          summary: "The Government in office, by ministry in protocol order",
          response: {
            200: z.object({
              government: z.object({
                code: z.string(),
                name: z.string(),
                startDate: z.string().nullable(),
                updatedAt: z.string().describe("Last sync with portugal.gov.pt"),
              }),
              primeMinister: memberSummarySchema.nullable(),
              ministries: z.array(ministrySchema),
              former: z.array(memberSummarySchema.extend({ areaName: z.string() })).describe(
                "People who left this government, with their last post, latest first",
              ),
            }),
            404: errorSchema,
          },
        },
      },
      async () => {
        const [government] = await db.select().from(governments).orderBy(sql`${governments.startDate} desc nulls last`, desc(governments.updatedAt)).limit(1);
        if (!government) throw notFound("Government");
        const current = (await positionsOf(government.code, true)) as Row[];
        const [photos, roleRows, texts] = await Promise.all([
          cdnImages(db),
          db.select({ postUrl: governmentPostRoles.postUrl, summary: governmentPostRoles.summary }).from(governmentPostRoles).where(eq(governmentPostRoles.government, government.code)),
          db.select().from(governmentMinistryTexts).where(eq(governmentMinistryTexts.government, government.code)),
        ]);
        const roles: Roles = new Map(roleRows.map((r) => [r.postUrl, r.summary]));
        const ministryTexts = new Map(texts.map((t) => [t.area, t]));
        const ministries = new Map<string, z.infer<typeof ministrySchema>>();
        for (const row of current) {
          let ministry = ministries.get(row.area);
          if (!ministry) {
            const text = ministryTexts.get(row.area);
            ministry = {
              area: row.area,
              name: row.areaName,
              summary: text?.summary ?? null,
              source: text ? { label: text.sourceLabel, url: text.sourceUrl } : null,
              aiGenerated: Boolean(text),
              minister: null,
              secretaries: [],
            };
            ministries.set(row.area, ministry);
          }
          if (row.kind === "secretary_of_state") ministry.secretaries.push(summary(row, photos, roles));
          else ministry.minister = summary(row, photos, roles);
        }
        // People who left the Government: their latest post, once each. Someone who moved
        // between posts and is still in office isn't former.
        const inOffice = new Set(current.map((row) => row.id));
        const former = new Map<unknown, z.infer<typeof memberSummarySchema> & { areaName: string }>();
        for (const row of (await positionsOf(government.code, false)) as Row[]) {
          if (!inOffice.has(row.id) && !former.has(row.id)) former.set(row.id, { ...summary(row, photos, roles), areaName: row.areaName });
        }
        return {
          government: {
            code: government.code,
            name: government.name,
            startDate: government.startDate,
            updatedAt: government.updatedAt.toISOString(),
          },
          primeMinister: ministries.get("primeiro-ministro")?.minister ?? null,
          ministries: [...ministries.values()],
          former: [...former.values()],
        };
      },
    );

    app.get(
      "/government/members/:id",
      {
        schema: {
          tags: ["government"],
          params: z.object({ id: z.string().regex(/^[0-9a-f]{32}$/) }),
          response: {
            200: z.object({
              id: z.string(),
              name: z.string(),
              gender: z.enum(["M", "F"]).nullable(),
              photoUrl: z.string().nullable(),
              bio: z.array(z.string()).describe("Official biography, as plain-text paragraphs"),
              links: z
                .array(z.object({ network: z.string(), url: z.string() }))
                .describe('The portal\'s own links, then Wikipedia, official site, social accounts and Wikidata from Wikidata. For schema.org sameAs'),
              party: z.string().nullable().describe("Party slug: from their deputy record, or our curated list; null when unknown"),
              partySource: z.enum(["deputy", "curated"]).nullable(),
              independent: z.boolean(),
              inOffice: z.boolean(),
              deputy: z
                .object({ id: z.number(), name: z.string(), party: z.string().nullable() })
                .nullable()
                .describe("Their deputy record; see GET /deputies/:id"),
              positions: z.array(
                z.object({
                  title: z.string(),
                  kind: kindSchema,
                  area: z.string(),
                  areaName: z.string(),
                  government: z.string(),
                  startDate: z.string().nullable(),
                  endDate: z.string().nullable(),
                  url: z.string().describe("Their page on portugal.gov.pt"),
                }),
              ).describe("Latest first"),
              articles: z.array(articleSchema).describe("Latest news naming them"),
              role: z
                .object({
                  title: z.string().describe("The post it describes"),
                  oneLiner: z.string().describe("«Numa frase»"),
                  duties: z.array(z.object({ title: z.string(), text: z.string() })).describe("«O que faz este cargo»: 2–4 cards"),
                  titleNote: z.string().nullable().describe('«Porquê "Adjunto"?»: what a word in the title means; null when nothing to explain'),
                  source: sourceSchema,
                  aiGenerated: z.boolean().describe("Written by an AI model from the source: label it"),
                })
                .nullable()
                .describe("What their post (the current one, else the last) does; null when not written yet (secretaries of state, for now)"),
              inPractice: z
                .array(
                  z.object({
                    date: z.string().describe("YYYY-MM-DD"),
                    text: z.string().describe("One neutral sentence on what was done"),
                    url: z.string().describe("The Government's own news or communiqué"),
                    sourceLabel: z.string(),
                    aiGenerated: z.boolean().describe("text written by an AI model from the source (else the source's headline)"),
                  }),
                )
                .describe("«Na prática»: what they did, from portugal.gov.pt, latest first (up to 10)"),
            }),
            400: errorSchema,
            404: errorSchema,
          },
        },
      },
      async (request) => {
        const { id } = request.params;
        const [member] = await db
          .select({
            id: governmentMembers.id,
            name: governmentMembers.name,
            gender: governmentMembers.gender,
            photoUrl: governmentMembers.photoUrl,
            bio: governmentMembers.bio,
            links: governmentMembers.links,
            wikidataLinks: governmentMembers.wikidataLinks,
            deputyId: deputies.id,
            deputyName: deputies.name,
            party: parties.slug,
          })
          .from(governmentMembers)
          .leftJoin(deputies, eq(deputies.id, governmentMembers.deputyId))
          .leftJoin(parties, eq(parties.id, deputies.partyId))
          .where(eq(governmentMembers.id, id));
        if (!member) throw notFound("Government member");
        const positions = await db
          .select({
            title: governmentPositions.title,
            kind: governmentPositions.kind,
            area: governmentPositions.area,
            areaName: governmentPositions.areaName,
            government: governmentPositions.government,
            startDate: governmentPositions.startDate,
            endDate: governmentPositions.endDate,
            url: governmentPositions.url,
          })
          .from(governmentPositions)
          .where(eq(governmentPositions.memberId, id))
          .orderBy(sql`${governmentPositions.endDate} desc nulls first`, desc(governmentPositions.startDate));
        const news = await db
          .select(articleColumns)
          .from(articles)
          .where(
            and(
              visibleArticle,
              inArray(articles.id, sql`(select agm.article_id from article_government_members agm where agm.member_id = ${id})`),
            ),
          )
          .orderBy(desc(articles.publishedAt), desc(articles.id))
          .limit(10);
        const post = positions[0];
        const [[role], practice] = await Promise.all([
          post ? db.select().from(governmentPostRoles).where(eq(governmentPostRoles.postUrl, post.url)) : Promise.resolve([]),
          db
            .select({ publishedAt: governmentPracticeItems.publishedAt, text: governmentPracticeItems.text, url: governmentPracticeItems.url, automatic: governmentPracticeItems.automatic })
            .from(governmentPracticeMembers)
            .innerJoin(governmentPracticeItems, eq(governmentPracticeItems.guid, governmentPracticeMembers.guid))
            .where(eq(governmentPracticeMembers.memberId, id))
            .orderBy(desc(governmentPracticeItems.publishedAt))
            .limit(10),
        ]);
        const lisbonDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" });
        const { deputyId, deputyName, party, wikidataLinks, ...profile } = member;
        return {
          ...profile,
          photoUrl: (await cdnImages(db))(profile.photoUrl),
          links: mergeLinks(profile.links, wikidataLinks),
          ...memberParty(member.name, party),
          inOffice: positions.some((p) => p.endDate === null),
          deputy: deputyId !== null && deputyName !== null ? { id: deputyId, name: deputyName, party } : null,
          positions,
          articles: news.map((a) => ({ ...a, publishedAt: a.publishedAt.toISOString() })),
          role: role
            ? { title: role.title, oneLiner: role.oneLiner, duties: role.duties, titleNote: role.titleNote, source: { label: role.sourceLabel, url: role.sourceUrl }, aiGenerated: true }
            : null,
          inPractice: practice.map((p) => ({ date: lisbonDay.format(p.publishedAt), text: p.text, url: p.url, sourceLabel: "portugal.gov.pt", aiGenerated: p.automatic })),
        };
      },
    );
  };
