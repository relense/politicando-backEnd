import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app.js";
import { hashPassword } from "../src/admin/password.js";
import { decodeAttempt } from "../src/accounts/google.js";
import { newsletterSubscribers, userIdentities, users } from "../src/db/schema.js";
import { createTestDb, resetDb } from "./helpers.js";

const { db, pool } = createTestDb();
const CLIENT = "client-123.apps.googleusercontent.com";

/** Google's token endpoint: answers with whatever ID token the test sets for the code. */
let claims: Record<string, unknown> = {};
let tokenStatus = 200;
let tokenRequests: URLSearchParams[] = [];
const googleFetch = (async (_url: string, init: RequestInit) => {
  tokenRequests.push(new URLSearchParams(init.body as URLSearchParams));
  if (tokenStatus !== 200) return new Response(JSON.stringify({ error: "invalid_grant" }), { status: tokenStatus });
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return Response.json({ id_token: `${part({ alg: "RS256" })}.${part(claims)}.signature`, access_token: "x" });
}) as typeof fetch;

const app = await buildApp({
  db, corsOrigins: [], verifyRecaptcha: async () => true, forumSecret: "test-secret", loginLimitPerMinute: 1000,
  google: { clientId: CLIENT, clientSecret: "secret", redirectUrl: "https://www.politicando.pt/conta/google", fetch: googleFetch },
});
const noGoogle = await buildApp({ db, corsOrigins: [], verifyRecaptcha: async () => true, forumSecret: "test-secret" });

beforeEach(async () => {
  await resetDb(db);
  tokenStatus = 200;
  tokenRequests = [];
});
afterAll(async () => {
  await app.close();
  await noGoogle.close();
  await pool.end();
});

/** Step 1, then step 2 as the /conta/google page does, as the Google account `sub`. */
const signIn = async (sub: string, email: string | null, options: { verified?: boolean; returnTo?: unknown; session?: string } = {}) => {
  const start = await app.inject({ method: "POST", url: "/api/v2/auth/google/start", payload: { returnTo: options.returnTo } });
  const attemptCookie = start.cookies.find((c) => c.name === "politicando_google")!;
  const attempt = decodeAttempt(attemptCookie.value)!;
  claims = { iss: "https://accounts.google.com", aud: CLIENT, exp: Math.floor(Date.now() / 1000) + 3600, sub, nonce: attempt.nonce, email, email_verified: options.verified ?? true };
  const callback = await app.inject({
    method: "POST",
    url: "/api/v2/auth/google/callback",
    headers: { cookie: `politicando_google=${attemptCookie.value}${options.session ? `; politicando_session=${options.session}` : ""}` },
    payload: { code: "code-from-google", state: attempt.state },
  });
  return { start, attemptCookie, attempt, callback, session: callback.cookies.find((c) => c.name === "politicando_session")?.value };
};

describe("Entrar com Google", () => {
  it("sends the reader to Google with PKCE, a state and a nonce kept in a short-lived cookie", async () => {
    const { start, attemptCookie, attempt } = await signIn("g-1", "ana@gmail.com", { returnTo: "/orcamento/2027" });
    expect(start.statusCode).toBe(200);
    const url = new URL(start.json().url);
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: CLIENT, redirect_uri: "https://www.politicando.pt/conta/google", response_type: "code", scope: "openid email",
      state: attempt.state, nonce: attempt.nonce, code_challenge_method: "S256",
    });
    expect(attemptCookie).toMatchObject({ path: "/api/v2/auth/google", httpOnly: true, sameSite: "Lax", maxAge: 600 });
    expect(attempt.returnTo).toBe("/orcamento/2027");
    // The code is swapped with the verifier only the server knows.
    expect(tokenRequests[0]?.get("code_verifier")).toBe(attempt.verifier);
  });

  it("creates an account with a random username and the confirmed email, then logs into it again", async () => {
    const first = await signIn("g-1", "Ana@Gmail.com", { returnTo: "https://evil.example/x" });
    expect(first.callback.statusCode).toBe(200);
    const body = first.callback.json();
    expect(body).toMatchObject({ created: true, returnTo: null, user: { email: "ana@gmail.com", emailConfirmed: true, hasPassword: false, google: true, newsletter: "none" } });
    expect(body.user.username).toMatch(/^leitor_\d{6}$/);
    expect(first.session).toBeTruthy();
    // Never subscribed without asking.
    expect(await db.select().from(newsletterSubscribers)).toEqual([]);

    const me = await app.inject({ method: "GET", url: "/api/v2/me", headers: { cookie: `politicando_session=${first.session}` } });
    expect(me.json()).toMatchObject({ username: body.user.username, google: true });

    const again = await signIn("g-1", "ana@gmail.com");
    expect(again.callback.json()).toMatchObject({ created: false, user: { id: body.user.id } });
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it("links to the account that confirmed the same email, never to one that hasn't", async () => {
    const passwordHash = await hashPassword("palavra-passe");
    const [confirmed] = await db.insert(users).values({ username: "rita", passwordHash, email: "rita@gmail.com", emailConfirmedAt: new Date() }).returning();
    await db.insert(users).values({ username: "impostor", passwordHash, email: "joao@gmail.com" });

    const rita = (await signIn("g-rita", "rita@gmail.com")).callback.json();
    expect(rita).toMatchObject({ created: false, user: { id: confirmed!.id, username: "rita", hasPassword: true, google: true } });

    const joao = (await signIn("g-joao", "joao@gmail.com")).callback.json();
    expect(joao.created).toBe(true);
    expect(joao.user.username).not.toBe("impostor");
    expect(await db.select().from(userIdentities)).toHaveLength(2);
  });

  it("refuses a sign-in it didn't start, a reused or refused code, and an unverified email", async () => {
    const first = await signIn("g-1", "ana@gmail.com");
    // The attempt cookie is cleared after one use, so the same code can't be replayed.
    expect(first.callback.cookies.find((c) => c.name === "politicando_google")?.value).toBe("");

    const forged = await app.inject({ method: "POST", url: "/api/v2/auth/google/callback", payload: { code: "x", state: "y" } });
    expect(forged.statusCode).toBe(400);
    expect(forged.json().error.code).toBe("google_failed");

    const wrongState = await app.inject({
      method: "POST", url: "/api/v2/auth/google/callback",
      headers: { cookie: `politicando_google=${first.attemptCookie.value}` }, payload: { code: "x", state: "someone-elses-state" },
    });
    expect(wrongState.json().error.code).toBe("google_failed");

    tokenStatus = 400;
    expect((await signIn("g-2", "rui@gmail.com")).callback.json().error.code).toBe("google_failed");
    tokenStatus = 502;
    expect((await signIn("g-2", "rui@gmail.com")).callback.statusCode).toBe(503);
    tokenStatus = 200;

    expect((await signIn("g-3", "pedro@gmail.com", { verified: false })).callback.json().error.code).toBe("google_email_unverified");
    expect((await signIn("g-3", null)).callback.json().error.code).toBe("google_email_unverified");
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it("checks the ID token is for this app and this attempt", async () => {
    const start = await app.inject({ method: "POST", url: "/api/v2/auth/google/start", payload: {} });
    const value = start.cookies.find((c) => c.name === "politicando_google")!.value;
    const attempt = decodeAttempt(value)!;
    const post = () => app.inject({ method: "POST", url: "/api/v2/auth/google/callback", headers: { cookie: `politicando_google=${value}` }, payload: { code: "c", state: attempt.state } });
    const base = { iss: "https://accounts.google.com", aud: CLIENT, exp: Math.floor(Date.now() / 1000) + 3600, sub: "g-9", nonce: attempt.nonce, email: "x@gmail.com", email_verified: true };
    for (const bad of [{ aud: "another-app" }, { iss: "https://evil.example" }, { nonce: "other" }, { exp: 1 }]) {
      claims = { ...base, ...bad };
      expect((await post()).json().error.code).toBe("google_failed");
    }
  });

  it("doesn't log a banned account in", async () => {
    const { callback } = await signIn("g-1", "ana@gmail.com");
    await db.update(users).set({ disabledAt: new Date() }).where(eq(users.id, callback.json().user.id));
    const again = await signIn("g-1", "ana@gmail.com");
    expect(again.callback.statusCode).toBe(403);
    expect(again.callback.json().error.code).toBe("account_banned");
    expect(again.session).toBeUndefined();
  });

  it("answers 503 when Google isn't set up", async () => {
    const response = await noGoogle.inject({ method: "POST", url: "/api/v2/auth/google/start", payload: {} });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("google_unavailable");
  });
});

describe("an account made with Google", () => {
  const as = (session: string) => ({ cookie: `politicando_session=${session}` });

  it("changes its username, sets a password, and deletes itself by typing the username", async () => {
    const { session, callback } = await signIn("g-1", "ana@gmail.com");
    const random = callback.json().user.username;
    await app.inject({ method: "POST", url: "/api/v2/auth/register", payload: { username: "taken_name", password: "palavra-passe", recaptchaToken: "t" } });

    const rename = (username: string) => app.inject({ method: "PATCH", url: "/api/v2/me/username", headers: as(session!), payload: { username } });
    expect((await rename("Taken_Name")).json().error.code).toBe("username_taken");
    expect((await rename("admin")).statusCode).toBe(409);
    expect((await rename("a")).statusCode).toBe(400);
    const renamed = await rename("ana_lisboa");
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ username: "ana_lisboa" });
    expect(random).not.toBe("ana_lisboa");
    expect((await app.inject({ method: "PATCH", url: "/api/v2/me/username", payload: { username: "x_y_z" } })).statusCode).toBe(401);

    // No password yet: deleting asks for the username instead.
    const wrong = await app.inject({ method: "DELETE", url: "/api/v2/me", headers: as(session!), payload: { username: "someone" } });
    expect(wrong.json().error.code).toBe("confirmation_mismatch");

    // Setting the first password needs no current one; changing it afterwards does.
    expect((await app.inject({ method: "PUT", url: "/api/v2/me/password", headers: as(session!), payload: { new: "nova-palavra" } })).statusCode).toBe(204);
    const me = await app.inject({ method: "GET", url: "/api/v2/me", headers: as(session!) });
    expect(me.json().hasPassword).toBe(true);
    expect((await app.inject({ method: "PUT", url: "/api/v2/me/password", headers: as(session!), payload: { new: "outra-palavra" } })).statusCode).toBe(401);
    const login = await app.inject({ method: "POST", url: "/api/v2/auth/login", payload: { username: "ana_lisboa", password: "nova-palavra", recaptchaToken: "t" } });
    expect(login.statusCode).toBe(200);
  });

  it("can't log in with a password it doesn't have, and deletes with its username", async () => {
    const { session, callback } = await signIn("g-1", "ana@gmail.com");
    const username = callback.json().user.username;
    const login = await app.inject({ method: "POST", url: "/api/v2/auth/login", payload: { username, password: "", recaptchaToken: "t" } });
    expect(login.statusCode).toBe(401);
    const exported = (await app.inject({ method: "GET", url: "/api/v2/me/export", headers: as(session!) })).json();
    expect(exported.signIns).toEqual([{ provider: "google", email: "ana@gmail.com", linkedAt: expect.any(String), lastUsedAt: expect.any(String) }]);

    const deleted = await app.inject({ method: "DELETE", url: "/api/v2/me", headers: as(session!), payload: { username: username.toUpperCase() } });
    expect(deleted.statusCode).toBe(204);
    expect(await db.select().from(users)).toEqual([]);
    expect(await db.select().from(userIdentities)).toEqual([]);
  });
});
