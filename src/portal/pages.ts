import type { Env } from "../utils/env";
import type { PortalAccount } from "./auth";
import { escapeHtml } from "./security";

type PortalToken = {
  id: string;
  name: string;
  token_prefix: string;
  status: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
  requests_today: number;
  requests_30d: number;
};

function shell(title: string, body: string, env: Env): string {
  const safeTitle = escapeHtml(title);
  const stage = escapeHtml(env.DEPLOYMENT_STAGE ?? "development");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="origin">
<title>${safeTitle} · IndraStra MCP</title>
<style>
:root{color-scheme:light;--ink:#172033;--muted:#5d687a;--blue:#0052D0;--line:#d7dfe9;--bg:#EFEFEF;--card:#fff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif}
main{max-width:760px;margin:36px auto;padding:0 18px}.brand{font-weight:750;color:var(--blue);font-size:1.05rem;text-decoration:none}
header{margin-bottom:20px}header nav{float:right;display:flex;gap:14px}a{color:var(--blue)}h1{font-size:1.8rem;line-height:1.2;margin:22px 0 8px}.muted{color:var(--muted)}.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:24px;margin:18px 0}
label{display:block;font-weight:600;margin:14px 0 6px}input,textarea,select{width:100%;padding:11px 12px;border:1px solid #b8c5d6;border-radius:7px;font:inherit;background:#fff;color:var(--ink)}input[type=checkbox]{width:auto;margin-right:8px}
button,.button{display:inline-block;border:0;border-radius:8px;background:var(--blue);color:#fff;padding:11px 17px;font:inherit;font-weight:650;text-decoration:none;cursor:pointer;margin-top:16px}
button.secondary{background:#e2e9f2;color:#20344f}.message{padding:12px 14px;border-radius:8px;background:#edf3fc;border:1px solid #cbdaf1;margin:12px 0}.error{background:#fff1f0;border-color:#e8b5b0}
table{width:100%;border-collapse:collapse;margin-top:12px}th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:top}code{overflow-wrap:anywhere;background:#edf2f7;padding:3px 5px;border-radius:4px}.token{width:100%;min-height:90px;font-family:ui-monospace,monospace}
footer{border-top:1px solid var(--line);margin-top:30px;padding:16px 0;color:var(--muted);font-size:.9rem}
@media(max-width:600px){main{margin:22px auto}.card{padding:18px}header nav{float:none;margin-top:10px}}
</style>
</head>
<body><main>
<header><a class="brand" href="/">IndraStra MCP</a><nav><a href="/register">Register</a><a href="/login">Sign in</a></nav></header>
${body}
<footer>IndraStra MCP · ${stage} · <a href="https://www.indrastra.com/">IndraStra Global</a></footer>
</main></body></html>`;
}

export function registerPage(env: Env, message?: string, isError = false): string {
  const terms = escapeHtml(env.TERMS_URL ?? "https://www.indrastra.com/p/legal-kit-copyright-indrastra-global.html");
  const privacy = escapeHtml(env.PRIVACY_URL ?? "https://www.indrastra.com/p/privacy-policy.html");
  const emailReady = Boolean(env.CPAAS_API_KEY ?? env.ZEPTOMAIL_API_KEY);
  const notice = [
    !emailReady ? '<div class="message error">Registration is temporarily unavailable while transactional email is being configured.</div>' : "",
    message ? `<div class="message ${isError ? "error" : ""}">${escapeHtml(message)}</div>` : "",
  ].join("");
  const disabled = emailReady ? "" : "disabled";
  return shell("Create an account", `<h1>Create an account</h1><p class="muted">Register for read-only access to IndraStra publications and knowledge resources through MCP.</p><section class="card">${notice}
<form method="post" action="/api/register">
<label for="full_name">Full name</label><input id="full_name" name="full_name" autocomplete="name" maxlength="120" required ${disabled}>
<label for="email">Work email</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" required ${disabled}>
<label for="organization">Organization (optional)</label><input id="organization" name="organization" autocomplete="organization" maxlength="160" ${disabled}>
<label for="purpose">How do you intend to use IndraStra MCP?</label><textarea id="purpose" name="purpose" rows="4" maxlength="1000" required ${disabled}></textarea>
<label><input type="checkbox" name="terms" value="yes" required ${disabled}>I accept the <a href="${terms}" target="_blank" rel="noopener noreferrer">Terms of Service</a> and acknowledge the <a href="${privacy}" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</label>
<button type="submit" ${disabled}>Send verification email</button>
</form></section><p class="muted">Already registered? <a href="/login">Sign in</a>.</p>`, env);
}

export function loginPage(env: Env, message?: string, isError = false): string {
  const emailReady = Boolean(env.CPAAS_API_KEY ?? env.ZEPTOMAIL_API_KEY);
  const notice = [
    !emailReady ? '<div class="message error">Sign-in is temporarily unavailable while transactional email is being configured.</div>' : "",
    message ? `<div class="message ${isError ? "error" : ""}">${escapeHtml(message)}</div>` : "",
  ].join("");
  const disabled = emailReady ? "" : "disabled";
  return shell("Sign in", `<h1>Sign in</h1><p class="muted">We will email you a one-time sign-in link.</p><section class="card">${notice}
<form method="post" action="/api/login">
<label for="email">Work email</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" required ${disabled}>
<button type="submit" ${disabled}>Email me a sign-in link</button>
</form></section><p class="muted">New to IndraStra MCP? <a href="/register">Create an account</a>.</p>`, env);
}

export function verifyPage(env: Env, token: string): string {
  return shell("Verify email", `<h1>Verify your email</h1><p class="muted">Confirm your email address to activate your IndraStra MCP account.</p><section class="card">
<form method="post" action="/api/verify"><input type="hidden" name="token" value="${escapeHtml(token)}"><p>This one-time verification link expires after 30 minutes.</p><button type="submit">Verify email and continue</button></form>
</section>`, env);
}

export function loginContinuePage(env: Env, token: string): string {
  return shell("Continue sign in", `<h1>Continue to your dashboard</h1><p class="muted">Confirm this one-time sign-in request. The link expires after 15 minutes.</p><section class="card">
<form method="post" action="/api/login/continue"><input type="hidden" name="token" value="${escapeHtml(token)}"><button type="submit">Continue to dashboard</button></form>
</section>`, env);
}

export function dashboardPage(env: Env, account: PortalAccount, tokens: PortalToken[], dailyUsage: number, dailyQuota: number): string {
  const rows = tokens.map((token) => `<tr><td><strong>${escapeHtml(token.name)}</strong><br><code>${escapeHtml(token.token_prefix)}…</code></td><td>${escapeHtml(token.status)}</td><td>${escapeHtml(new Date(token.expires_at).toLocaleDateString("en-GB", { timeZone: "UTC" }))}</td><td>${escapeHtml(token.requests_today)} / ${escapeHtml(token.requests_30d)}</td><td>${escapeHtml(token.last_used_at ?? "Never")}</td><td>${token.status === "active" ? `<form method="post" action="/api/tokens/revoke"><input type="hidden" name="token_id" value="${escapeHtml(token.id)}"><button class="secondary" type="submit">Revoke</button></form>` : "—"}</td></tr>`).join("");
  const organization = account.organization ? `<p><strong>Organization:</strong> ${escapeHtml(account.organization)}</p>` : "";
  return shell("Dashboard", `<h1>Account dashboard</h1><section class="card">
<p><strong>${escapeHtml(account.full_name)}</strong></p><p>${escapeHtml(account.email)}</p>${organization}<p><strong>Account tier:</strong> ${escapeHtml(account.tier)}</p><p class="muted">API requests are limited by token tier. Account-wide daily usage: ${dailyUsage.toLocaleString()} / ${dailyQuota.toLocaleString()} requests. Per-token rate limits: Community 120/min, Institutional 600/min, Partner 1,200/min. Daily quotas reset at 00:00 UTC.</p>
</section><section class="card"><h2>API tokens</h2><p class="muted">Token values are shown only once when created. Store them securely. Revoked tokens cannot be restored.</p>
<table><thead><tr><th>Token</th><th>Status</th><th>Expires (UTC)</th><th>Today / 30 days</th><th>Last used</th><th>Action</th></tr></thead><tbody>${rows || "<tr><td colspan='6'>No API tokens have been created.</td></tr>"}</tbody></table>
<form method="post" action="/api/tokens"><label for="name">New token name</label><input id="name" name="name" maxlength="80" value="Default" required><label for="expiry_days">Token validity</label><select id="expiry_days" name="expiry_days"><option value="30">30 days</option><option value="90">90 days</option><option value="180">180 days</option><option value="365" selected>1 year (default)</option>${account.tier !== "community" ? '<option value="730">2 years</option>' : ""}</select><p class="muted">Community tokens: maximum 1 year. Institutional and Partner tokens: maximum 2 years. To renew, create a replacement token and update your integration before revoking the old token.</p><button type="submit">Create API token</button></form>
</section><a class="button secondary" href="/account/export">Export account data</a><form method="post" action="/logout"><button class="secondary" type="submit">Sign out</button></form>`, env);
}

export function tokenCreatedPage(env: Env, rawToken: string): string {
  return shell("API token created", `<h1>API token created</h1><div class="message">Copy this token now. It will not be displayed again.</div><section class="card">
<label for="token">Your API token</label><textarea class="token" id="token" readonly>${escapeHtml(rawToken)}</textarea><p class="muted">Use it as an HTTP Bearer token when connecting to the MCP endpoint. Check the expiry date in your dashboard and create a replacement before it expires. Never commit it to source control or share it in public issues.</p><a class="button" href="/dashboard">Return to dashboard</a>
</section>`, env);
}

export function portalMessagePage(env: Env, title: string, message: string, isError = false): string {
  return shell(title, `<h1>${escapeHtml(title)}</h1><section class="card"><div class="message ${isError ? "error" : ""}">${escapeHtml(message)}</div><p><a href="/login">Sign in</a> · <a href="/register">Register</a></p></section>`, env);
}
