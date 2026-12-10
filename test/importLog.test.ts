import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sourceImports } from "../src/db/schema.js";
import type { FetchResult } from "../src/ingestion/politeClient.js";
import { createOpenDataClient } from "../src/parliament/openData.js";
import { notingPages, recordImport, sha256 } from "../src/sources/importLog.js";
import { createTestDb, resetDb } from "./helpers.js";

const { db, pool } = createTestDb();
beforeEach(async () => {
  await resetDb(db);
});
afterAll(async () => {
  await pool.end();
});

const FILE = "﻿[{\"id\":1},{\"id\":2},{\"id\":3}]";
const parliament = (async (url: string) => {
  if (url.endsWith(".aspx")) return new Response(`<a title="Pasta XVII Legislatura" href="/folder?Path=abc">XVII</a>`);
  if (url.includes("Path=abc")) return new Response(`<a href="https://app.parlamento.pt/doc.txt?path=x">Ficheiro_json.txt</a>`);
  if (url.includes("doc.txt")) return new Response(FILE);
  return new Response("not found", { status: 404 });
}) as typeof fetch;

describe("import log", () => {
  it("notes each parliament file read in full, hashed as received", async () => {
    const read: unknown[] = [];
    const client = createOpenDataClient({ legislature: "XVII", fetch: parliament, retryDelaysMs: [], log: () => {}, onFile: (...args) => read.push(args) });
    const file = { url: "https://app.parlamento.pt/doc.txt?path=x", sha256: sha256(FILE), bytes: Buffer.byteLength(FILE) };

    expect(await client.json("deputies")).toHaveLength(3);
    const items: unknown[] = [];
    for await (const item of client.items("initiatives")) items.push(item);
    expect(items).toHaveLength(3);
    expect(read).toEqual([["deputies", file, 3], ["initiatives", file, 3]]);

    // A file stopped halfway isn't what the source holds: not noted.
    for await (const item of client.items("initiatives")) {
      expect(item).toEqual({ id: 1 });
      break;
    }
    expect(read).toHaveLength(2);
  });

  it("logs a source read page by page as one row listing every page", async () => {
    const pages: Record<string, FetchResult> = {
      "https://x.pt/sitemap.xml": { status: "ok", body: "<urlset/>" },
      "https://x.pt/a": { status: "ok", body: "página á" },
      "https://x.pt/b": { status: "unavailable", reason: "timeout" },
    };
    const noted = notingPages({ get: async (url: string) => pages[url]! });
    for (const url of Object.keys(pages)) await noted.source.get(url);
    const files = noted.take();
    expect(files).toEqual([
      { url: "https://x.pt/sitemap.xml", sha256: sha256("<urlset/>"), bytes: 9 },
      { url: "https://x.pt/a", sha256: sha256("página á"), bytes: 10 },
    ]);
    expect(noted.take()).toEqual([]);

    await recordImport(db, { source: "government", dataset: "gc25", file: { url: "https://x.pt/sitemap.xml", files }, records: 40 });
    // Nothing read, nothing logged.
    await recordImport(db, { source: "government", dataset: "gc25", file: { url: "https://x.pt/sitemap.xml", files: [] } });
    await recordImport(db, { source: "budget", dataset: "OE2027", file: { url: "https://x.pt/oe.json", sha256: sha256("{}"), bytes: 2 } });

    const rows = await db.select().from(sourceImports).orderBy(sourceImports.id);
    expect(rows).toMatchObject([
      {
        source: "government", dataset: "gc25", url: "https://x.pt/sitemap.xml", bytes: 19, records: 40, files,
        sha256: sha256(files.map((f) => `${f.sha256} ${f.bytes} ${f.url}`).join("\n")),
      },
      { source: "budget", dataset: "OE2027", sha256: sha256("{}"), bytes: 2, records: null, files: null },
    ]);
    expect(rows[0]!.fetchedAt).toBeInstanceOf(Date);
  });
});
