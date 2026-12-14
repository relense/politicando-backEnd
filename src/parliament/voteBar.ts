import type { PartyVote, VoteRecord } from "../db/schema.js";
import { groupOn, wasSitting } from "./deputyVotes.js";
import { partySlugForGroup } from "./groups.js";

/*
 * How many deputies each entry of a vote stands for, so a vote can be drawn as one bar sized by
 * deputies. The record gives a number only for part of a group ("3-PS"); a whole group ("PS") is
 * the group's sitting deputies on the day of the vote, less those of its deputies the same vote
 * lists elsewhere. Null when that can't be known.
 */

export interface RosterDeputy {
  sitting: { from: string; to: string | null }[];
  groups: { group: string; from: string; to: string | null }[];
}

export type CountedPartyVote = PartyVote & { deputies: number | null };

const POSITIONS = ["favor", "against", "abstention"] as const;

/** Sitting deputies per group on a date, keyed as votes name groups: our slug, else the parliament's acronym. */
export const seatsOn = (roster: RosterDeputy[], date: string) => {
  const seats = new Map<string, number>();
  for (const deputy of roster) {
    if (!wasSitting(deputy.sitting, date)) continue;
    const group = groupOn(deputy.groups, date);
    if (!group) continue;
    const key = partySlugForGroup(group) ?? group;
    seats.set(key, (seats.get(key) ?? 0) + 1);
  }
  return seats;
};

/** Seats on a date, worked out once per date for a roster. */
export const seatCounter = (roster: RosterDeputy[]) => {
  const byDate = new Map<string, Map<string, number>>();
  return (date: string) => {
    let seats = byDate.get(date);
    if (!seats) {
      seats = seatsOn(roster, date);
      byDate.set(date, seats);
    }
    return seats;
  };
};

type Lists = Pick<VoteRecord, "favor" | "against" | "abstention">;

/** The vote's lists with `deputies` on each entry, in the record's order. */
export const countVote = <T extends Lists>(vote: T, seats: Map<string, number>) => {
  const all = POSITIONS.flatMap((position) => vote[position]);
  const deputiesOf = (entry: PartyVote): number | null => {
    if (entry.count !== null) return entry.count;
    // Two whole-group entries for one party contradict each other: no way to split them.
    if (all.filter((e) => e.party === entry.party && e.count === null).length !== 1) return null;
    const total = seats.get(entry.party);
    if (!total) return null;
    const elsewhere = all.filter((e) => e.party === entry.party && e.count !== null).reduce((sum, e) => sum + (e.count ?? 0), 0);
    const rest = total - elsewhere;
    return rest > 0 ? rest : null;
  };
  const counted = (list: PartyVote[]): CountedPartyVote[] => list.map((e) => ({ party: e.party, count: e.count, deputies: deputiesOf(e) }));
  return { ...vote, favor: counted(vote.favor), against: counted(vote.against), abstention: counted(vote.abstention) };
};

/** Most deputies first; unknown ones last; otherwise the record's order. */
export const byDeputies = (list: CountedPartyVote[]) =>
  list
    .map((entry, i) => ({ entry, i }))
    .sort((a, b) => (b.entry.deputies ?? -1) - (a.entry.deputies ?? -1) || a.i - b.i)
    .map(({ entry }) => entry);
