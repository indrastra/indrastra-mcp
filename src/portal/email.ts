import type { Env } from "../utils/env";
import { escapeHtml } from "./security";

export class PortalEmailNotConfiguredError extends Error {
  constructor() {
    super("Transactional email is not configured.");
    this.name = "PortalEmailNotConfiguredError";
  }
}

export class PortalEmailDeliveryError extends Error {
  constructor(
    readonly status: number,
    readonly providerCode: string | null = null,
    readonly providerMessage: string | null = null,
  ) {
    super(`Transactional email provider returned HTTP ${status}.`);
    this.name = "PortalEmailDeliveryError";
  }
}

function safeProviderDetail(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  return value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/(?:Zoho-enczapikey|Bearer)\s+\S+/gi, "[credential]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[redacted]")
    .slice(0, 240);
}

function providerErrorDetails(body: string): { code: string | null; message: string | null } {
  try {
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== "object") return { code: null, message: null };
    const record = parsed as Record<string, unknown>;
    // Zoho CPaaS commonly nests provider diagnostics under data; retain top-level fallbacks.
    const data = record.data && typeof record.data === "object"
      ? record.data as Record<string, unknown>
      : {};
    const nested = record.error && typeof record.error === "object"
      ? record.error as Record<string, unknown>
      : {};
    const dataError = data.error && typeof data.error === "object"
      ? data.error as Record<string, unknown>
      : {};
    const code = [
      record.code, record.error_code,
      data.code, data.error_code,
      nested.code, nested.error_code,
      dataError.code, dataError.error_code,
    ].find((item): item is string | number => typeof item === "string" || typeof item === "number");
    const message = [
      data.message, data.error_message,
      dataError.message, dataError.error_message,
      nested.message, nested.error_message,
      record.error_message, record.details, record.message,
    ].find((item): item is string => typeof item === "string");
    return {
      code: code === undefined ? null : String(code).slice(0, 80),
      message: safeProviderDetail(message) ?? safeProviderDetail(body),
    };
  } catch {
    return { code: null, message: safeProviderDetail(body) };
  }
}

export async function sendPortalEmail(
  env: Env,
  recipient: string,
  subject: string,
  htmlbody: string,
  textbody: string,
): Promise<void> {
  // Email-provider delivery is retained only for the legacy staging flow.
  // Production authentication and account operations must never call Zoho.
  if (env.DEPLOYMENT_STAGE === "production") throw new PortalEmailNotConfiguredError();
  const apiKey = env.CPAAS_API_KEY ?? env.ZEPTOMAIL_API_KEY;
  if (!apiKey) throw new PortalEmailNotConfiguredError();

  const apiUrl = new URL(env.CPAAS_API_URL ?? "https://cpaas.zoho.com/v1.1/email");
  const allowedHosts = new Set(["cpaas.zoho.com"]);
  if (apiUrl.protocol !== "https:" || !allowedHosts.has(apiUrl.hostname) ||
      apiUrl.pathname !== "/v1.1/email" || apiUrl.search || apiUrl.hash || apiUrl.port || apiUrl.username || apiUrl.password) {
    throw new Error("Invalid Zoho cPaaS API endpoint configuration.");
  }

  // Zoho CPaaS idempotency keys make transient retries safe from duplicate messages.
  const idempotencyKey = crypto.randomUUID();
  const body = JSON.stringify({
    from: {
      address: env.CPAAS_FROM_EMAIL ?? "mcp@indrastra.com",
      name: env.CPAAS_FROM_NAME ?? "IndraStra MCP",
    },
    to: [{ email_address: { address: recipient } }],
    subject,
    htmlbody,
    textbody,
    idempotency_key: idempotencyKey,
  });
  const transientStatuses = new Set([408, 429, 500, 502, 503, 504]);

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(apiUrl.toString(), {
        method: "POST",
        redirect: "manual",
        headers: {
          Authorization: `Zoho-enczapikey ${apiKey}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });

      if ((response.status >= 300 && response.status < 400) || response.redirected) {
        await response.body?.cancel();
        throw new PortalEmailDeliveryError(response.status);
      }
      if (response.ok) {
        // The provider has accepted the message. Body cleanup is best-effort;
        // a stream cancellation failure must not cause a duplicate retry.
        try {
          await response.body?.cancel();
        } catch {
          // Ignore cleanup failure after successful delivery.
        }
        return;
      }

      // Reading the response body can fail independently of fetch(). Keep it
      // inside the retry boundary and reuse the same idempotency key and body.
      const errorBody = await response.text();
      if (/TM_7001|Duplicate idempotency key/i.test(errorBody)) return;
      const providerError = providerErrorDetails(errorBody);
      if (!transientStatuses.has(response.status)) {
        throw new PortalEmailDeliveryError(response.status, providerError.code, providerError.message);
      }
      if (attempt === 2) {
        throw new PortalEmailDeliveryError(response.status, providerError.code, providerError.message);
      }
    } catch (error) {
      if (error instanceof PortalEmailDeliveryError) throw error;
      if (attempt === 2) {
        throw new Error("Transactional email provider request failed after retries.");
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }
}

export function verificationEmail(baseUrl: string, token: string): { html: string; text: string } {
  const link = `${baseUrl.replace(/\/$/, "")}/verify?token=${encodeURIComponent(token)}`;
  const safeLink = escapeHtml(link);
  return {
    html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172033"><h2>Verify your IndraStra MCP account</h2><p>Confirm your email address to activate your account.</p><p><a href="${safeLink}" style="display:inline-block;background:#0052D0;color:#fff;padding:12px 18px;text-decoration:none;border-radius:6px">Verify email address</a></p><p>This link expires in 30 minutes and can be used once.</p><p>If you did not request this account, you can ignore this email.</p><p>IndraStra MCP</p></div>`,
    text: `Verify your IndraStra MCP account: ${link}\n\nThis link expires in 30 minutes and can be used once. If you did not request this account, ignore this email.`,
  };
}

export function loginEmail(baseUrl: string, token: string): { html: string; text: string } {
  const link = `${baseUrl.replace(/\/$/, "")}/login/continue?token=${encodeURIComponent(token)}`;
  const safeLink = escapeHtml(link);
  return {
    html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172033"><h2>Sign in to IndraStra MCP</h2><p>Use the secure link below to sign in.</p><p><a href="${safeLink}" style="display:inline-block;background:#0052D0;color:#fff;padding:12px 18px;text-decoration:none;border-radius:6px">Continue to dashboard</a></p><p>This link expires in 15 minutes and can be used once. If you did not request it, ignore this email.</p><p>IndraStra MCP</p></div>`,
    text: `Sign in to IndraStra MCP: ${link}\n\nThis link expires in 15 minutes and can be used once. If you did not request it, ignore this email.`,
  };
}

export function tokenCreatedEmail(
  baseUrl: string,
  accountName: string,
  tokenName: string,
  tokenPrefix: string,
): { html: string; text: string } {
  const dashboard = `${baseUrl.replace(/\/$/, "")}/dashboard`;
  const safeName = escapeHtml(accountName);
  const safeTokenName = escapeHtml(tokenName);
  const safePrefix = escapeHtml(tokenPrefix);
  const safeDashboard = escapeHtml(dashboard);
  return {
    html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172033"><h2>New IndraStra MCP API token</h2><p>Hello ${safeName}, an API token named <strong>${safeTokenName}</strong> was created for your account.</p><p>Token identifier: <code>${safePrefix}…</code></p><p>The token value is not included in this notification. If you did not create it, sign in and revoke it immediately.</p><p><a href="${safeDashboard}">Open account dashboard</a></p></div>`,
    text: `A new IndraStra MCP API token named "${tokenName}" was created. Identifier: ${tokenPrefix}… If you did not create it, sign in and revoke it immediately. Dashboard: ${dashboard}`,
  };
}

export function tokenRevokedEmail(
  baseUrl: string,
  accountName: string,
  tokenName: string,
  tokenPrefix: string,
): { html: string; text: string } {
  const dashboard = `${baseUrl.replace(/\/$/, "")}/dashboard`;
  const safeDashboard = escapeHtml(dashboard);
  return {
    html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172033"><h2>IndraStra MCP API token revoked</h2><p>Hello ${escapeHtml(accountName)}, the token <strong>${escapeHtml(tokenName)}</strong> (${escapeHtml(tokenPrefix)}…) was revoked.</p><p>Requests using this token will no longer be accepted.</p><p><a href="${safeDashboard}">Open account dashboard</a></p></div>`,
    text: `The IndraStra MCP API token "${tokenName}" (${tokenPrefix}…) was revoked. Requests using it will no longer be accepted. Dashboard: ${dashboard}`,
  };
}

export function quotaAlertEmail(
  baseUrl: string,
  accountName: string,
  used: number,
  quota: number,
): { html: string; text: string } {
  const dashboard = `${baseUrl.replace(/\/$/, "")}/dashboard`;
  const safeDashboard = escapeHtml(dashboard);
  return {
    html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172033"><h2>IndraStra MCP daily quota notice</h2><p>Hello ${escapeHtml(accountName)}, your account has used ${used.toLocaleString("en-US")} of ${quota.toLocaleString("en-US")} daily API requests.</p><p>The account quota resets at 00:00 UTC. <a href="${safeDashboard}">View usage</a>.</p></div>`,
    text: `Your IndraStra MCP account has used ${used.toLocaleString("en-US")} of ${quota.toLocaleString("en-US")} daily API requests. The account quota resets at 00:00 UTC. Dashboard: ${dashboard}`,
  };
}

export function securityNotificationEmail(
  baseUrl: string,
  accountName: string,
  event: string,
): { html: string; text: string } {
  const dashboard = `${baseUrl.replace(/\/$/, "")}/dashboard`;
  const safeDashboard = escapeHtml(dashboard);
  return {
    html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172033"><h2>IndraStra MCP account security notice</h2><p>Hello ${escapeHtml(accountName)}, ${escapeHtml(event)}</p><p>If you do not recognize this activity, sign in and review your API tokens.</p><p><a href="${safeDashboard}">Open account dashboard</a></p></div>`,
    text: `IndraStra MCP security notice: ${event} If you do not recognize this activity, sign in and review your API tokens. Dashboard: ${dashboard}`,
  };
}

export function accountActivatedEmail(baseUrl: string, accountName: string): { html: string; text: string } {
  const dashboard = `${baseUrl.replace(/\/$/, "")}/dashboard`;
  const safeDashboard = escapeHtml(dashboard);
  return {
    html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172033"><h2>Your IndraStra MCP account is active</h2><p>Hello ${escapeHtml(accountName)}, your email address has been verified and your account is now active.</p><p>You can sign in to create and manage API tokens.</p><p><a href="${safeDashboard}">Open account dashboard</a></p></div>`,
    text: `Your IndraStra MCP account is active. Your email address has been verified. Dashboard: ${dashboard}`,
  };
}
