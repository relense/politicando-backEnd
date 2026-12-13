import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { deputies } from "../db/schema.js";
import { seatingImportance } from "./leadership.js";
import { estimateSeats } from "./seating.js";

/**
 * Estimates the free seats again from what's stored, with party leadership read from the curated
 * list now. Runs on every deploy (src/db/seed.ts), so a new party leader moves to the front when
 * src/parties/leaders.ts changes, not at the next parliament sync. Known seats are left alone.
 */
export const reseatDeputies = async (db: Db) => {
  const active = await db
    .select({ id: deputies.id, group: deputies.parliamentaryGroup, name: deputies.name, importance: deputies.importance, seat: deputies.seat, seatEstimated: deputies.seatEstimated })
    .from(deputies)
    .where(eq(deputies.active, true));
  const taken = new Map(active.flatMap((d) => (d.seat !== null && !d.seatEstimated ? [[d.id, d.seat] as const] : [])));
  const estimated = estimateSeats(
    active.map((d) => ({ id: d.id, group: d.group, name: d.name, importance: seatingImportance(d.id, d.importance) })),
    taken,
  );
  const moved = active.filter((d) => !taken.has(d.id) && (estimated.get(d.id) ?? null) !== d.seat);
  if (moved.length === 0) return { moved: 0 };
  await db.transaction(async (tx) => {
    for (const d of moved) {
      const seat = estimated.get(d.id) ?? null;
      await tx.update(deputies).set({ seat, seatEstimated: seat !== null }).where(eq(deputies.id, d.id));
    }
  });
  return { moved: moved.length };
};
