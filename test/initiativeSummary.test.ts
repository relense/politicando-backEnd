import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { initiatives, initiativeSummaryAttempts } from "../src/db/schema.js";
import type { FetchResult } from "../src/ingestion/politeClient.js";
import { cleanInitiativeSummary, initiativeText, summarizeInitiatives } from "../src/parliament/initiativeSummary.js";
import { syncParliament } from "../src/parliament/sync.js";
import { createTestDb, resetDb } from "./helpers.js";
import { loaderFor } from "./parliamentFixtures.js";

const { db, pool } = createTestDb();
const app = await buildApp({ db, corsOrigins: [], verifyRecaptcha: async () => true });

const pdfUrl = (id: number) => `https://app.parlamento.pt/webutils/docs/doc.pdf?path=${id}`;
const PDF = new TextEncoder().encode("%PDF-1.7 fake");
const LONG = "Artigo 1.º Objeto. A presente lei alarga a licença parental inicial. ".repeat(10);

beforeEach(async () => {
  await resetDb(db);
  await syncParliament(db, loaderFor());
  for (const id of [1, 2, 3]) await db.update(initiatives).set({ textUrl: pdfUrl(id) }).where(eq(initiatives.id, id));
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

type Bytes = FetchResult<{ status: "ok"; bytes: Uint8Array; contentType: string | null }>;
const client = (answer: (url: string) => Bytes = () => ({ status: "ok", bytes: PDF, contentType: "application/pdf" })) => ({
  getBytes: async (url: string) => answer(url),
});

describe("summarizeInitiatives", () => {
  it("writes each summary once from the first pages' text, and the detail shows it", async () => {
    const pages: (number | undefined)[] = [];
    const briefs: string[] = [];
    const result = await summarizeInitiatives(db, {
      client: client(),
      pdfText: async (_pdf, options) => {
        pages.push(options?.lastPage);
        return LONG;
      },
      summarizer: async (text, brief) => {
        briefs.push(`${brief.type} ${brief.number}`);
        expect(text).toContain("licença parental");
        return "Propõe alargar a licença parental inicial e permitir que os dias a mais sejam partilhados.";
      },
      now: new Date("2026-12-14T08:00:00Z"),
    });
    expect(result).toEqual({ summarized: 3, failed: 0, remaining: 0 });
    expect(pages).toEqual([12, 12, 12]);
    expect(briefs).toHaveLength(3);

    const detail = (await app.inject({ method: "GET", url: "/api/v2/initiatives/1" })).json();
    expect(detail.summary).toEqual({
      text: "Propõe alargar a licença parental inicial e permitir que os dias a mais sejam partilhados.",
      source: pdfUrl(1),
      generated: true,
      updatedAt: "2026-12-14",
    });
    // Without a text, nothing to summarise: null.
    expect((await app.inject({ method: "GET", url: "/api/v2/initiatives/4" })).json().summary).toBeNull();

    // Nothing left to do on the next run.
    const again = await summarizeInitiatives(db, { client: client(), pdfText: async () => LONG, summarizer: async () => "nunca" });
    expect(again).toEqual({ summarized: 0, failed: 0, remaining: 0 });
  });

  it("records failures and waits before trying them again", async () => {
    const now = new Date("2026-12-14T08:00:00Z");
    const result = await summarizeInitiatives(db, {
      client: client((url) => (url === pdfUrl(1) ? { status: "unavailable", reason: "HTTP 503" } : { status: "ok", bytes: PDF, contentType: "application/pdf" })),
      // 2's PDF is a scan; 3's model answer is unusable.
      pdfText: async () => LONG,
      summarizer: async () => null,
      now,
    });
    expect(result).toEqual({ summarized: 0, failed: 3, remaining: 3 });
    const attempts = await db.select().from(initiativeSummaryAttempts);
    expect(attempts.map((a) => a.lastError).sort()).toEqual(["PDF unavailable: HTTP 503", "model: no usable answer", "model: no usable answer"]);

    // An hour later nothing is due; a day later they are.
    let calls = 0;
    const count = { client: client(), pdfText: async () => LONG, summarizer: async () => (calls++, "Propõe criar um apoio às famílias com filhos.") };
    expect(await summarizeInitiatives(db, { ...count, now: new Date("2026-12-14T09:00:00Z") })).toMatchObject({ summarized: 0 });
    expect(await summarizeInitiatives(db, { ...count, now: new Date("2026-12-15T09:00:00Z") })).toMatchObject({ summarized: 3, remaining: 0 });
    expect(calls).toBe(3);
    expect(await db.select().from(initiativeSummaryAttempts)).toEqual([]);
  });

  it("doesn't send scans, non-PDFs or empty texts to the model", async () => {
    let calls = 0;
    const result = await summarizeInitiatives(db, {
      client: client((url) => ({ status: "ok", bytes: url === pdfUrl(1) ? new TextEncoder().encode("<html>") : PDF, contentType: null })),
      pdfText: async () => "  \f  ",
      summarizer: async () => (calls++, "x"),
    });
    expect(result).toMatchObject({ summarized: 0, failed: 3 });
    expect(calls).toBe(0);
  });
});

describe("cleaning", () => {
  it("keeps a summary of sensible length and tidies the text sent", () => {
    expect(cleanInitiativeSummary({ summary: "  Propõe   criar um apoio.\nÀs famílias.  " })).toBe("Propõe criar um apoio. Às famílias.");
    expect(cleanInitiativeSummary({ summary: "" })).toBeNull();
    expect(cleanInitiativeSummary({ summary: "x".repeat(501) })).toBeNull();
    expect(cleanInitiativeSummary({ other: "y" })).toBeNull();
    expect(initiativeText("a  \t b\f\n\n\n\nc")).toBe("a b\n\nc");
    expect(initiativeText("x".repeat(40_000))).toHaveLength(30_000);
  });
});
