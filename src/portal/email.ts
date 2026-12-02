import type { Env } from "../utils/env";
import { escapeHtml } from "./security";

export class PortalEmailNotConfiguredError extends Error {
  constructor() {
    super("Transactional email is not configured.");
    this.name = "PortalEmailNotConfiguredError";
  }
}

export class PortalEmailDeliveryError extends Error {
  constructor(readonly status: number) {
    super(`Transactional email provider returned HTTP ${status}.`);
    this.name = "PortalEmailDeliveryError";
  }
}

export async function sendPortalEmail(
  env: Env,
  recipient: string,
  subject: string,
  htmlbody: string,
  textbody: string,
): Promise<void> {
  if (!env.ZEPTOMAIL_API_KEY) throw new PortalEmailNotConfiguredError();

  const response = await fetch("https://cpaas.zoho.com/v1.1/email", {
    method: "POST",
    headers: {
      Authorization: `Zoho-enczapikey ${env.ZEPTOMAIL_API_KEY}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: {
        address: env.ZEPTOMAIL_FROM_EMAIL ?? "mcp@indrastra.com",
        name: env.ZEPTOMAIL_FROM_NAME ?? "IndraStra MCP",
      },
      to: [{ email_address: { address: recipient } }],
      subject,
      htmlbody,
      textbody,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    await response.body?.cancel();
    throw new PortalEmailDeliveryError(response.status);
  }

  // Do not retain provider response bodies or recipient addresses in application logs.
  await response.body?.cancel();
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
