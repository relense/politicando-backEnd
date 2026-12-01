import { describe, expect, it } from "vitest";
import { renderEmail } from "../src/mail/layout.js";

const site = "https://politicando.example/";

describe("the email layout", () => {
  it("gives an HTML and a plain-text part that say the same", () => {
    const { html, text } = renderEmail(
      {
        preheader: "Falta um clique",
        heading: "Confirma o teu email",
        paragraphs: ["Primeiro parágrafo.", "Segundo."],
        button: { label: "Confirmar email", url: "https://politicando.example/conta/confirmar-email?token=a.b" },
        notes: ["Válida durante 7 dias."],
        unsubscribeUrl: "https://politicando.example/newsletter/cancelar?token=c",
      },
      site,
    );
    for (const part of [html, text]) {
      expect(part).toContain("Confirma o teu email");
      expect(part).toContain("Segundo.");
      expect(part).toContain("https://politicando.example/conta/confirmar-email?token=a.b");
      expect(part).toContain("Válida durante 7 dias.");
      expect(part).toContain("https://politicando.example/newsletter/cancelar?token=c");
      expect(part).toContain("info@politicando.pt");
    }
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain('href="https://politicando.example"');
    expect(html).toContain(">Confirmar email</a>");
    // The link stands on its own line in the text part, so clients make it clickable.
    expect(text.split("\n")).toContain("https://politicando.example/conta/confirmar-email?token=a.b");
  });

  it("escapes what readers wrote, keeping their line breaks", () => {
    const { html, text } = renderEmail(
      {
        preheader: "<b>x</b>",
        heading: "Resposta",
        paragraphs: ["Olá <script>alert(1)</script>\nsegunda linha\n\nnovo parágrafo"],
        quote: { label: "A tua mensagem:", text: 'Isto é "meu" & <img src=x onerror=alert(1)>' },
      },
      site,
    );
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain("Olá &lt;script&gt;alert(1)&lt;/script&gt;<br>segunda linha</p>");
    expect(html).toContain("novo parágrafo</p>");
    expect(html).toContain("Isto é &quot;meu&quot; &amp; &lt;img");
    // The plain-text part is left as written.
    expect(text).toContain('Isto é "meu" & <img src=x onerror=alert(1)>');
    expect(html).not.toContain("Cancelar a inscrição");
  });

  it("escapes a link's quotes so it can't break out of its attribute", () => {
    const { html } = renderEmail({ preheader: "", heading: "h", paragraphs: [], button: { label: "Ir", url: 'https://x.example/"><script>' } }, site);
    expect(html).not.toContain('"><script>');
    expect(html).toContain("https://x.example/&quot;&gt;&lt;script&gt;");
  });
});
