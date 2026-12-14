/*
 * Who holds which position in the Assembleia, from the "Composição dos Órgãos" open data
 * file (OrgaoComposicao<Leg>_json.txt), and a rough importance score built from it. The
 * score only orders deputies within their own party, to estimate who sits in front.
 */

import { PARTY_LEADERS_LIST } from "../parties/leaders.js";

type Json = Record<string, unknown>;

const asArray = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter((item): item is Json => typeof item === "object" && item !== null) : [];
const str = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);
const int = (value: unknown) => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** Party leaders who sit as deputies (from the curated list), with their title. */
export const PARTY_LEADERS: Readonly<Record<number, string>> = Object.fromEntries(
  PARTY_LEADERS_LIST.flatMap((l) => [l, ...(l.coLeaders ?? [])].flatMap((p) => (p.deputyId === null ? [] : [[p.deputyId, l.title]]))),
);
const LEADER_TITLES = new Set(PARTY_LEADERS_LIST.map((l) => l.title));

/**
 * A deputy's positions as the API serves them: the stored ones (from the parliament's data)
 * with the party leadership from the curated list put first, read now rather than stored, so a
 * change to src/parties/leaders.ts shows as soon as it's deployed. A leader title left in stored
 * positions by an older sync is dropped, so someone who no longer leads never shows as leader.
 */
export const currentPositions = (deputyId: number, stored: readonly string[]) => {
  const leader = PARTY_LEADERS[deputyId];
  const rest = stored.filter((title) => !LEADER_TITLES.has(title));
  return leader ? [leader, ...rest] : rest;
};

const WEIGHTS = {
  partyLeader: 110,
  groupLeader: 100,
  assemblyPresident: 95,
  assemblyVicePresident: 70,
  mesaSecretary: 50,
  mesaViceSecretary: 40,
  committeePresident: 45,
  committeeVicePresident: 20,
  committeeCoordinator: 10,
  standingCommittee: 25,
  perPastLegislature: 3,
  maxSeniority: 24,
  temporarySubstitute: -15,
};

const MESA_ROLES: Record<string, { title: string; weight: number }> = {
  Presidente: { title: "Presidente da Assembleia da República", weight: WEIGHTS.assemblyPresident },
  "Vice-Presidente": { title: "Vice-Presidente da Assembleia da República", weight: WEIGHTS.assemblyVicePresident },
  "Secretário": { title: "Secretário da Mesa da Assembleia", weight: WEIGHTS.mesaSecretary },
  "Vice-Secretário": { title: "Vice-Secretário da Mesa da Assembleia", weight: WEIGHTS.mesaViceSecretary },
};

/** Current roles of a member entry: those with no end date. */
const currentRoles = (member: Json) =>
  asArray(member.depCargo)
    .filter((role) => !str(role.carDtFim))
    .map((role) => str(role.carDes))
    .filter((role): role is string => role !== null);

/** "2025-06-03" from the file's dates ("2025-06-03" or "2025-06-03T00:00:00"); null otherwise. */
const day = (value: unknown) => {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(str(value) ?? "");
  return match ? match[1]! : null;
};

/** When a member's open role began (carDtInicio); the latest when it's listed twice. Null without one. */
const roleSince = (member: Json, role?: string) =>
  asArray(member.depCargo)
    .filter((r) => !str(r.carDtFim) && (role === undefined || str(r.carDes) === role))
    .map((r) => day(r.carDtInicio))
    .filter((d): d is string => d !== null)
    .sort()
    .at(-1) ?? null;

/**
 * Still a member: the situation with no end date is an active one. Situations aren't
 * listed in date order, so this looks for the open one rather than the last.
 */
const isCurrentMember = (member: Json) => {
  const situations = asArray(member.depSituacao);
  if (situations.length === 0) return true; // The Mesa lists members without a situation.
  const open = situations.find((situation) => !str(situation.sioDtFim));
  return open !== undefined && !/^(Inativ|Cessou|Substitu)/i.test(str(open.sioDes) ?? "");
};

/** Members of a body. The Mesa keeps them under its own key. */
const membersOf = (organ: unknown) => {
  const node = (organ ?? {}) as Json;
  return asArray(node.HistoricoComposicao ?? node.HistoricoComposicaoMesa);
};

export interface PositionDate {
  title: string;
  /** When the post began, from the file's carDtInicio; null when it gives none. */
  since: string | null;
}

export interface Leadership {
  /** Official positions, most important first, e.g. "Líder do grupo parlamentar". */
  positions: string[];
  /** The same positions with when each began. */
  positionDates: PositionDate[];
  score: number;
}

export const parseLeadership = (data: unknown): Map<number, Leadership> => {
  const root = (data ?? {}) as Json;
  const found = new Map<number, { positions: { title: string; weight: number; since: string | null }[]; extra: number }>();
  const entry = (id: number) => {
    let value = found.get(id);
    if (!value) found.set(id, (value = { positions: [], extra: 0 }));
    return value;
  };
  const add = (member: Json, title: string, weight: number, since: string | null) => {
    const id = int(member.depCadId);
    if (id && !entry(id).positions.some((p) => p.title === title)) entry(id).positions.push({ title, weight, since });
  };

  for (const member of membersOf(root.ConferenciaLideres)) {
    if (isCurrentMember(member) && currentRoles(member).includes("Líder de Grupo Parlamentar")) {
      add(member, "Líder do grupo parlamentar", WEIGHTS.groupLeader, roleSince(member, "Líder de Grupo Parlamentar"));
    }
  }
  for (const member of membersOf(root.MesaAR)) {
    for (const role of currentRoles(member)) {
      const mesa = MESA_ROLES[role];
      if (mesa) add(member, mesa.title, mesa.weight, roleSince(member, role));
    }
  }
  for (const member of membersOf(root.ComissaoPermanente)) {
    if (isCurrentMember(member)) add(member, "Membro da Comissão Permanente", WEIGHTS.standingCommittee, roleSince(member));
  }
  for (const committee of asArray(root.Comissoes)) {
    const name = str((committee.DetalheOrgao as Json | null)?.nomeSigla);
    if (!name) continue;
    for (const member of membersOf(committee)) {
      if (!isCurrentMember(member)) continue;
      const roles = currentRoles(member);
      if (roles.includes("Presidente")) add(member, `Presidente da ${name}`, WEIGHTS.committeePresident, roleSince(member, "Presidente"));
      else if (roles.includes("Vice-Presidente")) add(member, `Vice-Presidente da ${name}`, WEIGHTS.committeeVicePresident, roleSince(member, "Vice-Presidente"));
      if (roles.includes("CGP")) {
        const id = int(member.depCadId);
        // Coordinating counts once, however many committees.
        if (id) entry(id).extra = Math.max(entry(id).extra, WEIGHTS.committeeCoordinator);
      }
    }
  }

  return new Map(
    [...found].map(([id, { positions, extra }]) => {
      const sorted = positions.sort((a, b) => b.weight - a.weight);
      return [
        id,
        {
          positions: sorted.map((p) => p.title),
          positionDates: sorted.map((p) => ({ title: p.title, since: p.since })),
          score: sorted.reduce((sum, p) => sum + p.weight, 0) + extra,
        },
      ];
    }),
  );
};

/**
 * The stored importance plus party leadership, read from the curated list now: who sits in
 * front follows a change to src/parties/leaders.ts on the next deploy (src/parliament/reseat.ts).
 */
export const seatingImportance = (deputyId: number, stored: number) => stored + (PARTY_LEADERS[deputyId] ? WEIGHTS.partyLeader : 0);

/** Importance used to order a party's deputies from the front row back, without party leadership (seatingImportance adds it). */
export const importanceOf = (
  deputy: { id: number; situation: string; pastLegislatures: string[] },
  leadership: Map<number, Leadership>,
) => {
  // Only the parliament's own positions are stored: the party leadership is added when served
  // (currentPositions), and to the score when seats are estimated (seatingImportance).
  const positions = leadership.get(deputy.id)?.positions ?? [];
  const positionDates = leadership.get(deputy.id)?.positionDates ?? [];
  const score =
    (leadership.get(deputy.id)?.score ?? 0) +
    Math.min(deputy.pastLegislatures.length * WEIGHTS.perPastLegislature, WEIGHTS.maxSeniority) +
    (deputy.situation === "Efetivo Temporário" ? WEIGHTS.temporarySubstitute : 0);
  return { positions, positionDates, score };
};

export interface PositionSince {
  title: string;
  since: string | null;
  source: string | null;
}

/**
 * When each of a deputy's current posts began, in the order of currentPositions. The party post
 * from the curated list (its `since` and `sinceSource`); the parliament's posts from the stored
 * dates, with the deputy's page as the source. A date never goes out without its source.
 */
export const positionSince = (
  deputyId: number,
  positions: readonly string[],
  stored: readonly PositionDate[],
  parliamentPage: string,
): PositionSince[] => {
  const leader = PARTY_LEADERS_LIST.flatMap((l) => [{ ...l, title: l.title }, ...(l.coLeaders ?? []).map((c) => ({ ...c, title: l.title }))]).find(
    (l) => l.deputyId === deputyId,
  );
  return positions.map((title) => {
    if (leader && title === leader.title) {
      return leader.since && leader.sinceSource ? { title, since: leader.since, source: leader.sinceSource } : { title, since: null, source: null };
    }
    const since = stored.find((p) => p.title === title)?.since ?? null;
    return since ? { title, since, source: parliamentPage } : { title, since: null, source: null };
  });
};
