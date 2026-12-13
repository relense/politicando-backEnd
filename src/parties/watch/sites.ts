import { eq } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { feedbackMessages, partyLeadershipChecks } from "../../db/schema.js";
import type { PoliteClient } from "../../ingestion/politeClient.js";
import { PARTY_DEFINITIONS } from "../../matching/parties.js";
import { PARTY_LEADERS_LIST } from "../leaders.js";
import { describeLeader, holdersOf, sameName } from "./names.js";
import { markVerified } from "./news.js";
import type { LeadershipReader, PageLeaders } from "./reader.js";

/*
 * The monthly safety net (docs/leadership-watch.md): each party's own page that names its leader
 * (`checkUrl` in src/parties/leaders.ts) is read, a model says who the page gives as leader, and
 * that's compared with our list. A match confirms the list; a difference, or a page that can't be
 * read any more, goes to the admin feedback inbox, once until the result changes.
 */

/** The text a reader sees, near enough: scripts, styles and tags out. */
export const htmlToText = (html: string) =>
  html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();

export type SiteResult = { party: string; result: "match" | "differs" | "unreadable"; detail: string; raised: boolean };

/** Whether the page names the same people as our list: everyone ours, and nobody else. */
export const compareLeaders = (ours: string[], page: PageLeaders) =>
  ours.every((name) => page.leaders.some((l) => sameName(l.name, name))) && page.leaders.every((l) => ours.some((name) => sameName(l.name, name)));

export const checkPartySites = async (db: Db, { reader, client, dryRun = false }: { reader: LeadershipReader; client: PoliteClient; dryRun?: boolean }) => {
  const results: SiteResult[] = [];
  for (const leader of PARTY_LEADERS_LIST) {
    if (!leader.checkUrl) continue;
    const def = PARTY_DEFINITIONS.find((p) => p.slug === leader.party);
    const brief = { slug: leader.party, acronym: def?.acronym ?? leader.party, name: def?.name ?? leader.party, current: describeLeader(leader) };
    let result: SiteResult["result"];
    let detail: string;
    const page = await client.get(leader.checkUrl);
    if (page.status !== "ok") {
      result = "unreadable";
      detail = `A página não abriu (${page.reason}).`;
    } else {
      const found = await reader.page(brief, leader.checkUrl, htmlToText(page.body));
      if (!found) {
        result = "unreadable";
        detail = "O modelo não deu uma resposta utilizável.";
      } else if (!found.found) {
        result = "unreadable";
        detail = "A página já não diz quem lidera o partido (mudou de endereço ou de conteúdo?).";
      } else if (compareLeaders(holdersOf(leader), found)) {
        result = "match";
        detail = found.leaders.map((l) => `${l.name} (${l.title})`).join(", ");
      } else {
        result = "differs";
        detail = `A página diz: ${found.leaders.map((l) => `${l.name} (${l.title || "sem cargo"})`).join(", ")}.`;
      }
    }

    const [previous] = await db.select().from(partyLeadershipChecks).where(eq(partyLeadershipChecks.party, leader.party));
    // The same difference, or the same broken page, is raised once, not every month.
    const raise = result !== "match" && previous?.raisedDetail !== detail;
    results.push({ party: leader.party, result, detail, raised: raise && !dryRun });
    if (dryRun) continue;

    const now = new Date();
    await db
      .insert(partyLeadershipChecks)
      .values({ party: leader.party, checkedAt: now, result, detail, raisedDetail: result === "match" ? null : (previous?.raisedDetail ?? null) })
      .onConflictDoUpdate({
        target: partyLeadershipChecks.party,
        set: { checkedAt: now, result, detail, ...(result === "match" && { raisedDetail: null }) },
      });
    if (result === "match") await markVerified(db, leader.party, now, "site", leader.checkUrl);
    if (raise) {
      await db.insert(feedbackMessages).values({
        kind: "error",
        message: `[Vigilância de lideranças] ${brief.acronym}: ${
          result === "differs" ? "o site do partido não bate certo com a nossa lista." : "não foi possível confirmar a liderança no site do partido."
        } ${detail} A nossa lista: ${brief.current}.`,
        page: `/partidos/${leader.party}`,
        url: leader.checkUrl,
        note:
          result === "differs"
            ? "Automático (src/parties/watch/sites.ts). Se a lista estiver errada, atualiza src/parties/leaders.ts. Se o site estiver desatualizado, fecha: só volta a ser enviado se mudar."
            : "Automático (src/parties/watch/sites.ts). Procura a página que diga quem lidera o partido e atualiza checkUrl em src/parties/leaders.ts (ou põe null).",
      });
      await db.update(partyLeadershipChecks).set({ raisedDetail: detail }).where(eq(partyLeadershipChecks.party, leader.party));
    }
  }
  return results;
};
