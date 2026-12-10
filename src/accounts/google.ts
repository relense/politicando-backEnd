import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/*
 * "Entrar com Google" (docs/accounts-api.md): OpenID Connect's authorization code flow with
 * PKCE. The website sends the reader to Google; Google sends them back to the website's
 * /conta/google page, which hands the code to POST /auth/google/callback. We swap it for the ID
 * token server to server and read who they are from it.
 */

export interface GoogleSettings {
  clientId: string;
  clientSecret: string;
  /** The website's page Google returns to: <SITE_URL>/conta/google. Registered in Google Cloud exactly like this. */
  redirectUrl: string;
  fetch?: typeof fetch;
}

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

const b64url = (bytes: Buffer) => bytes.toString("base64url");
export const randomToken = () => b64url(randomBytes(32));

/** What the start step keeps (in a short-lived httpOnly cookie) for the callback to check. */
export interface GoogleAttempt {
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string | null;
}

/** Whether the state Google returned is this attempt's, compared in constant time. */
export const sameState = (attempt: GoogleAttempt, state: string) => {
  const a = Buffer.from(attempt.state);
  const b = Buffer.from(state);
  return a.length === b.length && timingSafeEqual(a, b);
};

export const newAttempt = (returnTo: string | null): GoogleAttempt => ({ state: randomToken(), nonce: randomToken(), verifier: randomToken(), returnTo });

export const authorizationUrl = (settings: GoogleSettings, attempt: GoogleAttempt) => {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: settings.clientId,
    redirect_uri: settings.redirectUrl,
    response_type: "code",
    // Only who they are and their email: no name, no photo, nothing else from the account.
    scope: "openid email",
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge: b64url(createHash("sha256").update(attempt.verifier).digest()),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return url.href;
};

const attemptSchema = z.object({
  state: z.string().min(20).max(100),
  nonce: z.string().min(20).max(100),
  verifier: z.string().min(43).max(128),
  returnTo: z.string().max(300).nullable(),
});
export const encodeAttempt = (attempt: GoogleAttempt) => b64url(Buffer.from(JSON.stringify(attempt)));
export const decodeAttempt = (value: string | undefined): GoogleAttempt | null => {
  if (!value) return null;
  try {
    return attemptSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString()));
  } catch {
    return null;
  }
};

const claimsSchema = z.object({
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  exp: z.number(),
  sub: z.string().min(1).max(255),
  nonce: z.string().optional(),
  email: z.string().max(320).nullish(),
  email_verified: z.union([z.boolean(), z.literal("true"), z.literal("false")]).optional(),
});

export class GoogleError extends Error {
  constructor(
    readonly reason: "rejected" | "unavailable",
    message: string,
  ) {
    super(message);
  }
}

/**
 * Swaps the code for Google's ID token and returns who signed in. The token comes straight from
 * Google's token endpoint over TLS, so its signature needn't be checked (OpenID Connect Core
 * 3.1.3.7); its issuer, audience, expiry and nonce still are.
 */
export const exchangeCode = async (settings: GoogleSettings, code: string, attempt: GoogleAttempt, now = Date.now()) => {
  let response: Response;
  try {
    response = await (settings.fetch ?? fetch)(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: settings.clientId,
        client_secret: settings.clientSecret,
        redirect_uri: settings.redirectUrl,
        grant_type: "authorization_code",
        code_verifier: attempt.verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new GoogleError("unavailable", `Google's token endpoint: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (response.status >= 500) throw new GoogleError("unavailable", `Google's token endpoint answered ${response.status}`);
  // 4xx: a used, expired or forged code.
  const body = (await response.json().catch(() => null)) as { id_token?: unknown } | null;
  if (!response.ok || typeof body?.id_token !== "string") throw new GoogleError("rejected", `Google refused the code (${response.status})`);

  const payload = body.id_token.split(".")[1];
  let claims: z.infer<typeof claimsSchema>;
  try {
    claims = claimsSchema.parse(JSON.parse(Buffer.from(payload ?? "", "base64url").toString()));
  } catch {
    throw new GoogleError("rejected", "Google's ID token couldn't be read");
  }
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!ISSUERS.has(claims.iss) || !audiences.includes(settings.clientId) || claims.exp * 1000 < now - 60_000 || claims.nonce !== attempt.nonce) {
    throw new GoogleError("rejected", "Google's ID token isn't for this sign-in");
  }
  const verified = claims.email_verified === true || claims.email_verified === "true";
  return { subject: claims.sub, email: claims.email && verified ? claims.email : null };
};

/** "leitor_482913": the username an account made with Google starts with (the reader can change it). */
export const randomUsername = (digits = 6) => `leitor_${String(randomInt(0, 10 ** digits)).padStart(digits, "0")}`;
