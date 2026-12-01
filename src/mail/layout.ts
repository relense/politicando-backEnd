/**
 * The look of every email the site sends: the website's colours and type, in the table layout and
 * inline styles email clients need (no external CSS, no images, so nothing is blocked or tracked).
 * One content object gives both parts, HTML and plain text, so the two always say the same.
 */

export interface EmailContent {
  /** The grey line inboxes show after the subject. */
  preheader: string;
  heading: string;
  /** Plain text; a blank line inside one starts a new paragraph, a single newline breaks the line. */
  paragraphs: string[];
  button?: { label: string; url: string };
  /** Smaller print under the button: how long the link lasts, "if it wasn't you". */
  notes?: string[];
  /** Quoted text, such as the reader's own message under a reply. */
  quote?: { label: string; text: string };
  /** Shown in the footer, for mail sent to a list. */
  unsubscribeUrl?: string;
}

export interface RenderedEmail {
  html: string;
  text: string;
}

// The website's palette (politicando-frontEnd app/globals.css, light theme).
const C = {
  surface: "#f6f4f0",
  paper: "#ffffff",
  ink: "#191919",
  muted: "#625d56",
  faint: "#8a857d",
  line: "#dcd8d1",
  accent: "#765400",
  brand: "#9a6f00",
  inset: "#f7f5f1",
};
const SANS = "'Reddit Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "'Space Mono', 'SFMono-Regular', Menlo, Consolas, 'Courier New', monospace";

export const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Paragraphs of escaped text, single newlines kept as line breaks. */
const blocks = (text: string, style: string) =>
  text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `<p style="${style}">${escapeHtml(part).replace(/\n/g, "<br>")}</p>`)
    .join("");

const host = (siteUrl: string) => siteUrl.replace(/^https?:\/\//, "").replace(/\/$/, "");

export const renderEmail = (content: EmailContent, siteUrl: string): RenderedEmail => {
  const site = siteUrl.replace(/\/$/, "");
  const p = `margin:0 0 16px;font-family:${SANS};font-size:16px;line-height:1.55;color:${C.ink};`;
  const note = `margin:0 0 8px;font-family:${SANS};font-size:13px;line-height:1.5;color:${C.muted};`;

  const button = content.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr>
<td style="border-radius:6px;background:${C.accent};">
<a href="${escapeHtml(content.button.url)}" style="display:inline-block;padding:13px 24px;font-family:${SANS};font-size:16px;font-weight:700;line-height:1;color:#ffffff;text-decoration:none;border-radius:6px;">${escapeHtml(content.button.label)}</a>
</td></tr></table>
<p style="${note}">Se o botão não funcionar, copia esta ligação para o navegador:<br>
<a href="${escapeHtml(content.button.url)}" style="color:${C.accent};word-break:break-all;">${escapeHtml(content.button.url)}</a></p>`
    : "";

  const quote = content.quote
    ? `<p style="margin:24px 0 8px;font-family:${SANS};font-size:13px;font-weight:700;color:${C.muted};">${escapeHtml(content.quote.label)}</p>
<div style="border-left:3px solid ${C.line};background:${C.inset};padding:12px 16px;">${blocks(content.quote.text, `margin:0 0 8px;font-family:${SANS};font-size:14px;line-height:1.5;color:${C.muted};`)}</div>`
    : "";

  const notes = content.notes?.length
    ? `<div style="margin-top:8px;padding-top:16px;border-top:1px solid ${C.line};">${content.notes.map((n) => `<p style="${note}">${escapeHtml(n)}</p>`).join("")}</div>`
    : "";

  const unsubscribe = content.unsubscribeUrl
    ? `<br><a href="${escapeHtml(content.unsubscribeUrl)}" style="color:${C.faint};">Cancelar a inscrição</a>`
    : "";

  const html = `<!doctype html>
<html lang="pt-PT">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(content.heading)}</title>
<link href="https://fonts.googleapis.com/css2?family=Reddit+Sans:wght@400;700&amp;family=Space+Mono:wght@700&amp;display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background:${C.surface};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(content.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.surface};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="padding:0 4px 16px;">
<a href="${escapeHtml(site)}" style="font-family:${MONO};font-size:18px;font-weight:700;letter-spacing:0.2em;color:${C.ink};text-decoration:none;"><span style="color:${C.brand};">P</span>OLITICANDO</a>
</td></tr>
<tr><td style="background:${C.paper};border:1px solid ${C.line};border-radius:8px;padding:32px 28px;">
<h1 style="margin:0 0 20px;font-family:${SANS};font-size:22px;line-height:1.3;font-weight:700;color:${C.ink};">${escapeHtml(content.heading)}</h1>
${content.paragraphs.map((text) => blocks(text, p)).join("")}
${button}
${quote}
${notes}
</td></tr>
<tr><td style="padding:20px 4px 0;font-family:${SANS};font-size:12px;line-height:1.6;color:${C.faint};">
Politicando · política portuguesa, explicada e discutida<br>
<a href="${escapeHtml(site)}" style="color:${C.faint};">${escapeHtml(host(site))}</a> · <a href="mailto:info@politicando.pt" style="color:${C.faint};">info@politicando.pt</a>${unsubscribe}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    content.heading,
    "",
    ...content.paragraphs.flatMap((t) => [t.trim(), ""]),
    ...(content.button ? [`${content.button.label}:`, content.button.url, ""] : []),
    ...(content.quote ? ["---", `${content.quote.label}`, content.quote.text.trim(), ""] : []),
    ...(content.notes ?? []).flatMap((n) => [n, ""]),
    "—",
    `Politicando · ${host(site)} · info@politicando.pt`,
    ...(content.unsubscribeUrl ? [`Para não receberes mais nada: ${content.unsubscribeUrl}`] : []),
  ].join("\n");

  return { html, text };
};
