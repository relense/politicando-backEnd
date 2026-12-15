import { describe, expect, it } from "vitest";
import { isSourceOutage, SourceUnavailableError } from "../src/ingestion/retry.js";
import { createOpenDataClient } from "../src/parliament/openData.js";

const SITE = "https://www.parlamento.pt";
const datasetPage = `<a title="Pasta XVII Legislatura" class="TextoRegular" href="/Cidadania/Paginas/DARegistoBiografico.aspx?t=1&amp;Path=abc">XVII</a>`;
const folderWith = `<a href="https://app.parlamento.pt/webutils/docs/doc.txt?path=x">RegistoBiograficoXVII_json.txt</a>`;
const folderEmpty = `<p>Sem ficheiros</p>`;

/** A fake parliament site whose XVII folder lists the file only from the `readyOn`-th visit. */
const site = (readyOn: number) => {
  let folderVisits = 0;
  const fetchImpl = (async (url: string) => {
    if (url === `${SITE}/Cidadania/Paginas/DARegistoBiografico.aspx`) return new Response(datasetPage);
    if (url.includes("Path=abc")) return new Response(++folderVisits >= readyOn ? folderWith : folderEmpty);
    if (url.includes("doc.txt")) return new Response('﻿[{"id":1}]');
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, visits: () => folderVisits };
};

describe("open data client", () => {
  it("tries again while the parliament regenerates a folder", async () => {
    const fake = site(3);
    const logs: string[] = [];
    const client = createOpenDataClient({ legislature: "XVII", fetch: fake.fetchImpl, retryDelaysMs: [0, 0, 0], log: (m) => logs.push(m) });
    expect(await client.json("biographies")).toEqual([{ id: 1 }]);
    expect(fake.visits()).toBe(3);
    expect(logs).toHaveLength(2);
    expect(logs[0]).toContain("No JSON file in the XVII folder");
  });

  it("gives up after its retries", async () => {
    const fake = site(99);
    const client = createOpenDataClient({ legislature: "XVII", fetch: fake.fetchImpl, retryDelaysMs: [0, 0], log: () => {} });
    await expect(client.json("biographies")).rejects.toThrow("No JSON file in the XVII folder");
    expect(fake.visits()).toBe(3);
  });

  it("says the site is unavailable when it has no folder, or answers a file with a web page", async () => {
    const noFolder = (async () => new Response("<html>Em manutenção</html>")) as typeof fetch;
    const missing = createOpenDataClient({ legislature: "XVII", fetch: noFolder, retryDelaysMs: [], log: () => {} });
    const error = await missing.json("biographies").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SourceUnavailableError);
    expect(isSourceOutage(error)).toBe(true);

    const page = (async (url: string) =>
      new Response(url.includes("doc.txt") ? "<!DOCTYPE html><p>Erro</p>" : url.includes("Path=abc") ? folderWith : datasetPage)) as typeof fetch;
    const html = createOpenDataClient({ legislature: "XVII", fetch: page, retryDelaysMs: [], log: () => {} });
    await expect(html.json("biographies")).rejects.toThrow("answered with a web page, not JSON");
    expect(isSourceOutage(await html.json("biographies").catch((e: unknown) => e))).toBe(true);
    // A 403 on every try (the site's firewall refusing for a while) is an outage; a 404 is not.
    const refusing = (status: number) => (async () => new Response("", { status })) as typeof fetch;
    const refused = await createOpenDataClient({ legislature: "XVII", fetch: refusing(403), retryDelaysMs: [0], log: () => {} })
      .json("biographies")
      .catch((e: unknown) => e);
    expect(isSourceOutage(refused)).toBe(true);
    expect((refused as Error).message).toContain("HTTP 403");
    const notFound = await createOpenDataClient({ legislature: "XVII", fetch: refusing(404), retryDelaysMs: [0], log: () => {} })
      .json("biographies")
      .catch((e: unknown) => e);
    expect(isSourceOutage(notFound)).toBe(false);
    // Our own bug (a parse error on real JSON) is not an outage.
    expect(isSourceOutage(new SyntaxError("Unexpected token"))).toBe(false);
  });
});
