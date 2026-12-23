import type { Env } from "../utils/env";
import { createSession } from "./auth";
import { escapeHtml, randomToken, readCookie, sha256 } from "./security";

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_JWKS_ENDPOINT = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
const TRANSACTION_TTL_MS = 10 * 60 * 1000;
const TRANSACTION_COOKIE = "__Host-indrastra_mcp_oauth_tx";

type GoogleClaims = {
  iss?: string;
  aud?: string | string[];
  azp?: string;
  exp?: number;
  iat?: number;
  sub?: string;
  nonce?: string;
  email?: string;
  email_verified?: boolean;
  hd?: string;
  name?: string;
};

type OAuthTransaction = {
  nonce: string;
  code_verifier: string;
  intent: "login" | "register";
  full_name: string | null;
  organization: string | null;
  access_purpose: string | null;
  terms_version: string | null;
  terms_accepted_at: string | null;
  expires_at: string;
  browser_binding_hash: string;
  continuation_url: string | null;
};

let jwksCache: { expiresAt: number; keys: JsonWebKey[] } | null = null;

async function readBoundedForm(request: Request, maxBytes = 8192): Promise<FormData | null> {
  if (!request.body) return null;
  const declaredLength = Number(request.headers.get("Content-Length") ?? "0");
  if (declaredLength > maxBytes) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const headers = new Headers(request.headers);
  headers.delete("Content-Length");
  try {
    return await new Request(request.url, { method: "POST", headers, body }).formData();
  } catch {
    return null;
  }
}

function page(message: string, status = 400, clearTransaction = false): Response {
  const safe = escapeHtml(message);
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Google sign-in · IndraStra MCP</title><body style="font:16px/1.5 system-ui;max-width:640px;margin:48px auto;padding:0 18px;background:#efefef;color:#172033"><h1>Sign-in unavailable</h1><p>${safe}</p><p><a href="/login">Try again</a> · <a href="/register">Register</a></p></body></html>`, {
    status,
    headers: { ...(clearTransaction ? { "Set-Cookie": TRANSACTION_COOKIE + "=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax" } : {}), "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" },
  });
}

function redirect(path: string, cookie?: string, clearTransaction = false): Response {
  const headers = new Headers({ Location: path, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  if (cookie) headers.append("Set-Cookie", cookie);
  if (clearTransaction) headers.append("Set-Cookie", `${TRANSACTION_COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`);
  return new Response(null, { status: 303, headers });
}

function baseUrl(request: Request, env: Env): string {
  return (env.APP_BASE_URL ?? new URL(request.url).origin).replace(/\/$/, "");
}

function b64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodePart(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return atob(padded);
}

function parseJwtPart<T>(value: string): T {
  return JSON.parse(decodePart(value)) as T;
}

async function verifyGoogleIdToken(idToken: string, clientId: string, expectedNonce: string): Promise<GoogleClaims> {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("Malformed Google ID token.");
  const header = parseJwtPart<{ alg?: string; kid?: string }>(parts[0]);
  if (header.alg !== "RS256" || !header.kid) throw new Error("Unsupported Google ID token signature.");
  const refreshJwks = async (): Promise<void> => {
    const response = await fetch(GOOGLE_JWKS_ENDPOINT, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok || !response.headers.get("Content-Type")?.toLowerCase().includes("application/json")) {
      throw new Error("Unable to retrieve Google's signing keys.");
    }
    const payload = await response.json() as { keys?: JsonWebKey[] };
    if (!Array.isArray(payload.keys)) throw new Error("Google signing keys are unavailable.");
    jwksCache = { keys: payload.keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  };
  if (!jwksCache || jwksCache.expiresAt < Date.now()) await refreshJwks();
  let jwk = jwksCache!.keys.find((key) => (key as JsonWebKey & { kid?: string }).kid === header.kid);
  if (!jwk) {
    await refreshJwks();
    jwk = jwksCache!.keys.find((key) => (key as JsonWebKey & { kid?: string }).kid === header.kid);
  }
  if (!jwk) throw new Error("Google signing key was not found.");
  const publicKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const signature = Uint8Array.from(decodePart(parts[2]), (char) => char.charCodeAt(0));
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, signature, new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!valid) throw new Error("Google ID token signature is invalid.");

  const claims = parseJwtPart<GoogleClaims>(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!claims.iss || !GOOGLE_ISSUERS.has(claims.iss) || !audiences.includes(clientId) || (audiences.length > 1 && claims.azp !== clientId) ||
      !claims.exp || claims.exp <= now || !claims.iat || claims.iat > now + 60 ||
      !claims.sub || claims.nonce !== expectedNonce ||
      !claims.email || claims.email_verified !== true) {
    throw new Error("Google identity claims did not pass validation.");
  }
  return claims;
}

export function googleControlsEmailAddress(email: string, hostedDomain?: string): boolean {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  return domain === "gmail.com" || domain === "googlemail.com" ||
    Boolean(hostedDomain && hostedDomain.toLowerCase() === domain);
}

function getRedirectUri(request: Request, env: Env): string {
  return env.GOOGLE_REDIRECT_URI ?? `${baseUrl(request, env)}/auth/google/callback`;
}

export async function handleGoogleAuthRequest(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/auth/google/start" && url.pathname !== "/auth/google/callback") return null;
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return page("Google sign-in is not configured yet.", 503);

  if (url.pathname === "/auth/google/start") {
    if (request.method !== "GET" && request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, POST" } });
    let intent = url.searchParams.get("intent") === "register" ? "register" : "login";
    let fullName: string | null = null;
    let organization: string | null = null;
    let purpose: string | null = null;
    let termsVersion: string | null = null;
    let termsAcceptedAt: string | null = null;
    let continuationUrl: string | null = null;
    const continuation = url.searchParams.get("continue") ?? "";
    if (continuation) {
      try {
        const target = new URL(continuation);
        if (target.origin === baseUrl(request, env) && target.pathname === "/authorize") continuationUrl = target.toString();
      } catch {
        continuationUrl = null;
      }
    }
    if (request.method === "POST") {
      const contentType = request.headers.get("Content-Type") ?? "";
      if (!contentType.toLowerCase().includes("application/x-www-form-urlencoded") && !contentType.toLowerCase().includes("multipart/form-data")) return page("Unsupported registration form format.", 415);
      const origin = request.headers.get("Origin");
      try {
        if (!origin || new URL(origin).origin !== url.origin) return page("Request origin could not be verified.", 403);
      } catch {
        return page("Request origin could not be verified.", 403);
      }
      const form = await readBoundedForm(request);
      if (!form) return page("The registration form is invalid or too large.", 413);
      intent = "register";
      fullName = String(form.get("full_name") ?? "").trim().slice(0, 120);
      organization = String(form.get("organization") ?? "").trim().slice(0, 160) || null;
      purpose = String(form.get("purpose") ?? "").trim().slice(0, 1000);
      if (fullName.length < 2 || purpose.length < 10 || form.get("terms") !== "yes") {
        return page("Enter your name and intended use, and accept the Terms of Service and Privacy Policy.", 400);
      }
      termsVersion = env.PORTAL_TERMS_VERSION ?? "legal-kit-current";
      termsAcceptedAt = new Date().toISOString();
    } else if (intent !== "register") {
      intent = "login";
    }

    const ipAddress = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const ipLimiter = intent === "register" ? env.REGISTRATION_RATE_LIMITER : env.EMAIL_RATE_LIMITER;
    if (ipLimiter) {
      const allowed = await ipLimiter.limit({ key: `google-oauth-start:${await sha256(ipAddress)}` });
      if (!allowed.success) {
        const response = page("Too many authentication attempts from this network or account. Wait one minute before trying again.", 429);
        response.headers.set("Retry-After", "60");
        return response;
      }
    }

    const state = randomToken(32);
    const browserBinding = randomToken(32);
    const nonce = randomToken(32);
    const verifier = randomToken(48);
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    const now = new Date();
    await env.DB.prepare(
      `INSERT INTO google_oauth_transactions
       (state_hash, browser_binding_hash, nonce, code_verifier, intent, full_name, organization, access_purpose, terms_version, terms_accepted_at, continuation_url, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      await sha256(state), await sha256(browserBinding), nonce, verifier, intent, fullName, organization, purpose, termsVersion, termsAcceptedAt, continuationUrl,
      now.toISOString(), new Date(now.getTime() + TRANSACTION_TTL_MS).toISOString(),
    ).run();

    const authUrl = new URL(GOOGLE_AUTH_ENDPOINT);
    authUrl.search = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: getRedirectUri(request, env),
      response_type: "code",
      scope: "openid email profile",
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    }).toString();
    return redirect(authUrl.toString(), `${TRANSACTION_COOKIE}=${encodeURIComponent(browserBinding)}; Path=/; Max-Age=600; Secure; HttpOnly; SameSite=Lax`);
  }

  if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET" } });
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  if (!state || !code || state.length > 160 || code.length > 4096 || url.searchParams.has("error")) {
    return page("Google sign-in was cancelled or the authorization response was invalid.", 400, true);
  }

  const browserBinding = readCookie(request, TRANSACTION_COOKIE);
  if (!browserBinding) return page("This sign-in response must be completed in the browser that started it. Please try again.", 400, true);
  const transaction = await env.DB.prepare(
    "SELECT nonce, code_verifier, intent, full_name, organization, access_purpose, terms_version, terms_accepted_at, expires_at, browser_binding_hash, continuation_url FROM google_oauth_transactions WHERE state_hash = ? LIMIT 1",
  ).bind(await sha256(state)).first<OAuthTransaction>();
  const now = new Date().toISOString();
  if (!transaction || transaction.expires_at <= now) return page("The sign-in session expired. Please start again.", 400, true);
  if (transaction.browser_binding_hash !== await sha256(browserBinding)) return page("This sign-in response must be completed in the browser that started it. Please try again.", 400, true);
  const consumed = await env.DB.prepare("DELETE FROM google_oauth_transactions WHERE state_hash = ? AND expires_at > ?")
    .bind(await sha256(state), now).run();
  if ((consumed.meta?.changes ?? 0) !== 1) return page("This sign-in response has already been used.", 400, true);

  let tokenResponse: Response;
  try {
    tokenResponse = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: getRedirectUri(request, env),
        grant_type: "authorization_code",
        code_verifier: transaction.code_verifier,
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return page("Google could not complete sign-in. Please try again.", 502);
  }
  if (!tokenResponse.ok || !tokenResponse.headers.get("Content-Type")?.toLowerCase().includes("application/json")) {
    return page("Google could not complete sign-in. Please try again.", 401);
  }
  let tokenPayload: { id_token?: string };
  try {
    tokenPayload = await tokenResponse.json() as { id_token?: string };
  } catch {
    return page("Google returned an invalid sign-in response. Please try again.", 502);
  }
  if (!tokenPayload.id_token) return page("Google did not return a verified identity token.", 401);

  let claims: GoogleClaims;
  try {
    claims = await verifyGoogleIdToken(tokenPayload.id_token, env.GOOGLE_CLIENT_ID, transaction.nonce);
  } catch (error) {
    console.error(JSON.stringify({ event: "google_id_token_rejected", error_type: error instanceof Error ? error.name : "unknown" }));
    return page("Google identity verification failed. Please try again.", 401);
  }
  const email = claims.email!.trim().toLowerCase();
  const limiter = transaction.intent === "register" ? env.REGISTRATION_RATE_LIMITER : env.EMAIL_RATE_LIMITER;
  if (limiter) {
    const allowed = await limiter.limit({ key: await sha256(email) });
    if (!allowed.success) return page("Too many authentication attempts. Wait one minute and try again.", 429);
  }
  const linked = await env.DB.prepare("SELECT account_id FROM google_identities WHERE google_sub = ? LIMIT 1")
    .bind(claims.sub!).first<{ account_id: string }>();
  const accountById = (id: string) => env.DB.prepare("SELECT id, email, full_name, organization, status, tier FROM accounts WHERE id = ? LIMIT 1")
    .bind(id).first<{ id: string; email: string; full_name: string; organization: string | null; status: string; tier: PortalAccountTier }>();
  const accountByEmail = () => env.DB.prepare("SELECT id, email, full_name, organization, status, tier FROM accounts WHERE email = ? LIMIT 1")
    .bind(email).first<{ id: string; email: string; full_name: string; organization: string | null; status: string; tier: PortalAccountTier }>();
  let account = linked ? await accountById(linked.account_id) : await accountByEmail();
  const googleControlsEmail = googleControlsEmailAddress(email, claims.hd);
  if (transaction.intent === "login" && !account) return redirect("/register?notice=account_required", undefined, true);
  if (account?.status === "suspended") return page("This account is suspended. Contact IndraStra support.", 403, true);

  const timestamp = new Date().toISOString();
  if (!account) {
    if (!googleControlsEmail) {
      return page("This Google account uses an address whose current ownership cannot be confirmed automatically. Register with a Gmail or Google Workspace account, or contact IndraStra support.", 403, true);
    }
    if (transaction.intent !== "register" || !transaction.full_name || !transaction.access_purpose ||
        !transaction.terms_version || !transaction.terms_accepted_at) return redirect("/register?notice=registration_required", undefined, true);
    const accountId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO accounts (id, email, full_name, organization, access_purpose, status, tier, terms_version, terms_accepted_at, created_at, updated_at, verified_at) VALUES (?, ?, ?, ?, ?, 'active', 'community', ?, ?, ?, ?, ?)")
        .bind(accountId, email, transaction.full_name, transaction.organization, transaction.access_purpose, transaction.terms_version, transaction.terms_accepted_at, timestamp, timestamp, timestamp),
      env.DB.prepare("INSERT INTO google_identities (google_sub, account_id, email_at_link, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)")
        .bind(claims.sub!, accountId, email, timestamp, timestamp),
      env.DB.prepare("INSERT INTO account_events (account_id, event_type, metadata_json, created_at) VALUES (?, 'account_registered_google', '{}', ?)")
        .bind(accountId, timestamp),
    ]);
    account = { id: accountId, email, full_name: transaction.full_name, organization: transaction.organization, status: "active", tier: "community" };
  } else {
    if (!linked && !googleControlsEmail) return page("This Google account uses an address whose current ownership cannot be confirmed automatically. Contact IndraStra support to link your existing account.", 403, true);
    const existingIdentity = await env.DB.prepare("SELECT account_id FROM google_identities WHERE google_sub = ? LIMIT 1")
      .bind(claims.sub!).first<{ account_id: string }>();
    if (existingIdentity && existingIdentity.account_id !== account.id) return page("This Google identity is already linked to another account.", 409, true);
    if (!existingIdentity) {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO google_identities (google_sub, account_id, email_at_link, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)").bind(claims.sub!, account.id, email, timestamp, timestamp),
        env.DB.prepare("INSERT INTO account_events (account_id, event_type, metadata_json, created_at) VALUES (?, 'google_sign_in_completed', '{}', ?)").bind(account.id, timestamp),
      ]);
    } else {
      await env.DB.batch([
        env.DB.prepare("UPDATE google_identities SET last_login_at = ? WHERE google_sub = ?").bind(timestamp, claims.sub!),
        env.DB.prepare("INSERT INTO account_events (account_id, event_type, metadata_json, created_at) VALUES (?, 'google_sign_in_completed', '{}', ?)").bind(account.id, timestamp),
      ]);
    }
    if (account.status === "pending_verification") {
      await env.DB.prepare("UPDATE accounts SET status = 'active', verified_at = ?, updated_at = ? WHERE id = ? AND status = 'pending_verification'")
        .bind(timestamp, timestamp, account.id).run();
      account.status = "active";
    }
  }

  if (account.status !== "active") return page("This account is not active. Contact IndraStra support.", 403, true);
  if (transaction.continuation_url) {
    try {
      const target = new URL(transaction.continuation_url);
      if (target.origin === baseUrl(request, env) && target.pathname === "/authorize") {
        return redirect(target.toString(), await createSession(env, account.id), true);
      }
    } catch {
      // Fall through to the account dashboard if the saved continuation is invalid.
    }
  }
  return redirect("/dashboard", await createSession(env, account.id), true);
}

type PortalAccountTier = "community" | "institutional" | "partner";
