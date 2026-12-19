import { sql } from "drizzle-orm";
import { pathToFileURL } from "node:url";
import { loadDatabaseConfig } from "../config.js";
import { syncAfterVoteNotes } from "../budget/afterVote.js";
import { importArchive } from "../elections/archive/index.js";
import { importContentPosts } from "../editorial/markdownFiles.js";
import { PARTY_DEFINITIONS, SEATS_AS_OF } from "../matching/parties.js";
import { importLocalElectedFiles } from "../places/localElected.js";
import { recountPartySeats, reseatDeputies } from "../parliament/reseat.js";
import { syncLocalOfficials } from "../places/localOfficials.js";
import { createDb, type Db } from "./client.js";
import { createRevalidator } from "../revalidate.js";
import { uploadStoredMedia } from "../media/images.js";
import { fillEpisodeSlugs, uploadCover } from "../podcast/feed.js";
import { storeFromEnv } from "../storage/objectStore.js";
import { parties } from "./schema.js";

/** Safe to re-run: updates parties by slug, so existing IDs never change. */
export const seedParties = async (db: Db) => {
  await db
    .insert(parties)
    .values(
      PARTY_DEFINITIONS.map((party) => ({
        slug: party.slug,
        acronym: party.acronym,
        name: party.name,
        website: party.website,
        assemblySeats: party.assemblySeats,
        seatsAsOf: SEATS_AS_OF,
      })),
    )
    .onConflictDoUpdate({
      target: parties.slug,
      set: {
        acronym: sql`excluded.acronym`,
        name: sql`excluded.name`,
        website: sql`excluded.website`,
        // The parliament sync counts seats from the sitting deputies: a newer count than this file's wins.
        assemblySeats: sql`case when ${parties.seatsAsOf} > excluded.seats_as_of then ${parties.assemblySeats} else excluded.assembly_seats end`,
        seatsAsOf: sql`greatest(${parties.seatsAsOf}, excluded.seats_as_of)`,
      },
    });
};

/** Everything the seed sets: safe to run on every deploy (migrate.ts does). */
export const seed = async (db: Db) => {
  await seedParties(db);
  console.log(`Seeded ${PARTY_DEFINITIONS.length} parties`);
  // A party leader changed in src/parties/leaders.ts sits in front from this deploy on (estimated seats only).
  const reseated = await reseatDeputies(db);
  // Party seats from the deputies already stored, in case the parliament sync couldn't run since a change.
  const recounted = await recountPartySeats(db, new Date().toISOString().slice(0, 10));
  console.log(JSON.stringify({ reseated, recounted }));
  if (reseated.moved > 0 || recounted > 0) await createRevalidator()(["parliament"]);
  // Cheap, and keeps local officials in step with the election data after each deploy.
  console.log(JSON.stringify(await syncLocalOfficials(db)));
  // Names of everyone elected locally (data/*-eleitos.json); does nothing unless a file changed.
  const localElected = await importLocalElectedFiles(db);
  console.log(JSON.stringify({ localElected }));
  // Places and local officials are refreshed with the elections.
  if (localElected.some((r) => !("skipped" in r))) await createRevalidator()(["elections"]);
  // Elections from the CNE's maps (src/elections/archive/): only those whose figures changed are rewritten.
  const archive = await importArchive(db);
  console.log(JSON.stringify({ electionArchive: archive.changed.length ? archive.changed : "unchanged" }));
  if (archive.changed.length > 0) await createRevalidator()(["elections"]);
  // Blog posts written in content/editorial; only new or edited ones are touched.
  const posts = await importContentPosts(db);
  console.log(JSON.stringify({ editorial: posts.filter((p) => p.changed).map((p) => p.slug), unchanged: posts.filter((p) => !p.changed).length }));
  if (posts.some((p) => p.changed)) await createRevalidator()(["blog"]);
  // What happened after the Budget votes (src/budget/afterVote.ts): the site refreshes only when they changed.
  const afterVote = await syncAfterVoteNotes(db);
  console.log(JSON.stringify({ budgetAfterVote: afterVote }));
  if (afterVote.changed) await createRevalidator()(["budget"]);
  // Podcast episodes published before they had a page address get one (src/podcast/feed.ts).
  const slugged = await fillEpisodeSlugs(db);
  console.log(JSON.stringify({ podcastEpisodeSlugs: slugged }));
  if (slugged > 0) await createRevalidator()(["podcast"]);
  // Images uploaded before the CDN (or while R2 was down) move to it. Production only: a local
  // database's test images never reach the public bucket. R2 failing never fails a deploy.
  const store = process.env.NODE_ENV === "production" ? storeFromEnv() : null;
  if (store) {
    try {
      console.log(JSON.stringify({ mediaToCdn: await uploadStoredMedia(db, store) }));
      // The podcast feed's cover (src/podcast/feed.ts), uploaded once per version of the file.
      console.log(JSON.stringify({ podcastCover: await uploadCover(store) }));
    } catch (error) {
      console.warn(`Images not copied to the CDN this time: ${String(error)}`);
    }
  }
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { db, pool } = createDb(loadDatabaseConfig().DATABASE_URL);
  try {
    await seed(db);
  } finally {
    await pool.end();
  }
}
