import { brandLogoHtml, brandLogoCss } from "./brand";

export function buildPrivacyPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Privacy Policy — IndraStra MCP</title>
<meta name="description" content="Privacy policy for the IndraStra MCP service, including account information, API access, service operations and data retention.">
<meta name="theme-color" content="#EFEFEF">
<style>
:root{color-scheme:light;--blue:#0052D0;--ink:#101828;--muted:#667085;--line:#dce2eb;--paper:#efefef;--white:#fff}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.7 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
a{color:var(--blue);text-decoration:none}a:hover{text-decoration:underline}.shell{width:min(900px,calc(100% - 40px));margin:0 auto}
header{height:72px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line)}
${brandLogoCss}
header nav{display:flex;gap:20px;font-size:13px;font-weight:650}
main{padding:48px 0 70px}.eyebrow{font-size:11px;text-transform:uppercase;letter-spacing:.14em;color:var(--blue);font-weight:800}
h1{font-size:clamp(2.2rem,5vw,3.3rem);letter-spacing:-.06em;line-height:1.1;margin:12px 0}
.updated{color:var(--muted);font-size:13px;margin-bottom:30px}
article{background:var(--white);border:1px solid var(--line);border-radius:16px;padding:clamp(22px,4vw,42px)}
h2{font-size:19px;letter-spacing:-.03em;margin:30px 0 8px}h2:first-child{margin-top:0}
p,li{color:#344054}ul{padding-left:22px}li{margin:6px 0}
.notice{background:#edf3ff;border-left:3px solid var(--blue);padding:14px 17px;border-radius:7px;color:#344054}
footer{border-top:1px solid var(--line);padding:22px 0 34px;color:var(--muted);font-size:12px;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
@media(max-width:560px){.shell{width:calc(100% - 28px)}header nav{gap:12px}main{padding-top:32px}article{padding:22px 18px}}
</style>
</head>
<body>
<div class="shell">
<header>${brandLogoHtml()}<nav><a href="/">Home</a><a href="/service-status">Service status</a><a href="/trust">Trust center</a></nav></header>
<main>
<div class="eyebrow">Legal · Data protection</div>
<h1>Privacy Policy</h1>
<div class="updated">IndraStra MCP · Effective date: 9 December 2026</div>
<article>
<p>This Privacy Policy explains how IndraStra Global Publishing Solutions Inc. ("IndraStra", "we", "us") handles information when you visit the IndraStra MCP website, create an account, manage API credentials, or use the IndraStra Model Context Protocol (MCP) service.</p>
<div class="notice">IndraStra MCP provides authenticated, read-only discovery and retrieval of indexed publications and related service information. This policy applies to the MCP service and its account portal at <a href="https://mcp.indrastra.com/">mcp.indrastra.com</a>.</div>

<h2>1. Information we handle</h2>
<ul>
<li><strong>Account information:</strong> name, email address, organization (if supplied), account status, access purpose and acceptance of applicable terms.</li>
<li><strong>Authentication and security data:</strong> API-token and session identifiers, cryptographic token hashes, token status, expiry and revocation information. We do not need to store API token values in readable form to authenticate them.</li>
<li><strong>Usage and quota data:</strong> API request counts by account and token, usage dates and last-use timestamps, used to administer service quotas and account dashboards.</li>
<li><strong>Operational and diagnostic data:</strong> service request method, route, response status, duration, protocol version and error information may be recorded in application or infrastructure logs for security, reliability and troubleshooting.</li>
<li><strong>Content submitted in MCP calls:</strong> search terms, article identifiers and other tool arguments are processed to provide the requested result. Do not submit passwords, payment-card details, special-category personal data or other sensitive information as search input.</li>
<li><strong>Publication data:</strong> article metadata and content obtained from configured public feeds and repository sources are indexed to support discovery and retrieval. Returned records may include links to the original source.</li>
</ul>

<h2>2. How we use information</h2>
<p>We use information to operate and secure the service; authenticate accounts and API requests; provide search and article retrieval; enforce rate limits and daily quotas; maintain usage records and service status; send account, verification and service-related emails; investigate abuse, errors and security incidents; and meet applicable legal obligations.</p>

<h2>3. Read-only MCP access</h2>
<p>The production MCP tools provide read-only access to the indexed catalogue and service/harvest status. They do not provide tools to publish, edit or delete content on connected publication sources. API credentials are required for authenticated MCP requests.</p>

<h2>4. Cookies and sessions</h2>
<p>The account portal uses a secure, HttpOnly session cookie to maintain a signed-in session. Session records are stored in the service database using a token hash. The cookie is used for account authentication and is not an advertising cookie.</p>

<h2>5. Service providers and infrastructure</h2>
<p>The service runs on Cloudflare Workers and Cloudflare D1. Cloudflare provides application execution, database and related infrastructure services and may process technical information as part of delivering and securing the service. We also use an email delivery provider to send account verification, sign-in and service-related messages. Information is shared with service providers only as reasonably necessary to operate, secure and support the service, or where required by law.</p>

<h2>6. Logging, security and retention</h2>
<p>We use application and infrastructure logging for operational monitoring, troubleshooting and security. Application events include request method, route, response status, duration and protocol-version information; error events may include diagnostic error details. API usage counters and account activity events are also maintained.</p>
<ul>
<li>Expired or consumed email action tokens and expired or revoked sessions are subject to scheduled cleanup; consumed tokens and revoked sessions are retained for up to 30 days after consumption or revocation, unless an earlier expiry applies.</li>
<li>API usage aggregates are retained for up to 13 months.</li>
<li>Account audit events are retained for up to 365 days.</li>
<li>Account, organization and active credential records are retained while the account remains active or as needed to provide the service, address disputes, enforce terms and meet legal obligations. Revoked or expired API tokens are not valid for authentication.</li>
<li>Infrastructure log retention is governed by the applicable Cloudflare service configuration and retention controls.</li>
</ul>
<p>We apply reasonable technical and organizational measures designed to protect information. No internet service or method of electronic storage can be guaranteed to be completely secure.</p>

<h2>7. Sharing and disclosure</h2>
<p>We do not sell personal information. We do not disclose account information to advertisers for their independent advertising purposes. We may disclose information to infrastructure and email service providers, professional advisers, competent authorities where legally required, or a successor entity in connection with a corporate transaction, subject to appropriate safeguards.</p>

<h2>8. International processing</h2>
<p>IndraStra is a United States corporation with operations and service providers that may process information in multiple countries. Where information is transferred internationally, we take steps intended to apply appropriate safeguards as required by applicable law.</p>

<h2>9. Your choices and requests</h2>
<p>You may manage API tokens through your account dashboard, including revoking credentials. To request access to, correction of, or deletion of account information, or to ask a privacy question, contact us using the details below. We may need to verify your identity and may retain information where permitted or required by law or where necessary to maintain security, resolve disputes or complete legitimate service operations.</p>

<h2>10. Children</h2>
<p>IndraStra MCP is a professional research and publishing service and is not directed to children. We do not knowingly seek to collect personal information from children through the service.</p>

<h2>11. Changes to this policy</h2>
<p>We may update this policy as the service or applicable requirements change. The current version will be published at this URL. The effective date above indicates when this version took effect.</p>

<h2>12. Contact</h2>
<p><strong>IndraStra Global Publishing Solutions Inc.</strong><br>
Privacy enquiries: <a href="mailto:support@indrastra.com">support@indrastra.com</a><br>
Website: <a href="https://indrastra.com/">https://indrastra.com/</a></p>
</article>
</main>
<footer><span>© IndraStra Global Publishing Solutions Inc. · IndraStra MCP</span><span><a href="/">MCP home</a> · <a href="/service-status">Service status</a> · <a href="/trust">Trust center</a></span></footer>
</div>
</body>
</html>`;
}
