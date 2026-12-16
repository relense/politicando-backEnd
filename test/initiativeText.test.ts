import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { initiatives } from "../src/db/schema.js";
import type { FetchResult } from "../src/ingestion/politeClient.js";
import { fillInitiativeTexts, initiativePageUrl, initiativeTextUrl } from "../src/parliament/initiativeText.js";
import { syncParliament } from "../src/parliament/sync.js";
import { createTestDb, resetDb } from "./helpers.js";
import { loaderFor } from "./parliamentFixtures.js";

const { db, pool } = createTestDb();
const app = await buildApp({ db, corsOrigins: [], verifyRecaptcha: async () => true });

beforeEach(async () => {
  await resetDb(db);
  await syncParliament(db, loaderFor());
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

/** An attachment as the initiative page lists it. */
const attachment = (n: number, label: string, links: { doc?: string; pdf?: string }) => `
  <div><span id="ctl00_g_ctl00_rptAnexos_ctl0${n}_ucLinkAnexo_lblDocumentoTitulo" title="Detalhe do documento" class="TextoRegular">${label}</span>
  ${links.doc ? `<a id="ctl00_g_ctl00_rptAnexos_ctl0${n}_ucLinkAnexo_hplDocumentoDOC" title="Detalhe do documento (formato DOC)" class="TextoRegular" href="${links.doc}">[formato DOCX]</a>` : ""}
  ${links.pdf ? `<a id="ctl00_g_ctl00_rptAnexos_ctl0${n}_ucLinkAnexo_hplDocumentoPDF" title="Detalhe do documento (formato PDF)" class="TextoRegular" href="${links.pdf}">[formato PDF]</a>` : ""}
  </div>`;
const doc = (path: string, ext = "pdf") => `https://app.parlamento.pt/webutils/docs/doc.${ext}?path=${path}&amp;fich=${path}.docx&amp;Inline=true`;
const page = (...attachments: string[]) => `<html><body><div id="ctl00_pnlAnexos">${attachments.join("<br />")}</div></body></html>`;

describe("initiativeTextUrl", () => {
  it("takes the PDF of the attachment labelled as the text, wherever it is in the list", () => {
    const html = page(
      attachment(0, "A.I.G", { pdf: doc("aig") }),
      attachment(2, "Texto da iniciativa", { doc: doc("text", "docx"), pdf: doc("text") }),
      attachment(4, "Texto (versão assinada)", { pdf: doc("signed") }),
    );
    expect(initiativeTextUrl(html)).toBe("https://app.parlamento.pt/webutils/docs/doc.pdf?path=text&fich=text.docx&Inline=true");
    expect(initiativeTextUrl(page(attachment(0, " Texto ", { pdf: doc("short") })))).toContain("path=short");
  });

  it("falls back to the Word file, then to the main document, and else is null", () => {
    expect(initiativeTextUrl(page(attachment(0, "Texto", { doc: doc("word", "docx") })))).toContain("doc.docx?path=word");
    const older = `<a id="ctl00_ucLinkDocumento_hplDocumentoPDF" href="http://app.parlamento.pt/webutils/docs/doc.pdf?path=main">x</a>`;
    expect(initiativeTextUrl(older)).toBe("https://app.parlamento.pt/webutils/docs/doc.pdf?path=main");
    expect(initiativeTextUrl(page(attachment(0, "Nota de admissibilidade", { pdf: doc("note") })))).toBeNull();
    expect(initiativeTextUrl(page(attachment(0, "Texto", { pdf: "https://example.com/x.pdf" })))).toBeNull();
  });
});

describe("fillInitiativeTexts", () => {
  const textOf = async (id: number) =>
    (await db.select({ textUrl: initiatives.textUrl, checked: initiatives.textCheckedAt }).from(initiatives).where(eq(initiatives.id, id)))[0]!;

  it("stores the text of each initiative's page, keeps it through a sync, and doesn't read the page again", async () => {
    const asked: string[] = [];
    const client = {
      get: async (url: string): Promise<FetchResult> => {
        asked.push(url);
        // Initiative 2's page has no text yet.
        return { status: "ok", body: url.endsWith("BID=2") ? page() : page(attachment(0, "Texto", { pdf: doc(url.split("BID=")[1]!) })) };
      },
    };
    const now = new Date("2026-12-14T08:00:00Z");
    expect(await fillInitiativeTexts(db, client, { now })).toEqual({ due: 5, checked: 5, found: 4 });
    expect(asked).toContain(initiativePageUrl(1));
    expect((await textOf(1)).textUrl).toContain("path=1&fich");
    expect(await textOf(2)).toEqual({ textUrl: null, checked: now });

    // The open data carries no text link: the sync keeps the one read from the page.
    await syncParliament(db, loaderFor());
    expect((await textOf(1)).textUrl).toContain("path=1&fich");
    expect((await textOf(2)).checked).toEqual(now);

    // The next day nothing is due; a week later, only the page without a text.
    asked.length = 0;
    expect(await fillInitiativeTexts(db, client, { now: new Date("2026-12-15T08:00:00Z") })).toEqual({ due: 0, checked: 0, found: 0 });
    await db.update(initiatives).set({ submittedAt: "2026-12-01" }).where(eq(initiatives.id, 2));
    await fillInitiativeTexts(db, client, { now: new Date("2026-12-22T08:00:00Z") });
    expect(asked).toEqual([initiativePageUrl(2)]);

    // An older initiative without a text is read again monthly, not weekly.
    await db.update(initiatives).set({ submittedAt: "2025-01-01" }).where(eq(initiatives.id, 2));
    asked.length = 0;
    await fillInitiativeTexts(db, client, { now: new Date("2026-12-29T08:00:00Z") });
    expect(asked).toEqual([]);
    await fillInitiativeTexts(db, client, { now: new Date("2027-01-22T08:00:00Z") });
    expect(asked).toEqual([initiativePageUrl(2)]);

    const { items } = (await app.inject({ method: "GET", url: "/api/v2/initiatives" })).json();
    expect(items.find((i: { id: number }) => i.id === 1).textUrl).toContain("path=1&fich");
  });

  it("stops as an outage when the site keeps failing, and on a robots.txt refusal", async () => {
    const down = { get: async (): Promise<FetchResult> => ({ status: "unavailable", reason: "HTTP 503" }) };
    await expect(fillInitiativeTexts(db, down)).rejects.toMatchObject({ name: "SourceUnavailableError" });
    expect((await textOf(1)).checked).toBeNull();

    const refused = { get: async (): Promise<FetchResult> => ({ status: "blocked", reason: "robots.txt" }) };
    await expect(fillInitiativeTexts(db, refused)).rejects.toThrow(/robots/);

    // The firewall refusing our server (robots.txt or the pages answer 403): an outage, nothing marked checked.
    for (const reason of ["robots.txt answered HTTP 403", "HTTP 403"]) {
      const firewall = { get: async (): Promise<FetchResult> => ({ status: "blocked", reason }) };
      await expect(fillInitiativeTexts(db, firewall)).rejects.toMatchObject({ name: "SourceUnavailableError" });
    }
    expect((await textOf(1)).checked).toBeNull();
  });
});
