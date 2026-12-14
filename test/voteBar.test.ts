import { describe, expect, it } from "vitest";
import { byDeputies, countVote, seatsOn } from "../src/parliament/voteBar.js";

const seats = new Map([["ps", 58], ["psd", 89], ["livre", 6]]);
const entry = (party: string, count: number | null = null) => ({ party, count });

describe("countVote", () => {
  it("takes a given count as is, and the rest of the group for its whole entry", () => {
    const counted = countVote({ favor: [entry("ps", 3)], against: [entry("ps")], abstention: [entry("psd")] }, seats);
    expect(counted.favor).toEqual([{ party: "ps", count: 3, deputies: 3 }]);
    expect(counted.against).toEqual([{ party: "ps", count: null, deputies: 55 }]);
    expect(counted.abstention).toEqual([{ party: "psd", count: null, deputies: 89 }]);
  });

  it("gives null when the seats aren't known, the numbers don't add up, or the record contradicts itself", () => {
    const counted = countVote(
      { favor: [entry("pan"), entry("livre", 6)], against: [entry("livre"), entry("psd")], abstention: [entry("psd")] },
      seats,
    );
    expect(counted.favor[0]!.deputies).toBeNull(); // No seats for PAN that day.
    expect(counted.against[0]!.deputies).toBeNull(); // All 6 of Livre are listed elsewhere.
    expect(counted.against[1]!.deputies).toBeNull(); // PSD as a whole both against and abstaining.
    expect(counted.abstention[0]!.deputies).toBeNull();
  });
});

describe("byDeputies", () => {
  it("puts most deputies first and unknown ones last, keeping the record's order on ties", () => {
    const list = [
      { party: "a", count: null, deputies: null },
      { party: "b", count: null, deputies: 3 },
      { party: "c", count: null, deputies: 89 },
      { party: "d", count: null, deputies: 3 },
    ];
    expect(byDeputies(list).map((e) => e.party)).toEqual(["c", "b", "d", "a"]);
  });
});

describe("seatsOn", () => {
  it("counts only deputies sitting that day, in the group they sat for", () => {
    const roster = [
      { sitting: [{ from: "2025-06-03", to: null }], groups: [{ group: "CH", from: "2025-06-03", to: "2026-11-30" }, { group: "Ninsc", from: "2026-12-01", to: null }] },
      { sitting: [{ from: "2025-06-03", to: "2026-01-10" }], groups: [{ group: "PS", from: "2025-06-03", to: null }] },
      { sitting: [{ from: "2025-06-03", to: null }], groups: [{ group: "PS", from: "2025-06-03", to: null }] },
    ];
    expect(Object.fromEntries(seatsOn(roster, "2025-12-01"))).toEqual({ chega: 1, ps: 2 });
    expect(Object.fromEntries(seatsOn(roster, "2026-12-05"))).toEqual({ Ninsc: 1, ps: 1 });
  });
});
