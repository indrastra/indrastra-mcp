import { brandLogoHtml, brandLogoCss } from "./brand";

export function buildTrustPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Trust Center — IndraStra MCP</title>
<meta name="description" content="Security, privacy, operational safeguards and responsible vulnerability reporting for IndraStra MCP.">
<meta name="theme-color" content="#EFEFEF">
<style>
:root{color-scheme:light;--blue:#0052D0;--ink:#101828;--muted:#667085;--line:#dce2eb;--paper:#efefef;--white:#fff}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.7 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
a{color:var(--blue);text-decoration:none}a:hover{text-decoration:underline}.shell{width:min(960px,calc(100% - 40px));margin:0 auto}
header{min-height:72px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);gap:18px}
${brandLogoCss}
header nav{display:flex;gap:20px;font-size:13px;font-weight:650;flex-wrap:wrap}
main{padding:48px 0 70px}.eyebrow{font-size:11px;text-transform:uppercase;letter-spacing:.14em;color:var(--blue);font-weight:800}
h1{font-size:clamp(2.2rem,5vw,3.3rem);letter-spacing:-.06em;line-height:1.1;margin:12px 0}
.lead{font-size:17px;color:#475467;max-width:760px}.updated{color:var(--muted);font-size:13px;margin:18px 0 30px}
article{background:var(--white);border:1px solid var(--line);border-radius:16px;padding:clamp(22px,4vw,42px)}
h2{font-size:19px;letter-spacing:-.03em;margin:30px 0 8px}h2:first-child{margin-top:0}
p,li{color:#344054}ul{padding-left:22px}li{margin:6px 0}
.notice{background:#edf3ff;border-left:3px solid var(--blue);padding:14px 17px;border-radius:7px;color:#344054}
footer{border-top:1px solid var(--line);padding:22px 0 34px;color:var(--muted);font-size:12px;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
@media(max-width:560px){.shell{width:calc(100% - 28px)}header nav{gap:12px}main{padding-top:32px}article{padding:22px 18px}}
</style>
</head>
<body><div class="shell">
<header>${brandLogoHtml()}<nav><a href="/">Home</a><a href="/privacy">Privacy</a><a href="/service-status">Service status</a></nav></header>
<main>
<div class="eyebrow">Security · Privacy · Operations</div>
<h1>IndraStra MCP Trust Center</h1>
<p class="lead">An overview of the security measures, data practices and operational safeguards used for IndraStra MCP. This page describes the service as currently operated; it is not a certification or independent audit report.</p>
<div class="updated">Last reviewed: 10 December 2026</div>
<article>
<div class="notice">IndraStra MCP provides authenticated, read-only discovery and retrieval of indexed publications and service information. The original publication source remains authoritative.</div>

<h2>1. Service and infrastructure</h2>
<ul>
<li>The production service runs on Cloudflare Workers with Cloudflare D1 for application data.</li>
<li>Production is served over HTTPS at <a href="https://mcp.indrastra.com/">mcp.indrastra.com</a>.</li>
<li>Staging and production use separate Worker environments and D1 databases.</li>
<li>Public operational information is available on the <a href="/service-status">service-status page</a>.</li>
</ul>

<h2>2. Authentication and access controls</h2>
<ul>
<li>Production MCP requests require a valid IndraStra API bearer token.</li>
<li>API tokens can be managed through the account portal; revoked or expired credentials are not valid for authentication.</li>
<li>Requests are subject to tier-based rate limits and daily usage quotas.</li>
<li>Account access and token-management operations are handled by the service portal.</li>
<li>Do not share API tokens or place them in public repositories, URLs or client-side source code.</li>
</ul>
<p>OAuth 2.1 authorization for MCP clients is not currently available. Clients must support remote Streamable HTTP MCP connections with bearer-token authentication.</p>

<h2>3. Data handling and privacy</h2>
<p>Information handled by the service can include account details, authentication and token metadata, API usage counts, operational diagnostics, MCP tool arguments and publication records retrieved from configured sources. Search terms and tool arguments are processed to provide requested results.</p>
<p>We do not sell personal information. Data categories, purposes, service providers, retention periods and privacy request procedures are described in the <a href="/privacy">Privacy Policy</a>.</p>

<h2>4. Application and retrieval safeguards</h2>
<ul>
<li>The five public MCP tools provide read-only search, record retrieval, latest-record discovery, service status and harvest-status functions.</li>
<li>The retrieval interface does not publish, edit or delete content on connected source platforms.</li>
<li>Source ingestion is managed separately from client retrieval.</li>
<li>Results retain canonical source links where available; source content and metadata quality depend on upstream publishers and repositories.</li>
</ul>

<h2>5. Development and release practices</h2>
<ul>
<li>Changes are maintained in the <a href="https://github.com/indrastra/indrastra-mcp">IndraStra MCP GitHub repository</a>.</li>
<li>Automated CI checks are used as part of the repository's change workflow.</li>
<li>Staging and production deployments are separated; production releases follow an explicit release-approval process.</li>
<li>Production database changes are managed through versioned migrations and deployment preflight checks.</li>
</ul>

<h2>6. Vulnerability reporting</h2>
<p>We encourage responsible reporting of suspected security vulnerabilities affecting IndraStra MCP. Please send a concise description, affected URL or component, potential impact and reproducible steps to <a href="mailto:support@indrastra.com?subject=IndraStra%20MCP%20security%20report">support@indrastra.com</a> with the subject “IndraStra MCP security report”.</p>
<ul>
<li>Do not access, modify, download or disclose data that does not belong to you.</li>
<li>Do not perform denial-of-service testing, social engineering or destructive testing.</li>
<li>Allow us reasonable time to investigate and address a report before public disclosure.</li>
<li>We will review reports and respond where contact details are provided.</li>
</ul>
<p>This is a responsible-reporting contact, not a formal bug-bounty programme or a guarantee of a particular response or remediation timeframe.</p>

<h2>7. Availability, incidents and service limitations</h2>
<p>Operational status and recent ingestion information are published on the <a href="/service-status">service-status page</a>. Service availability and search freshness may be affected by infrastructure events, upstream feed or repository availability, scheduled maintenance and indexing delays. The service-status page is an operational snapshot and does not constitute a service-level agreement.</p>

<h2>8. Certifications and independent assurance</h2>
<p>IndraStra MCP does not currently claim SOC 2, ISO/IEC 27001 or other independent security certification through this Trust Center. No independent penetration-test report or third-party audit report is represented here. This page describes operational practices and is not evidence of formal certification.</p>

<h2>9. Contact</h2>
<p><strong>IndraStra Global Publishing Solutions Inc.</strong><br>
Security and privacy reports: <a href="mailto:support@indrastra.com">support@indrastra.com</a><br>
Website: <a href="https://indrastra.com/">indrastra.com</a></p>
</article>
</main>
<footer><span>© IndraStra Global Publishing Solutions Inc. · IndraStra MCP</span><span><a href="/">MCP home</a> · <a href="/privacy">Privacy policy</a> · <a href="/service-status">Service status</a></span></footer>
</div></body></html>`;
}
