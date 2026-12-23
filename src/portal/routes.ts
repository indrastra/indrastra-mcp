import type { Env } from "../utils/env";
import {
  createSession,
  getPortalAccount,
  revokeSession,
  clearSessionCookie,
  type PortalAccount,
} from "./auth";
import {
  PortalEmailDeliveryError,
  accountActivatedEmail,
  loginEmail,
  sendPortalEmail,
  securityNotificationEmail,
  tokenCreatedEmail,
  tokenRevokedEmail,
  verificationEmail,
} from "./email";
import {
  dashboardPage,
  loginContinuePage,
  loginPage,
  portalMessagePage,
  registerPage,
  tokenCreatedPage,
  verifyPage,
} from "./pages";
import { isSameOriginPost, randomToken, sha256 } from "./security";
import { handleGoogleAuthRequest } from "./google-oauth";

const VERIFICATION_TTL_MS = 30 * 60 * 1000;
const LOGIN_TTL_MS = 15 * 60 * 1000;
const MAX_ACTIVE_TOKENS = 5;

type AccountRow = PortalAccount & { access_purpose: string };
type ActionTokenRow = { id: string; account_id: string; purpose: string; expires_at: string; consumed_at: string | null };
type PortalTokenRow = {
  id: string;
  name: string;
  token_prefix: string;
  status: string;
  created_at: string;
  last_used_at: string | null;
  requests_today: number;
  requests_30d: number;
  expires_at: string;
};

function htmlResponse(body: string, status = 200, extraHeaders: HeadersInit = {}): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "origin",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
      ...extraHeaders,
    },
  });
}

function redirect(path: string, cookie?: string): Response {
  const headers = new Headers({ Location: path, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function allow(binding: Env["REGISTRATION_RATE_LIMITER"] | Env["EMAIL_RATE_LIMITER"], key: string): Promise<boolean> {
  if (!binding) return true;
  const result = await binding.limit({ key });
  return result.success;
}

async function audit(env: Env, accountId: string | null, eventType: string, metadata: Record<string, unknown> = {}): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO account_events (account_id, event_type, metadata_json, created_at) VALUES (?, ?, ?, ?)",
  ).bind(accountId, eventType, JSON.stringify(metadata), new Date().toISOString()).run();
}

async function safeAudit(env: Env, accountId: string, eventType: string, metadata: Record<string, unknown> = {}): Promise<void> {
  try {
    await audit(env, accountId, eventType, metadata);
  } catch (error) {
    // A failed audit write must never invalidate a link already accepted by
    // the transactional email provider or turn successful delivery into failure.
    console.error(JSON.stringify({
      event: "portal_audit_write_failed",
      event_type: eventType,
      error_type: error instanceof Error ? error.name : "unknown",
    }));
  }
}

function baseUrl(request: Request, env: Env): string {
  return (env.APP_BASE_URL ?? new URL(request.url).origin).replace(/\/$/, "");
}

function formString(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

async function readForm(request: Request): Promise<FormData | null> {
  const declaredLength = Number(request.headers.get("Content-Length") ?? "0");
  if (declaredLength > 8192 || !request.body) return null;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 8192) {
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
    return await new Request(request.url, {
      method: request.method,
      headers,
      body,
    }).formData();
  } catch {
    return null;
  }
}

async function issueActionToken(
  env: Env,
  accountId: string,
  purpose: "verify_email" | "login",
  ttlMs: number,
): Promise<{ id: string; raw: string }> {
  const now = new Date();
  const raw = randomToken(32);
  // Sortable IDs give concurrent requests a deterministic issuance order.
  // A later request must not be consumed by an earlier delivery completing late.
  const id = `${Date.now().toString().padStart(13, "0")}-${crypto.randomUUID()}`;
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
  await env.DB.prepare(
    "INSERT INTO email_action_tokens (id, account_id, token_hash, purpose, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(id, accountId, await sha256(raw), purpose, expiresAt, now.toISOString()).run();
  return { id, raw };
}

async function consumeSupersededActionTokens(
  env: Env,
  accountId: string,
  purpose: "verify_email" | "login",
  keepId: string,
): Promise<void> {
  await env.DB.prepare(
    "UPDATE email_action_tokens SET consumed_at = ? WHERE account_id = ? AND purpose = ? AND id < ? AND consumed_at IS NULL",
  ).bind(new Date().toISOString(), accountId, purpose, keepId).run();
}

async function sendActionEmail(
  env: Env,
  email: string,
  base: string,
  purpose: "verify_email" | "login",
  rawToken: string,
): Promise<void> {
  const message = purpose === "verify_email"
    ? verificationEmail(base, rawToken)
    : loginEmail(base, rawToken);
  await sendPortalEmail(
    env,
    email,
    purpose === "verify_email" ? "Verify your IndraStra MCP account" : "Your IndraStra MCP sign-in link",
    message.html,
    message.text,
  );
}

async function handleRegister(request: Request, env: Env): Promise<Response> {
  if (!isSameOriginPost(request)) return htmlResponse(registerPage(env, "Request origin could not be verified.", true), 403);
  if (!(env.CPAAS_API_KEY ?? env.ZEPTOMAIL_API_KEY)) return htmlResponse(registerPage(env, "Email verification is temporarily unavailable. Please try again later.", true), 503);
  const form = await readForm(request);
  if (!form) return htmlResponse(registerPage(env, "The submitted form is invalid or too large.", true), 400);

  const fullName = formString(form, "full_name");
  const email = formString(form, "email").toLowerCase();
  const organization = formString(form, "organization").slice(0, 160) || null;
  const purpose = formString(form, "purpose");
  const accepted = formString(form, "terms") === "yes";
  if (fullName.length < 2 || fullName.length > 120 || !isValidEmail(email) || purpose.length < 10 || purpose.length > 1000 || !accepted) {
    return htmlResponse(registerPage(env, "Check the required fields and accept the Terms of Service and Privacy Policy.", true), 400);
  }

  if (!await allow(env.REGISTRATION_RATE_LIMITER, await sha256(email))) {
    return htmlResponse(registerPage(env, "Too many registration attempts for this email address. Wait one minute and try again.", true), 429, { "Retry-After": "60" });
  }

  const existing = await env.DB.prepare(
    "SELECT id, email, full_name, organization, status, tier, access_purpose FROM accounts WHERE email = ? LIMIT 1",
  ).bind(email).first<AccountRow>();

  // Do not reveal whether an email address already has an account.
  if (existing && existing.status !== "pending_verification") {
    return htmlResponse(registerPage(env, "If this address is eligible, verification instructions will be sent shortly."), 202);
  }

  const now = new Date().toISOString();
  const accountId = existing?.id ?? crypto.randomUUID();
  if (existing) {
    await env.DB.prepare(
      "UPDATE accounts SET full_name = ?, organization = ?, access_purpose = ?, terms_version = ?, terms_accepted_at = ?, updated_at = ? WHERE id = ? AND status = 'pending_verification'",
    ).bind(
      fullName, organization, purpose, env.PORTAL_TERMS_VERSION ?? "legal-kit-current",
      now, now, accountId,
    ).run();
  } else {
    await env.DB.prepare(
      `INSERT INTO accounts
       (id, email, full_name, organization, access_purpose, status, tier, terms_version, terms_accepted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending_verification', 'community', ?, ?, ?, ?)`,
    ).bind(
      accountId, email, fullName, organization, purpose,
      env.PORTAL_TERMS_VERSION ?? "legal-kit-current", now, now, now,
    ).run();
  }

  const action = await issueActionToken(env, accountId, "verify_email", VERIFICATION_TTL_MS);
  try {
    await sendActionEmail(env, email, baseUrl(request, env), "verify_email", action.raw);
  } catch (error) {
    try {
      await env.DB.prepare("UPDATE email_action_tokens SET consumed_at = ? WHERE id = ?")
        .bind(new Date().toISOString(), action.id).run();
    } catch (cleanupError) {
      console.error(JSON.stringify({ event: "email_action_token_cleanup_failed", purpose: "verify_email", error_type: cleanupError instanceof Error ? cleanupError.name : "unknown" }));
    }
    await safeAudit(env, accountId, "verification_email_failed", {
      provider_status: error instanceof PortalEmailDeliveryError ? error.status : null,
      provider_code: error instanceof PortalEmailDeliveryError ? error.providerCode : null,
      provider_message: error instanceof PortalEmailDeliveryError ? error.providerMessage : null,
      error_type: error instanceof Error ? error.name : "unknown",
    });
    return htmlResponse(registerPage(env, "If this address is eligible, verification instructions will be sent shortly."), 202);
  }

  try {
    await consumeSupersededActionTokens(env, accountId, "verify_email", action.id);
  } catch (error) {
    // Keep the newly delivered token usable even if predecessor cleanup fails.
    console.error(JSON.stringify({ event: "superseded_email_action_cleanup_failed", purpose: "verify_email", error_type: error instanceof Error ? error.name : "unknown" }));
  }
  await safeAudit(env, accountId, existing ? "verification_email_resent" : "account_registration_started");
  return htmlResponse(registerPage(env, "If this address is eligible, verification instructions will be sent shortly."), 202);
}

async function handleVerify(request: Request, env: Env): Promise<Response> {
  if (!isSameOriginPost(request)) return htmlResponse(portalMessagePage(env, "Verification failed", "Request origin could not be verified.", true), 403);
  const form = await readForm(request);
  const raw = form ? formString(form, "token") : "";
  if (!raw) return htmlResponse(portalMessagePage(env, "Verification failed", "The verification link is invalid or expired.", true), 400);

  const token = await env.DB.prepare(
    "SELECT id, account_id, purpose, expires_at, consumed_at FROM email_action_tokens WHERE token_hash = ? AND purpose = 'verify_email' LIMIT 1",
  ).bind(await sha256(raw)).first<ActionTokenRow>();
  const now = new Date().toISOString();
  if (!token || token.consumed_at || token.expires_at <= now) {
    return htmlResponse(portalMessagePage(env, "Verification failed", "The verification link is invalid, expired, or already used.", true), 400);
  }

  const consumed = await env.DB.prepare(
    "UPDATE email_action_tokens SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL AND expires_at > ?",
  ).bind(now, token.id, now).run();
  if ((consumed.meta?.changes ?? 0) !== 1) {
    return htmlResponse(portalMessagePage(env, "Verification failed", "The verification link is invalid, expired, or already used.", true), 400);
  }

  const activated = await env.DB.prepare(
    "UPDATE accounts SET status = 'active', verified_at = ?, updated_at = ? WHERE id = ? AND status = 'pending_verification'",
  ).bind(now, now, token.account_id).run();
  const account = await env.DB.prepare(
    "SELECT id, email, full_name, organization, status, tier FROM accounts WHERE id = ? LIMIT 1",
  ).bind(token.account_id).first<PortalAccount>();
  if (!account || account.status !== "active") {
    return htmlResponse(portalMessagePage(env, "Verification failed", "This account cannot be activated. Contact support.", true), 409);
  }

  await audit(env, token.account_id, activated.meta?.changes ? "email_verified" : "email_verification_reused");
  if (activated.meta?.changes) {
    const notification = accountActivatedEmail(baseUrl(request, env), account.full_name);
    try {
      await sendPortalEmail(env, account.email, "Your IndraStra MCP account is active", notification.html, notification.text);
    } catch (error) {
      await audit(env, account.id, "account_activation_notification_failed", {
        provider_status: error instanceof PortalEmailDeliveryError ? error.status : null,
        provider_code: error instanceof PortalEmailDeliveryError ? error.providerCode : null,
        provider_message: error instanceof PortalEmailDeliveryError ? error.providerMessage : null,
        error_type: error instanceof Error ? error.name : "unknown",
      });
    }
  }
  const cookie = await createSession(env, token.account_id);
  return redirect("/dashboard", cookie);
}

async function handleLoginRequest(request: Request, env: Env): Promise<Response> {
  if (!isSameOriginPost(request)) return htmlResponse(loginPage(env, "Request origin could not be verified.", true), 403);
  if (!(env.CPAAS_API_KEY ?? env.ZEPTOMAIL_API_KEY)) return htmlResponse(loginPage(env, "Email sign-in is temporarily unavailable. Please try again later.", true), 503);
  const form = await readForm(request);
  const email = form ? formString(form, "email").toLowerCase() : "";
  if (!isValidEmail(email)) return htmlResponse(loginPage(env, "Enter a valid email address.", true), 400);
  if (!await allow(env.EMAIL_RATE_LIMITER, await sha256(email))) {
    return htmlResponse(loginPage(env, "Too many sign-in requests. Wait one minute and try again.", true), 429, { "Retry-After": "60" });
  }

  const account = await env.DB.prepare(
    "SELECT id, email, full_name, organization, status, tier FROM accounts WHERE email = ? AND status = 'active' LIMIT 1",
  ).bind(email).first<PortalAccount>();
  if (account) {
    const action = await issueActionToken(env, account.id, "login", LOGIN_TTL_MS);
    try {
      await sendActionEmail(env, account.email, baseUrl(request, env), "login", action.raw);
    } catch (error) {
      try {
        await env.DB.prepare("UPDATE email_action_tokens SET consumed_at = ? WHERE id = ?")
          .bind(new Date().toISOString(), action.id).run();
      } catch (cleanupError) {
        console.error(JSON.stringify({ event: "email_action_token_cleanup_failed", purpose: "login", error_type: cleanupError instanceof Error ? cleanupError.name : "unknown" }));
      }
      await safeAudit(env, account.id, "login_email_failed", {
        provider_status: error instanceof PortalEmailDeliveryError ? error.status : null,
        provider_code: error instanceof PortalEmailDeliveryError ? error.providerCode : null,
        provider_message: error instanceof PortalEmailDeliveryError ? error.providerMessage : null,
        error_type: error instanceof Error ? error.name : "unknown",
      });
      return htmlResponse(loginPage(env, "If an active account exists for this address, a sign-in link will arrive shortly."), 202);
    }

    try {
      await consumeSupersededActionTokens(env, account.id, "login", action.id);
    } catch (error) {
      // Do not invalidate an accepted sign-in link because cleanup failed.
      console.error(JSON.stringify({ event: "superseded_email_action_cleanup_failed", purpose: "login", error_type: error instanceof Error ? error.name : "unknown" }));
    }
    await safeAudit(env, account.id, "login_email_sent");
  }
  return htmlResponse(loginPage(env, "If an active account exists for this address, a sign-in link will arrive shortly."), 202);
}

async function handleLoginContinue(request: Request, env: Env): Promise<Response> {
  if (!isSameOriginPost(request)) return htmlResponse(portalMessagePage(env, "Sign-in failed", "Request origin could not be verified.", true), 403);
  const form = await readForm(request);
  const raw = form ? formString(form, "token") : "";
  if (!raw) return htmlResponse(portalMessagePage(env, "Sign-in failed", "The sign-in link is invalid or expired.", true), 400);

  const token = await env.DB.prepare(
    "SELECT id, account_id, purpose, expires_at, consumed_at FROM email_action_tokens WHERE token_hash = ? AND purpose = 'login' LIMIT 1",
  ).bind(await sha256(raw)).first<ActionTokenRow>();
  const now = new Date().toISOString();
  if (!token || token.consumed_at || token.expires_at <= now) {
    return htmlResponse(portalMessagePage(env, "Sign-in failed", "The sign-in link is invalid, expired, or already used.", true), 400);
  }

  const consumed = await env.DB.prepare(
    "UPDATE email_action_tokens SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL AND expires_at > ?",
  ).bind(now, token.id, now).run();
  if ((consumed.meta?.changes ?? 0) !== 1) {
    return htmlResponse(portalMessagePage(env, "Sign-in failed", "The sign-in link is invalid, expired, or already used.", true), 400);
  }
  const account = await env.DB.prepare(
    "SELECT id, email, full_name, organization, status, tier FROM accounts WHERE id = ? AND status = 'active' LIMIT 1",
  ).bind(token.account_id).first<PortalAccount>();
  if (!account) return htmlResponse(portalMessagePage(env, "Sign-in failed", "This account is not active.", true), 403);

  await audit(env, account.id, "login_completed");
  const notification = securityNotificationEmail(baseUrl(request, env), account.full_name, "A new sign-in was completed.");
  try {
    await sendPortalEmail(env, account.email, "IndraStra MCP new sign-in", notification.html, notification.text);
  } catch (error) {
    await audit(env, account.id, "login_security_notification_failed", {
      provider_status: error instanceof PortalEmailDeliveryError ? error.status : null,
      error_type: error instanceof Error ? error.name : "unknown",
    });
  }
  return redirect("/dashboard", await createSession(env, account.id));
}

async function handleDashboard(request: Request, env: Env): Promise<Response> {
  const account = await getPortalAccount(request, env);
  if (!account) return redirect("/login");
  const [result, daily] = await Promise.all([
    env.DB.prepare(
      "SELECT t.id, t.name, t.token_prefix, CASE WHEN t.status = 'active' AND t.expires_at <= ? THEN 'expired' ELSE t.status END AS status, t.created_at, t.last_used_at, t.expires_at, " +
      "COALESCE(SUM(CASE WHEN u.usage_date = date('now') THEN u.request_count ELSE 0 END), 0) AS requests_today, " +
      "COALESCE(SUM(CASE WHEN u.usage_date >= date('now', '-30 days') THEN u.request_count ELSE 0 END), 0) AS requests_30d " +
      "FROM api_tokens t LEFT JOIN api_token_usage u ON u.token_id = t.id " +
      "WHERE t.account_id = ? GROUP BY t.id ORDER BY t.created_at DESC",
    ).bind(new Date().toISOString(), account.id).all<PortalTokenRow>(),
    env.DB.prepare("SELECT request_count FROM account_daily_usage WHERE account_id = ? AND usage_date = date('now') LIMIT 1")
      .bind(account.id).first<{ request_count: number }>(),
  ]);
  const configuredQuota = account.tier === "institutional"
    ? env.INSTITUTIONAL_DAILY_QUOTA
    : account.tier === "partner"
      ? env.PARTNER_DAILY_QUOTA
      : env.COMMUNITY_DAILY_QUOTA;
  const defaults = { community: 10_000, institutional: 100_000, partner: 500_000 };
  const dailyQuota = Math.max(1, Math.floor(Number(configuredQuota) || defaults[account.tier]));
  return htmlResponse(dashboardPage(env, account, result.results, daily?.request_count ?? 0, dailyQuota));
}

async function handleAccountExport(request: Request, env: Env): Promise<Response> {
  const account = await getPortalAccount(request, env);
  if (!account) return redirect("/login");

  const [details, tokens, usage, dailyUsage, events] = await Promise.all([
    env.DB.prepare(
      `SELECT id, email, full_name, organization, access_purpose, status, tier,
              terms_version, terms_accepted_at, created_at, updated_at, verified_at
       FROM accounts WHERE id = ? LIMIT 1`,
    ).bind(account.id).first<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT id, name, token_prefix, status, created_at, last_used_at, expires_at, revoked_at
       FROM api_tokens WHERE account_id = ? ORDER BY created_at DESC`,
    ).bind(account.id).all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT u.token_id, t.name AS token_name, u.usage_date, u.request_count, u.last_request_at
       FROM api_token_usage u JOIN api_tokens t ON t.id = u.token_id
       WHERE t.account_id = ? ORDER BY u.usage_date DESC`,
    ).bind(account.id).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT usage_date, request_count, last_request_at FROM account_daily_usage WHERE account_id = ? ORDER BY usage_date DESC",
    ).bind(account.id).all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT event_type, metadata_json, created_at
       FROM account_events WHERE account_id = ? ORDER BY created_at DESC`,
    ).bind(account.id).all<Record<string, unknown>>(),
  ]);

  await audit(env, account.id, "account_data_exported");
  const payload = {
    exported_at: new Date().toISOString(),
    account: details,
    api_tokens: tokens.results,
    api_token_usage: usage.results,
    account_daily_usage: dailyUsage.results,
    account_events: events.results,
    exclusions: [
      "Raw API token values are never stored and cannot be exported.",
      "Session credentials, email action tokens and token hashes are excluded.",
    ],
  };
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="indrastra-mcp-account-export.json"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

async function handleCreateToken(request: Request, env: Env): Promise<Response> {
  if (!isSameOriginPost(request)) return htmlResponse(portalMessagePage(env, "Token creation failed", "Request origin could not be verified.", true), 403);
  const account = await getPortalAccount(request, env);
  if (!account) return redirect("/login");
  const form = await readForm(request);
  if (!form) return htmlResponse(portalMessagePage(env, "Token creation failed", "The submitted form is invalid or too large.", true), 400);
  const name = formString(form, "name").slice(0, 80) || "Default";
  const requestedDays = Number(formString(form, "expiry_days") || "365");
  const allowedDays = [30, 90, 180, 365, 730];
  const maximumDays = account.tier === "community" ? 365 : 730;
  if (!allowedDays.includes(requestedDays) || requestedDays > maximumDays) {
    return htmlResponse(portalMessagePage(env, "Token creation failed", "Choose a valid expiry period for your account tier.", true), 400);
  }
  const expiresAt = new Date(Date.now() + requestedDays * 24 * 60 * 60 * 1000).toISOString();
  const stage = env.DEPLOYMENT_STAGE === "production" ? "live" : "test";
  const rawToken = `is_${stage}_${randomToken(32)}`;
  const tokenId = crypto.randomUUID();
  const now = new Date().toISOString();
  const inserted = await env.DB.prepare(
    `INSERT INTO api_tokens (id, account_id, name, token_prefix, token_hash, status, created_at, expires_at)
     SELECT ?, ?, ?, ?, ?, 'active', ?, ?
     WHERE (SELECT COUNT(*) FROM api_tokens WHERE account_id = ? AND status = 'active' AND expires_at > ?) < ?`,
  ).bind(
    tokenId,
    account.id,
    name,
    rawToken.slice(0, 16),
    await sha256(rawToken),
    now,
    expiresAt,
    account.id,
    now,
    MAX_ACTIVE_TOKENS,
  ).run();
  if (!inserted.meta?.changes) {
    return htmlResponse(portalMessagePage(env, "Token limit reached", `You can have up to ${MAX_ACTIVE_TOKENS} active tokens. Revoke an unused token before creating another.`, true), 409);
  }

  await audit(env, account.id, "api_token_created", { token_id: tokenId, expires_at: expiresAt, expiry_days: requestedDays });
  const notification = tokenCreatedEmail(baseUrl(request, env), account.full_name, name, rawToken.slice(0, 16));
  try {
    await sendPortalEmail(env, account.email, "IndraStra MCP API token created", notification.html, notification.text);
  } catch (error) {
    await audit(env, account.id, "token_creation_notification_failed", {
      provider_status: error instanceof PortalEmailDeliveryError ? error.status : null,
      error_type: error instanceof Error ? error.name : "unknown",
    });
  }
  return htmlResponse(tokenCreatedPage(env, rawToken), 201);
}

async function handleRevokeToken(request: Request, env: Env): Promise<Response> {
  if (!isSameOriginPost(request)) return htmlResponse(portalMessagePage(env, "Token revocation failed", "Request origin could not be verified.", true), 403);
  const account = await getPortalAccount(request, env);
  if (!account) return redirect("/login");
  const form = await readForm(request);
  const tokenId = form ? formString(form, "token_id") : "";
  if (!tokenId) return redirect("/dashboard");
  const now = new Date().toISOString();
  const result = await env.DB.prepare(
    "UPDATE api_tokens SET status = 'revoked', revoked_at = ? WHERE id = ? AND account_id = ? AND status = 'active'",
  ).bind(now, tokenId, account.id).run();
  if (result.meta?.changes) {
    await audit(env, account.id, "api_token_revoked", { token_id: tokenId });
    const revoked = await env.DB.prepare(
      "SELECT name, token_prefix FROM api_tokens WHERE id = ? AND account_id = ? LIMIT 1",
    ).bind(tokenId, account.id).first<{ name: string; token_prefix: string }>();
    if (revoked) {
      const notification = tokenRevokedEmail(baseUrl(request, env), account.full_name, revoked.name, revoked.token_prefix);
      try {
        await sendPortalEmail(env, account.email, "IndraStra MCP API token revoked", notification.html, notification.text);
      } catch (error) {
        await audit(env, account.id, "token_revocation_notification_failed", {
          provider_status: error instanceof PortalEmailDeliveryError ? error.status : null,
          error_type: error instanceof Error ? error.name : "unknown",
        });
      }
    }
  }
  return redirect("/dashboard");
}

async function handleLogout(request: Request, env: Env): Promise<Response> {
  if (!isSameOriginPost(request)) return htmlResponse(portalMessagePage(env, "Sign-out failed", "Request origin could not be verified.", true), 403);
  const account = await getPortalAccount(request, env);
  await revokeSession(request, env);
  if (account) await audit(env, account.id, "session_revoked");
  return redirect("/login", clearSessionCookie());
}

export async function handlePortalRequest(request: Request, env: Env): Promise<Response | null> {
  const googleResponse = await handleGoogleAuthRequest(request, env);
  if (googleResponse) return googleResponse;
  const url = new URL(request.url);
  const route = url.pathname;

  // Email-link authentication is retired. Google OIDC is the sole portal sign-in method.
  if (["/api/register", "/verify", "/api/verify", "/api/login", "/login/continue", "/api/login/continue"].includes(route)) {
    return new Response("Email-based authentication has been retired. Use Google sign-in.", {
      status: 410,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  if (route === "/register" && request.method === "GET") return htmlResponse(registerPage(env));
  if (route === "/api/register" && request.method === "POST") return handleRegister(request, env);
  if (route === "/verify" && request.method === "GET") {
    const token = url.searchParams.get("token") ?? "";
    if (!token || token.length > 160) return htmlResponse(portalMessagePage(env, "Verification link unavailable", "The verification link is invalid or incomplete.", true), 400);
    return htmlResponse(verifyPage(env, token));
  }
  if (route === "/api/verify" && request.method === "POST") return handleVerify(request, env);
  if (route === "/login" && request.method === "GET") {
    const continuation = url.searchParams.get("continue") ?? "";
    let safeContinuation: string | undefined;
    if (continuation) {
      try {
        const target = new URL(continuation);
        const expectedOrigin = (env.APP_BASE_URL ?? url.origin).replace(/\\/$/, "");
        if (target.origin === expectedOrigin && target.pathname === "/authorize") safeContinuation = target.toString();
      } catch {
        safeContinuation = undefined;
      }
    }
    return htmlResponse(loginPage(env, undefined, false, safeContinuation));
  }
  if (route === "/api/login" && request.method === "POST") return handleLoginRequest(request, env);
  if (route === "/login/continue" && request.method === "GET") {
    const token = url.searchParams.get("token") ?? "";
    if (!token || token.length > 160) return htmlResponse(portalMessagePage(env, "Sign-in link unavailable", "The sign-in link is invalid or incomplete.", true), 400);
    return htmlResponse(loginContinuePage(env, token));
  }
  if (route === "/api/login/continue" && request.method === "POST") return handleLoginContinue(request, env);
  if (route === "/dashboard" && request.method === "GET") return handleDashboard(request, env);
  if (route === "/account/export" && request.method === "GET") return handleAccountExport(request, env);
  if (route === "/api/tokens" && request.method === "POST") return handleCreateToken(request, env);
  if (route === "/api/tokens/revoke" && request.method === "POST") return handleRevokeToken(request, env);
  if (route === "/logout" && request.method === "POST") return handleLogout(request, env);

  const portalPaths = new Set([
    "/register", "/api/register", "/verify", "/api/verify", "/login", "/api/login",
    "/login/continue", "/api/login/continue", "/dashboard", "/account/export", "/api/tokens",
    "/api/tokens/revoke", "/logout",
  ]);
  if (portalPaths.has(route)) {
    return new Response("Method not allowed", {
      status: 405,
      headers: { Allow: route.startsWith("/api/") || route === "/logout" ? "POST" : "GET", "Cache-Control": "no-store" },
    });
  }
  return null;
}

export async function cleanupPortalData(env: Env): Promise<void> {
  const now = new Date().toISOString();
  const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const auditCutoff = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM email_action_tokens WHERE expires_at < ? OR consumed_at < ?").bind(now, old),
    env.DB.prepare("DELETE FROM account_sessions WHERE expires_at < ? OR revoked_at < ?").bind(now, old),
    env.DB.prepare("DELETE FROM api_token_usage WHERE usage_date < date('now', '-13 months')"),
    env.DB.prepare("DELETE FROM account_daily_usage WHERE usage_date < date('now', '-13 months')"),
    env.DB.prepare("DELETE FROM account_events WHERE created_at < ?").bind(auditCutoff),
    env.DB.prepare("DELETE FROM google_oauth_transactions WHERE expires_at < ?").bind(now),
  ]);
}
