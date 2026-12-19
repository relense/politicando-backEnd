import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../../db/client.js";
import { governmentMembers, initiatives, parties, partyLeadershipChecks } from "../../db/schema.js";
import { notFound } from "../../errors.js";
import { curatedParty } from "../../government/parties.js";
import { ASOF_DESCRIPTION, parliamentAsOf } from "../../parliament/asOf.js";
import { DECIDING_VOTES } from "../../parliament/parse.js";
import { partyVote } from "../../parliament/partyVotes.js";
import { LEADERS_AS_OF, PARTY_LEADERS_LIST } from "../../parties/leaders.js";
import { initiativeColumns, initiativeSummarySchema, summarizeInitiatives } from "../parliament/routes.js";
import { fromVotes, votedInitiatives } from "../parliament/votesCache.js";
import { errorSchema } from "../shared.js";
import { cdnImages, deputyPhoto } from "../../storage/mirrorImages.js";
import { compareNumeric } from "../collators.js";

const lastElectionSchema = z
  .object({
    id: z.string().describe('e.g. "legislativas-2025"; see GET /elections/:id'),
    date: z.string(),
    votes: z.number().describe("Votes of every list the party ran in, whole country"),
    validPct: z.number().nullable().describe("Share of valid votes, summed the same way"),
    mandates: z.number().describe("Seats those lists won, shared with coalition partners"),
    lists: z.array(z.string()).describe('Ballot lists it ran in, e.g. ["PPD/PSD.CDS-PP"]'),
    coalition: z.boolean().describe("True if any of those lists was a coalition: the votes are shared with partners"),
    byList: z
      .array(
        z.object({
          list: z.string().describe('As on the ballot, e.g. "PPD/PSD.CDS-PP"'),
          votes: z.number(),
          validPct: z.number().nullable(),
          mandates: z.number(),
          parties: z.array(z.string()).describe("Party slugs that ran in that list"),
        }),
      )
      .describe("Each list behind votes, validPct and mandates, most votes first"),
    partners: z.array(z.string()).describe("Other parties it ran with in those lists (slugs); empty when it ran alone"),
  })
  .nullable()
  .describe("Latest legislative election with results imported; null if the party didn't run");

const partySchema = z.object({
  slug: z.string(),
  acronym: z.string(),
  name: z.string(),
  website: z.string().nullable(),
  assemblySeats: z.number(),
  seatsAsOf: z.string().nullable(),
  governmentMembers: z.number().describe("Members of the Government in office from this party (deputy records, plus our curated list)"),
  lastElection: lastElectionSchema,
  leader: z
    .object({
      name: z.string(),
      title: z.string().describe('e.g. "Secretário-Geral do Partido Socialista"'),
      deputyId: z.number().nullable().describe("Link to /deputados/:id when set"),
      governmentMemberId: z.string().nullable().describe("Link to the Government member page when set"),
      photoUrl: z.string().nullable(),
      since: z.string().nullable().describe('When they were elected to the post (YYYY-MM-DD), from sinceSource; null when no source says (never guessed). "Desde 2022"'),
      sinceSource: z.string().nullable().describe("The news report that gives `since`: link it"),
      coLeaders: z
        .array(
          z.object({
            name: z.string(),
            title: z.string().describe('The same post as the leader\'s: "Porta-voz do LIVRE"'),
            deputyId: z.number().nullable(),
            governmentMemberId: z.string().nullable(),
            photoUrl: z.string().nullable(),
            since: z.string().nullable(),
            sinceSource: z.string().nullable(),
          }),
        )
        .describe("Who shares the post (Livre has two spokespeople, same title); [] for one leader"),
      asOf: z.string().describe("When our curated list was last checked"),
      verifiedAt: z
        .string()
        .describe(
          'When the leadership was last confirmed (YYYY-MM-DD): by us, by the party\'s own site (monthly) or by news of a re-election, whichever is latest. "Verificado a 1 de dezembro"',
        ),
      verifiedHow: z.enum(["list", "site", "news"]).describe("What confirmed it: our own check (list), the party's site, or a news report"),
      verifiedSource: z.string().nullable().describe("The party's page or the news report that confirmed it; null for our own check"),
      disputed: z
        .object({ note: z.string().describe("One sentence for readers, in Portuguese"), source: z.string().describe("The report that says so: link it") })
        .nullable()
        .describe("Set when who leads the party is in question (an annulled leadership election, as with the PAN in 2026); show it next to the leader"),
    })
    .nullable()
    .describe("Who leads the party. Curated by hand for parties with seats; null for the rest"),
  asOf: z.string().nullable().describe("When the parliament's data was last imported (seats come from it)"),
});

type Party = z.infer<typeof partySchema>;

const SORTS: Record<string, (a: Party, b: Party) => number> = {
  name: () => 0, // Already by name.
  seats: (a, b) => b.assemblySeats - a.assemblySeats,
  votes: (a, b) => (b.lastElection?.votes ?? -1) - (a.lastElection?.votes ?? -1),
};

const AGREEMENT_DEFINITION =
  "Percentagem das votações em que os dois partidos tomaram a mesma posição: ambos a favor, ambos contra ou ambos " +
  "abstenção (as abstenções conjuntas contam como acordo). Contam só as votações em que os dois votaram como grupo, " +
  "no período indicado; ficam de fora as votações unânimes e aquelas em que um deles faltou.";

export const partyRoutes =
  (db: Db): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      "/parties",
      {
        schema: {
          tags: ["parties"],
          summary: "All parties, with seats, votes in the latest legislativas and Government members",
          querystring: z.object({
            sort: z.enum(["name", "seats", "votes"]).default("name").describe("seats and votes: most first, then by name"),
          }),
          response: { 200: z.array(partySchema) },
        },
      },
      async (request) => {
        const rows = await db
          .select({
            id: parties.id,
            slug: parties.slug,
            acronym: parties.acronym,
            name: parties.name,
            website: parties.website,
            assemblySeats: parties.assemblySeats,
            seatsAsOf: parties.seatsAsOf,
          })
          .from(parties)
          .orderBy(asc(parties.name));

        // Deputies' parties first, then the curated list for members who aren't deputies.
        // Deputies' parties first, then the curated list (matched by name key, as /government
        // and /people do) for members who aren't deputies.
        const government = await db.execute<{ id: string; name: string; party_id: number | null }>(sql`
          select distinct m.id, m.name, d.party_id
          from government_members m
          join government_positions p on p.member_id = m.id and p.end_date is null
          left join deputies d on d.id = m.deputy_id`);
        const idBySlug = new Map(rows.map((r) => [r.slug, r.id]));
        const members = new Map<number, number>();
        for (const m of government.rows) {
          const curated = m.party_id === null ? curatedParty(m.name) : null;
          const partyId = m.party_id ?? (curated ? idBySlug.get(curated) : undefined);
          if (partyId !== undefined) members.set(partyId, (members.get(partyId) ?? 0) + 1);
        }

        // The whole-country total: with votes abroad if the site has it.
        const votes = await db.execute<{
          election_id: string;
          date: string;
          slug: string;
          votes: number;
          valid_pct: number | null;
          mandates: number;
          lists: string[];
          coalition: boolean;
          by_list: { list: string; votes: number; validPct: number | null; mandates: number; parties: string[] }[];
        }>(sql`
          with latest as (
            select id, date from elections
            where type = 'legislativas' and imported_at is not null
            order by date desc limit 1
          ), top as (
            select t.place_key from election_turnout t, latest
            where t.election_id = latest.id and t.organ = 'AR' and t.place_key in ('GLOBAL-990000', 'LOCAL-500000')
            order by t.place_key limit 1
          )
          select latest.id as election_id, latest.date::text as date, slug,
                 sum(r.votes)::int as votes, round(sum(r.valid_pct)::numeric, 2)::float as valid_pct,
                 coalesce(sum(r.mandates), 0)::int as mandates,
                 array_agg(r.list order by r.votes desc) as lists,
                 bool_or(l.coalition or cardinality(l.party_slugs) > 1) as coalition,
                 json_agg(json_build_object('list', r.list, 'votes', r.votes, 'validPct', round(r.valid_pct::numeric, 2)::float,
                   'mandates', coalesce(r.mandates, 0), 'parties', l.party_slugs) order by r.votes desc) as by_list
          from latest
          join election_results r on r.election_id = latest.id and r.organ = 'AR' and r.place_key = (select place_key from top)
          join election_lists l on l.election_id = r.election_id and l.list = r.list
          cross join lateral unnest(l.party_slugs) as slug
          group by latest.id, latest.date, slug`);
        const bySlug = new Map(votes.rows.map((r) => [r.slug, r]));

        const photos = await cdnImages(db);
        const memberIds = PARTY_LEADERS_LIST.flatMap((l) => l.governmentMemberId ?? []);
        const memberPhotos = new Map(
          (memberIds.length
            ? await db.select({ id: governmentMembers.id, photoUrl: governmentMembers.photoUrl }).from(governmentMembers).where(inArray(governmentMembers.id, memberIds))
            : []
          ).map((m) => [m.id, m.photoUrl]),
        );
        const photoOf = (l: { deputyId: number | null; governmentMemberId: string | null }) =>
          l.deputyId !== null ? deputyPhoto(photos, l.deputyId) : l.governmentMemberId ? photos(memberPhotos.get(l.governmentMemberId)) : null;
        const checks = new Map((await db.select().from(partyLeadershipChecks)).map((c) => [c.party, c]));
        const verified = (party: string) => {
          const check = checks.get(party);
          const at = check?.verifiedAt?.toISOString().slice(0, 10);
          return at && at > LEADERS_AS_OF
            ? { verifiedAt: at, verifiedHow: check!.verifiedHow ?? ("site" as const), verifiedSource: check!.verifiedSource }
            : { verifiedAt: LEADERS_AS_OF, verifiedHow: "list" as const, verifiedSource: null };
        };
        const leaders = new Map(
          PARTY_LEADERS_LIST.map(({ party, coLeaders = [], checkUrl: _checkUrl, disputed = null, ...l }) => [
            party,
            {
              ...l,
              photoUrl: photoOf(l),
              coLeaders: coLeaders.map((c) => ({ ...c, title: l.title, photoUrl: photoOf(c) })),
              asOf: LEADERS_AS_OF,
              ...verified(party),
              disputed,
            },
          ]),
        );

        const asOf = await parliamentAsOf(db);
        const items: Party[] = rows.map(({ id, ...party }) => {
          const result = bySlug.get(party.slug);
          return {
            ...party,
            governmentMembers: members.get(id) ?? 0,
            lastElection: result
              ? {
                  id: result.election_id,
                  date: result.date,
                  votes: result.votes,
                  validPct: result.valid_pct,
                  mandates: result.mandates,
                  lists: result.lists,
                  coalition: result.coalition,
                  byList: result.by_list,
                  partners: [...new Set(result.by_list.flatMap((l) => l.parties))].filter((s) => s !== party.slug).sort(),
                }
              : null,
            leader: leaders.get(party.slug) ?? null,
            asOf,
          };
        });
        // Array.sort is stable, so ties stay in name order.
        return items.sort(SORTS[request.query.sort]);
      },
    );

    const positionSchema = z.enum(["favor", "against", "abstention"]);
    const countsSchema = z.object({
      total: z.number(),
      favor: z.number(),
      against: z.number(),
      abstention: z.number(),
      absent: z.number(),
      unknown: z.number(),
      split: z.number().describe("Votes where part of the group voted differently"),
    });

    app.get(
      "/parties/:slug/votes",
      {
        schema: {
          tags: ["parties"],
          summary: "How a party voted in parliament, newest first, with totals and how often it voted with each other party",
          description:
            "The parliament records votes by parliamentary group, so this is the group's position. When a group split, " +
            "`position` is the one the group as a whole took and `split` is true.",
          params: z.object({ slug: z.string().max(50) }),
          querystring: z.object({
            phase: z
              .enum(["deciding", "all"])
              .default("deciding")
              .describe("deciding: votes that decide an initiative (generalidade, final global...); all: every vote"),
            position: z.enum(["favor", "against", "abstention", "absent", "split"]).optional().describe("Only votes where the party did this"),
            page: z.coerce.number().int().min(1).max(1000).default(1),
            limit: z.coerce.number().int().min(1).max(100).default(20),
          }),
          response: {
            200: z.object({
              party: z.object({ slug: z.string(), acronym: z.string(), name: z.string() }),
              asOf: z.string().nullable().describe(ASOF_DESCRIPTION),
              legislature: z.string().nullable().describe("Votes are from this legislature (the one we hold)"),
              summary: countsSchema.describe("Over every vote of the chosen phase, before the position filter"),
              agreement: z
                .array(
                  z.object({
                    party: z.object({ slug: z.string(), acronym: z.string() }),
                    compared: z.number().describe("Votes where both took a position as a group; unanimous votes and absences left out"),
                    same: z.number().describe("Of those, votes where both took the same position: bothFavor + bothAgainst + bothAbstained"),
                    bothFavor: z.number(),
                    bothAgainst: z.number(),
                    bothAbstained: z.number().describe("Both abstained: counted as agreement"),
                    from: z.string().nullable().describe("Date of the oldest vote compared"),
                    to: z.string().nullable().describe("Date of the newest vote compared"),
                    pct: z.number().nullable().describe("same / compared, as a percentage"),
                  }),
                )
                .describe("Other parties, most aligned first. Unanimous votes are left out, or everyone would look aligned"),
              agreementDefinition: z.string().describe("How the agreement is worked out, in Portuguese, to show next to it"),
              items: z.array(
                z.object({
                  initiative: initiativeSummarySchema,
                  vote: z.object({ id: z.string(), date: z.string(), phase: z.string(), result: z.string(), unanimous: z.boolean() }),
                  position: positionSchema.nullable(),
                  split: z.boolean(),
                  basis: z.enum(["group", "unanimous", "absent", "unknown"]),
                }),
              ),
              total: z.number().describe("Items matching the filters"),
            }),
            400: errorSchema,
            404: errorSchema,
          },
        },
      },
      async (request) => {
        const { slug } = request.params;
        const { phase, position, page, limit } = request.query;
        const [party] = await db.select({ slug: parties.slug, acronym: parties.acronym, name: parties.name }).from(parties).where(eq(parties.slug, slug));
        if (!party) throw notFound("Party");

        const others = (await db.select({ slug: parties.slug, acronym: parties.acronym }).from(parties).where(gt(parties.assemblySeats, 0)).orderBy(desc(parties.assemblySeats)))
          .filter((p) => p.slug !== slug);
        // Worked out once per party, phase and set of other parties, until the votes change.
        const { votes, summary, agreement, mine } = await fromVotes(db, `party:${slug}:${phase}:${others.map((p) => `${p.slug}=${p.acronym}`).join(",")}`, async () => {
          const rows = await votedInitiatives(db);
          const votes = rows
            .flatMap((r) => r.votes.filter((v) => phase === "all" || DECIDING_VOTES.has(v.phase)).map((v) => ({ initiative: r.id, legislature: r.legislature, v })))
            // A total order, so page N is the same page on every request.
            .sort((a, b) => b.v.date.localeCompare(a.v.date) || compareNumeric(String(b.v.id), String(a.v.id)) || b.initiative - a.initiative);

          const summary = { total: votes.length, favor: 0, against: 0, abstention: 0, absent: 0, unknown: 0, split: 0 };
          const agreement = new Map(
            others.map((p) => [
              p.slug,
              { party: p, compared: 0, same: 0, bothFavor: 0, bothAgainst: 0, bothAbstained: 0, from: null as string | null, to: null as string | null },
            ]),
          );

          const mine = votes.map((item) => {
            const result = partyVote(item.v, slug);
            if (result.position) summary[result.position]++;
            else summary[result.basis === "absent" ? "absent" : "unknown"]++;
            if (result.split) summary.split++;
            // Unanimous votes are left out even when recorded party by party: everyone agrees on them.
            if (result.position && result.basis === "group" && !item.v.unanimous) {
              for (const other of agreement.values()) {
                const theirs = partyVote(item.v, other.party.slug);
                if (theirs.position && theirs.basis === "group") {
                  other.compared++;
                  // Votes come newest first.
                  other.to ??= item.v.date;
                  other.from = item.v.date;
                  if (theirs.position === result.position) {
                    other.same++;
                    if (result.position === "favor") other.bothFavor++;
                    else if (result.position === "against") other.bothAgainst++;
                    else other.bothAbstained++;
                  }
                }
              }
            }
            return { ...item, result };
          });
          return { votes, summary, agreement, mine };
        });

        const matching = mine.filter(({ result }) =>
          !position ? true : position === "split" ? result.split : position === "absent" ? result.basis === "absent" : result.position === position,
        );
        const pageItems = matching.slice((page - 1) * limit, page * limit);
        const ids = [...new Set(pageItems.map((i) => i.initiative))];
        const summaries = new Map(
          (await summarizeInitiatives(db)(ids.length ? await db.select(initiativeColumns).from(initiatives).where(and(inArray(initiatives.id, ids))) : [])).map((r) => [r.id, r]),
        );

        return {
          party,
          asOf: await parliamentAsOf(db),
          agreementDefinition: AGREEMENT_DEFINITION,
          legislature: votes[0]?.legislature ?? null,
          summary,
          agreement: [...agreement.values()]
            .map((a) => ({ ...a, pct: a.compared ? Math.round((a.same / a.compared) * 1000) / 10 : null }))
            .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1)),
          items: pageItems.map(({ initiative, v, result }) => ({
            initiative: summaries.get(initiative)!,
            vote: { id: v.id, date: v.date, phase: v.phase, result: v.result, unanimous: v.unanimous },
            position: result.position,
            split: result.split,
            basis: result.basis,
          })),
          total: matching.length,
        };
      },
    );
  };
