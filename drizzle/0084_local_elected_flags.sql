ALTER TABLE "local_elected" ADD COLUMN "shown" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "local_elected" ADD COLUMN "presides" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Backfill, as refreshLocalElectedFlags (src/places/localElected.ts) works it out on import.
WITH counts AS (
  SELECT election_id, place_key, organ, list, count(*)::int AS n FROM local_elected GROUP BY election_id, place_key, organ, list
),
top AS (
  SELECT DISTINCT ON (election_id, place_key, organ) election_id, place_key, organ, list
  FROM election_results WHERE coalesce(mandates, 0) > 0
  ORDER BY election_id, place_key, organ, votes DESC, mandates DESC
),
flags AS (
  SELECT e.election_id, e.place_key, e.organ, e.list, e.position,
    coalesce(coalesce(r.mandates, 0) > 0 AND r.mandates = c.n, false) AS shown,
    coalesce(e.organ <> 'AM' AND e.position = 1 AND t.list = e.list, false) AS presides
  FROM local_elected e
  JOIN counts c USING (election_id, place_key, organ, list)
  LEFT JOIN election_results r USING (election_id, place_key, organ, list)
  LEFT JOIN top t USING (election_id, place_key, organ)
)
UPDATE local_elected x SET shown = f.shown, presides = f.presides
FROM flags f
WHERE (x.election_id, x.place_key, x.organ, x.list, x.position) = (f.election_id, f.place_key, f.organ, f.list, f.position);
