import type { Env } from "../utils/env";
import { bearerToken, randomToken, readCookie, sha256 } from "./security";

const SESSION_COOKIE = "__Host-indrastra_mcp_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export type PortalAccount = {
  id: string;
  email: string;
  full_name: string;
  organization: string | null;
  status: string;
  tier: "community" | "institutional" | "partner";
};

export type AuthenticatedApiToken = {
  id: string;
  account_id: string;
  tier: "community" | "institutional" | "partner";
};

export async function createSession(env: Env, accountId: string): Promise<string> {
  const rawToken = randomToken(32);
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO account_sessions (id, account_id, token_hash, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(crypto.randomUUID(), accountId, await sha256(rawToken), expiresAt, createdAt, createdAt).run();

  return `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; Secure; HttpOnly; SameSite=Lax`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`;
}

export async function getPortalAccount(request: Request, env: Env): Promise<PortalAccount | null> {
  const rawToken = readCookie(request, SESSION_COOKIE);
  if (!rawToken) return null;
  const now = new Date().toISOString();
  const account = await env.DB.prepare(
    `SELECT a.id, a.email, a.full_name, a.organization, a.status, a.tier
     FROM account_sessions s
     JOIN accounts a ON a.id = s.account_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND s.revoked_at IS NULL AND a.status = 'active'
     LIMIT 1`,
  ).bind(await sha256(rawToken), now).first<PortalAccount>();
  if (!account) return null;

  await env.DB.prepare("UPDATE account_sessions SET last_seen_at = ? WHERE token_hash = ?")
    .bind(now, await sha256(rawToken)).run();
  return account;
}

export async function revokeSession(request: Request, env: Env): Promise<void> {
  const rawToken = readCookie(request, SESSION_COOKIE);
  if (!rawToken) return;
  await env.DB.prepare("UPDATE account_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL")
    .bind(new Date().toISOString(), await sha256(rawToken)).run();
}

export async function authenticateApiToken(request: Request, env: Env): Promise<AuthenticatedApiToken | null> {
  const rawToken = bearerToken(request);
  if (!rawToken) return null;
  return env.DB.prepare(
    `SELECT t.id, t.account_id, a.tier
     FROM api_tokens t
     JOIN accounts a ON a.id = t.account_id
     WHERE t.token_hash = ? AND t.status = 'active' AND t.revoked_at IS NULL AND t.expires_at > ? AND a.status = 'active'
     LIMIT 1`,
  )).bind(await sha256(rawToken), new Date().toISOString()).first<AuthenticatedApiToken>();
}

export async function recordApiTokenUsage(
  env: Env,
  tokenId: string,
  accountId: string,
  dailyQuota: number,
): Promise<number | null> {
  const now = new Date().toISOString();
  const day = now.slice(0, 10);
  const quota = Math.max(1, Math.floor(dailyQuota));
  const results = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO account_daily_usage (account_id, usage_date, request_count, last_request_at)
       SELECT ?, ?, 1, ?
       WHERE EXISTS (SELECT 1 FROM api_tokens WHERE id = ? AND status = 'active' AND revoked_at IS NULL AND expires_at > ?)
       ON CONFLICT(account_id, usage_date) DO UPDATE SET
         request_count = account_daily_usage.request_count + 1,
         last_request_at = excluded.last_request_at
       WHERE account_daily_usage.request_count < ?
       RETURNING request_count`,
    ).bind(accountId, day, now, tokenId, now, quota),
    env.DB.prepare(
      "UPDATE api_tokens SET last_used_at = ? WHERE id = ? AND status = 'active' AND revoked_at IS NULL AND expires_at > ? AND changes() > 0",
    ).bind(now, tokenId, now),
    env.DB.prepare(
      `INSERT INTO api_token_usage (token_id, usage_date, request_count, last_request_at)
       SELECT ?, ?, 1, ? WHERE changes() > 0
       ON CONFLICT(token_id, usage_date) DO UPDATE SET
         request_count = request_count + 1,
         last_request_at = excluded.last_request_at`,
    ).bind(tokenId, day, now),
  ]);

  const accountUsage = results[0]?.results?.[0] as { request_count?: number } | undefined;
  if (!accountUsage || typeof accountUsage.request_count !== "number") return null;
  return accountUsage.request_count;
}
