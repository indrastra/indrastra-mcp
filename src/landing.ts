export type LandingSource = {
  source_id: string;
  name: string;
  source_type: string;
  enabled: number;
  harvest_interval_hours: number;
  content_type: string;
  last_success_at: string | null;
};

import { brandLogoHtml } from "./brand";

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char] ?? char));
}

function sourceLabel(type: string): string {
  if (type === "atom") return "Atom";
  if (type === "rss") return "RSS";
  if (type === "oai-pmh") return "OAI-PMH";
  return type;
}

function formatDate(value: string | null): string {
  if (!value) return "No successful harvest recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return escapeHtml(value);
  return date.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");
}

function sourceIcon(type: string): string {
  if (type === "oai-pmh") return "OAI";
  if (type === "atom") return "ATOM";
  if (type === "rss") return "RSS";
  return "FEED";
}

export function buildLandingPage(stage: string, sources: LandingSource[], emailReady = true): string {
  const enabledCount = sources.filter((source) => Boolean(source.enabled)).length;
  const sourceRows = sources.map((source) => `
    <tr>
      <td><strong>${escapeHtml(source.name)}</strong><span class="table-sub">${escapeHtml(source.source_id)}</span></td>
      <td><span class="protocol">${escapeHtml(sourceLabel(source.source_type))}</span></td>
      <td>${escapeHtml(source.content_type)}</td>
      <td><span class="state ${source.enabled ? "on" : "off"}"><i></i>${source.enabled ? "Enabled" : "Disabled"}</span></td>
      <td>${source.enabled ? `Every ${escapeHtml(source.harvest_interval_hours)} hours` : "Paused"}</td>
      <td class="date-cell">${formatDate(source.last_success_at)}</td>
    </tr>`).join("");
  const safeStage = escapeHtml(stage || "development");
  const stageLabel = safeStage.toLowerCase() === "production" ? "Production" : safeStage.toLowerCase() === "staging" ? "Staging environment" : safeStage;
  const remoteMcpEndpoint = safeStage.toLowerCase() === "production"
    ? "https://mcp.indrastra.com/mcp"
    : "https://indrastra-mcp-staging.indrastra1.workers.dev/mcp";
  const accessCopy = emailReady
    ? "Create an IndraStra MCP account, sign in, and manage API tokens from your dashboard. MCP requests require a valid bearer token."
    : "Account registration and sign-in are temporarily unavailable while transactional email configuration is completed.";
  const tools = [
    ["server_status", "Service and source registry", "Check service availability, index readiness and configured publication sources."],
    ["search_indrastra", "Publication discovery", "Search the indexed catalogue by keywords, abstracts, content and categories."],
    ["get_article", "Full-record retrieval", "Retrieve a publication by its canonical URL or internal record identifier."],
    ["get_latest_articles", "Latest publications", "Discover recent indexed records with available bibliographic metadata."],
    ["get_harvest_status", "Ingestion transparency", "Inspect recent harvest runs, source checkpoints and synchronization status."],
  ];
  const toolCards = tools.map(([name, title, description], index) => `
    <article class="tool-card">
      <div class="tool-top"><span class="tool-number">0${index + 1}</span><span class="tool-kind">READ-ONLY TOOL</span></div>
      <code>${name}</code>
      <h3>${title}</h3>
      <p>${description}</p>
    </article>`).join("");
  const sourceCards = sources.map((source) => `
    <div class="source-chip">
      <span class="source-mark">${sourceIcon(source.source_type)}</span>
      <span><strong>${escapeHtml(source.name)}</strong><small>${escapeHtml(sourceLabel(source.source_type))} · ${source.enabled ? "Active" : "Disabled"}</small></span>
    </div>`).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>IndraStra MCP — Knowledge infrastructure for AI</title>
<meta name="description" content="Discover and retrieve IndraStra publications through a source-traceable, read-only Model Context Protocol service for AI assistants and research workflows.">
<meta name="theme-color" content="#EFEFEF">
<meta property="og:title" content="IndraStra MCP — Knowledge infrastructure for AI">
<meta property="og:description" content="A structured, source-traceable knowledge access layer for compatible AI clients.">
<meta property="og:type" content="website">
<style>
:root{color-scheme:light;--blue:#0052D0;--blue2:#0b66ee;--ink:#101828;--muted:#667085;--line:#dce2eb;--paper:#efefef;--white:#fff;--navy:#07152c;--green:#16845b;--shadow:0 18px 55px rgba(16,24,40,.08)}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.65 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--blue);text-decoration:none}a:hover{text-decoration:underline}.shell{width:min(1160px,calc(100% - 48px));margin:0 auto}
.topbar{height:76px;display:flex;align-items:center;justify-content:space-between;gap:24px;border-bottom:1px solid rgba(16,24,40,.09)}
.brand-lockup{display:flex;align-items:center;gap:12px;min-width:0}.brand{display:inline-flex;align-items:center;color:var(--ink);text-decoration:none}.brand img{width:178px;height:auto;display:block}.brand-tagline{font-size:12px;color:var(--muted);font-weight:600;letter-spacing:.08em;text-transform:uppercase;border-left:1px solid var(--line);padding-left:13px}
.nav{display:flex;align-items:center;gap:24px}.nav a{font-size:13px;color:#475467;font-weight:600}.nav .nav-cta{background:var(--blue);color:white;border-radius:9px;padding:10px 15px}
.hero{position:relative;overflow:hidden;background:var(--navy);color:white;border-radius:22px;margin:34px auto 24px;padding:66px 64px 58px;box-shadow:var(--shadow)}
.hero:before,.hero:after{content:"";position:absolute;border:1px solid rgba(113,169,255,.17);border-radius:50%;pointer-events:none}.hero:before{width:510px;height:510px;right:-95px;top:-245px}.hero:after{width:360px;height:360px;right:-20px;top:-170px}
.hero-grid{position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,1.35fr) minmax(260px,.65fr);gap:48px;align-items:center}
.eyebrow{display:inline-flex;align-items:center;gap:9px;color:#a9c9ff;text-transform:uppercase;font-size:11px;font-weight:800;letter-spacing:.14em}.pulse{width:7px;height:7px;border-radius:50%;background:#5ee0aa;box-shadow:0 0 0 5px rgba(94,224,170,.12)}
.hero h1{font-size:clamp(2.55rem,5vw,4.5rem);line-height:1.03;letter-spacing:-.065em;max-width:720px;margin:20px 0 20px}.hero h1 em{font-style:normal;color:#80b1ff}.hero-copy{max-width:650px;color:#c2cee0;font-size:17px;line-height:1.75;margin:0 0 27px}
.actions{display:flex;gap:11px;flex-wrap:wrap}.button{display:inline-flex;align-items:center;justify-content:center;gap:9px;padding:12px 17px;border-radius:9px;font-weight:700;font-size:13px;transition:transform .15s,background .15s}.button:hover{text-decoration:none;transform:translateY(-1px)}.button-primary{background:var(--blue);color:white}.button-primary:hover{background:#1767e8}.button-light{background:rgba(255,255,255,.09);color:white;border:1px solid rgba(255,255,255,.2)}.button-outline{background:white;color:var(--ink);border:1px solid var(--line)}
.hero-panel{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.055);border-radius:15px;padding:21px;backdrop-filter:blur(8px)}.panel-label{font-size:10px;letter-spacing:.14em;color:#91a6c3;font-weight:800;text-transform:uppercase}.endpoint{font:12px/1.7 ui-monospace,SFMono-Regular,Menlo,monospace;color:#e7efff;overflow-wrap:anywhere;margin:11px 0 17px}.panel-line{height:1px;background:rgba(255,255,255,.13);margin:15px 0}.panel-foot{display:flex;justify-content:space-between;gap:10px;color:#b6c5da;font-size:11px}.panel-foot strong{color:#fff;font-weight:650}
.stage-note{display:flex;align-items:center;gap:9px;margin:0 0 27px;color:#aebdd2;font-size:12px}.stage-badge{border:1px solid rgba(128,177,255,.38);background:rgba(0,82,208,.2);color:#b9d2ff;border-radius:99px;padding:3px 9px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase}
.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--line);border:1px solid var(--line);border-radius:14px;overflow:hidden;margin:24px 0 70px}.metric{background:#fff;padding:19px 22px}.metric strong{display:block;font-size:21px;letter-spacing:-.04em}.metric span{color:var(--muted);font-size:12px}
.section{margin:0 0 70px}.section-head{display:flex;justify-content:space-between;align-items:end;gap:24px;margin-bottom:22px}.kicker{color:var(--blue);font-size:10px;letter-spacing:.15em;font-weight:850;text-transform:uppercase}.section h2{font-size:clamp(1.65rem,3vw,2.35rem);letter-spacing:-.05em;line-height:1.15;margin:8px 0}.section-intro{max-width:620px;color:var(--muted);margin:0}.feature-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:13px}.feature{background:white;border:1px solid var(--line);border-radius:13px;padding:21px;min-height:190px}.feature-icon{width:36px;height:36px;display:grid;place-items:center;border-radius:10px;background:#eaf1ff;color:var(--blue);font-size:17px;font-weight:800}.feature h3{font-size:15px;margin:15px 0 6px;letter-spacing:-.02em}.feature p{font-size:12px;color:var(--muted);margin:0;line-height:1.65}
.tool-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:13px}.tool-card{background:white;border:1px solid var(--line);border-radius:13px;padding:20px}.tool-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}.tool-number{font-size:11px;color:var(--blue);font-weight:850}.tool-kind{font-size:9px;letter-spacing:.12em;color:#8590a2;font-weight:800}.tool-card code{font-size:12px;color:var(--blue);font-weight:750;background:#edf3ff;padding:5px 7px;border-radius:5px}.tool-card h3{font-size:14px;margin:13px 0 5px}.tool-card p{font-size:12px;color:var(--muted);margin:0}
.split{display:grid;grid-template-columns:1fr 1fr;gap:16px}.surface{background:white;border:1px solid var(--line);border-radius:15px;padding:25px}.surface h3{font-size:16px;margin:0 0 7px}.surface>p{color:var(--muted);font-size:13px;margin:0 0 18px}.codebox{background:#0b172a;color:#dbe8fb;border-radius:10px;padding:16px;font:11px/1.8 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere}.codebox .dim{color:#8fa5c5}.source-list{display:grid;grid-template-columns:1fr 1fr;gap:9px}.source-chip{display:flex;align-items:center;gap:10px;border:1px solid var(--line);border-radius:10px;padding:11px}.source-mark{display:grid;place-items:center;min-width:38px;height:34px;border-radius:7px;background:#edf3ff;color:var(--blue);font-size:9px;font-weight:850}.source-chip strong{display:block;font-size:11px}.source-chip small{display:block;color:var(--muted);font-size:10px;margin-top:2px}
.table-wrap{overflow-x:auto;background:white;border:1px solid var(--line);border-radius:13px}table{border-collapse:collapse;width:100%;font-size:12px;min-width:760px}th,td{text-align:left;padding:14px 15px;border-bottom:1px solid #edf0f4;vertical-align:top}th{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#667085;background:#f8fafc}tbody tr:last-child td{border-bottom:0}.table-sub{display:block;color:#98a2b3;font:10px ui-monospace,monospace;margin-top:3px}.protocol{font-size:10px;font-weight:750;color:#344054;background:#f2f4f7;padding:4px 7px;border-radius:5px}.state{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700}.state i{width:6px;height:6px;border-radius:50%;background:#98a2b3}.state.on{color:var(--green)}.state.on i{background:#1caa73}.state.off{color:#8a5360}.date-cell{color:#667085;font-size:11px;white-space:nowrap}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.step{border-top:2px solid var(--blue);padding:15px 15px 0}.step b{display:block;font-size:12px;margin-bottom:5px}.step p{margin:0;color:var(--muted);font-size:12px}
.access{background:#e6edfa;border:1px solid #cfdbf0;border-radius:16px;padding:29px;display:grid;grid-template-columns:1fr auto;gap:25px;align-items:center}.access h2{font-size:23px;letter-spacing:-.04em;margin:7px 0}.access p{color:#52627b;font-size:13px;margin:0;max-width:650px}.access-actions{display:flex;gap:9px;flex-wrap:wrap}
.footer{border-top:1px solid #d4dbe5;padding:26px 0 38px;display:flex;justify-content:space-between;gap:24px;color:#667085;font-size:11px}.footer-links{display:flex;gap:17px;flex-wrap:wrap}.footer a{color:#475467}
.copy{border:0;background:rgba(255,255,255,.12);color:white;border-radius:7px;padding:7px 10px;font:700 10px system-ui;cursor:pointer}.copy:hover{background:rgba(255,255,255,.2)}
@media(max-width:900px){.hero{padding:48px 36px}.hero-grid{grid-template-columns:1fr;gap:28px}.hero-panel{max-width:520px}.feature-grid{grid-template-columns:repeat(2,1fr)}.tool-grid{grid-template-columns:repeat(2,1fr)}}
@media(max-width:620px){.shell{width:min(100% - 28px,1160px)}.topbar{height:64px}.brand img{width:145px}.brand-tagline{display:none}.nav{gap:12px}.nav a:not(.nav-cta){display:none}.hero{margin-top:18px;padding:35px 22px 26px;border-radius:16px}.hero h1{font-size:2.6rem}.hero-copy{font-size:14px}.hero-panel{padding:16px}.metrics{margin-bottom:52px}.metric{padding:14px 12px}.metric strong{font-size:17px}.metric span{font-size:10px}.section{margin-bottom:52px}.section-head{display:block}.feature-grid,.tool-grid,.split,.steps{grid-template-columns:1fr}.feature{min-height:auto}.surface{padding:18px}.source-list{grid-template-columns:1fr}.access{grid-template-columns:1fr;padding:22px}.footer{display:block}.footer-links{margin-top:12px}}
</style>
</head>
<body>
<div class="shell">
  <nav class="topbar" aria-label="Main navigation">
    <div class="brand-lockup">${brandLogoHtml()}<span class="brand-tagline">Knowledge access layer</span></div>
    <div class="nav"><a href="#capabilities">Capabilities</a><a href="#tools">MCP tools</a><a href="#sources">Sources</a><a href="/service-status">Service status</a><a href="/trust">Trust center</a><a class="nav-cta" href="/register">Get access</a></div>
  </nav>

  <header class="hero">
    <div class="hero-grid">
      <div>
        <div class="eyebrow"><i class="pulse"></i> Structured knowledge · AI-ready retrieval</div>
        <div class="stage-note"><span class="stage-badge">${stageLabel}</span><span>IndraStra Global publishing infrastructure</span></div>
        <h1>Knowledge, connected to <em>intelligence.</em></h1>
        <p class="hero-copy">A source-traceable knowledge access layer for AI assistants and research workflows. Discover, search and retrieve IndraStra publications through the Model Context Protocol — with original source links and available bibliographic metadata.</p>
        <div class="actions">
          <a class="button button-primary" href="/register">Create an account <span aria-hidden="true">↗</span></a>
          <a class="button button-light" href="https://github.com/indrastra/indrastra-mcp">Explore on GitHub</a>
          <a class="button button-light" href="/service-status">Operational status</a>
        </div>
      </div>
      <aside class="hero-panel">
        <div class="panel-label">Remote MCP endpoint</div>
        <div class="endpoint">${remoteMcpEndpoint}</div>
        <button class="copy" type="button" data-copy="${remoteMcpEndpoint}">Copy endpoint</button>
        <div class="panel-line"></div>
        <div class="panel-foot"><span>Transport</span><strong>Streamable HTTP</strong></div>
        <div class="panel-foot"><span>Access</span><strong>Bearer token required</strong></div>
        <div class="panel-foot"><span>Service model</span><strong>Read-only retrieval</strong></div>
      </aside>
    </div>
  </header>

  <div class="metrics" aria-label="Service overview">
    <div class="metric"><strong> ${sources.length} </strong><span>Registered source${sources.length === 1 ? "" : "s"}</span></div>
    <div class="metric"><strong>${enabledCount}</strong><span>Enabled ingestion source${enabledCount === 1 ? "" : "s"}</span></div>
    <div class="metric"><strong>5</strong><span>Available MCP tools</span></div>
  </div>

  <section class="section" id="capabilities">
    <div class="section-head"><div><div class="kicker">Built for trustworthy retrieval</div><h2>Knowledge access, not a black box.</h2></div><p class="section-intro">IndraStra MCP connects AI clients to a structured publication catalogue while keeping the original source and available metadata attached to retrieved records.</p></div>
    <div class="feature-grid">
      <article class="feature"><div class="feature-icon">⌕</div><h3>Discover and search</h3><p>Search indexed publications across titles, abstracts, content and categories using a full-text retrieval index.</p></article>
      <article class="feature"><div class="feature-icon">↗</div><h3>Source traceability</h3><p>Return canonical source URLs and available author, date, abstract and category metadata.</p></article>
      <article class="feature"><div class="feature-icon">⟳</div><h3>Multi-source ingestion</h3><p>Registered feeds and repositories are synchronized through source-specific adapters and checkpoints.</p></article>
      <article class="feature"><div class="feature-icon">⌑</div><h3>Read-only by design</h3><p>The retrieval interface does not publish, edit or delete content on connected source platforms.</p></article>
    </div>
  </section>

  <section class="section" id="tools">
    <div class="section-head"><div><div class="kicker">Model Context Protocol</div><h2>Five focused tools. One knowledge layer.</h2></div><p class="section-intro">Connect a compatible MCP client and invoke these tools from your research or agent workflow.</p></div>
    <div class="tool-grid">${toolCards}</div>
  </section>

  <section class="section" id="sources">
    <div class="section-head"><div><div class="kicker">Connected knowledge sources</div><h2>Built around source provenance.</h2></div><p class="section-intro">The live registry below reflects the sources configured for this deployment. Only enabled sources are scheduled for ingestion.</p></div>
    <div class="split">
      <div class="surface"><h3>Registered source connectors</h3><p>Current source registry snapshot.</p><div class="source-list">${sourceCards || "<p>No source registry records are currently available.</p>"}</div></div>
      <div class="surface"><h3>Designed for publishing infrastructure</h3><p>Current ingestion architecture supports structured feed and repository adapters.</p><div class="codebox"><span class="dim">SOURCE CONNECTORS</span><br>Atom / RSS feeds<br>OAI-PMH repositories<br>MediaWiki page enrichment<br><br><span class="dim">RETRIEVAL PIPELINE</span><br>Source registry → D1 catalogue<br>→ Full-text index → MCP tools</div></div>
    </div>
    <div class="table-wrap" style="margin-top:14px"><table><thead><tr><th>Source</th><th>Adapter</th><th>Content</th><th>State</th><th>Refresh interval</th><th>Last successful harvest</th></tr></thead><tbody>${sourceRows || "<tr><td colspan='6'>Source registry information is temporarily unavailable.</td></tr>"}</tbody></table></div>
  </section>

  <section class="section">
    <div class="section-head"><div><div class="kicker">Connect in three steps</div><h2>Start with your MCP client.</h2></div></div>
    <div class="steps">
      <div class="step"><b>01 · Create your account</b><p>Register or sign in to the IndraStra MCP portal and create an API token.</p></div>
      <div class="step"><b>02 · Configure the endpoint</b><p>Add the remote Streamable HTTP endpoint to an MCP client that supports bearer-token authentication.</p></div>
      <div class="step"><b>03 · Discover the tools</b><p>Authenticate, list available tools and begin searching the indexed IndraStra catalogue.</p></div>
    </div>
  </section>

  <section class="section">
    <div class="split">
      <div class="surface"><h3>Authentication and account controls</h3><p>${accessCopy}</p><div class="codebox">Authorization: Bearer &lt;YOUR_API_TOKEN&gt;<br><br><span class="dim">Keep API tokens private. Do not place them in public code, browser URLs or shared prompts.</span></div><p style="margin-top:14px"><a href="/login">Sign in</a> · <a href="/register">Create account</a> · <a href="/dashboard">Account dashboard</a></p></div>
      <div class="surface"><h3>Standards and client compatibility</h3><p>The service exposes remote MCP over Streamable HTTP. Client support depends on each application's MCP transport and authentication capabilities.</p><div class="codebox">Endpoint<br>${remoteMcpEndpoint}<br><br>Transport<br>Streamable HTTP<br><br>Authentication<br>IndraStra API bearer token</div><p style="margin-top:14px">Authentication is provided through IndraStra API bearer tokens. OAuth 2.1 interoperability is not currently available.</p></div>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><div><div class="kicker">Transparency</div><h2>Operational clarity and limitations.</h2></div></div>
    <div class="split">
      <div class="surface"><h3>Service status</h3><p>Check the operational status page for indexed catalogue counts, registered sources and recent ingestion activity.</p><a class="button button-outline" href="/service-status">View service status ↗</a></div>
      <div class="surface"><h3>Important limitations</h3><p>Results depend on upstream source availability, metadata quality and the last successful harvest. New or updated material may not appear immediately. The original publication remains the authoritative source.</p><a href="https://github.com/indrastra/indrastra-mcp/tree/main/docs">Technical documentation ↗</a></div>
    </div>
  </section>

  <section class="access">
    <div><div class="kicker">IndraStra MCP access</div><h2>Bring trusted publication sources into your AI workflow.</h2><p>Manage your account, API tokens and usage through the IndraStra MCP portal. For technical questions or integration support, contact the project team.</p></div>
    <div class="access-actions"><a class="button button-primary" href="/register">Register</a><a class="button button-outline" href="/login">Sign in</a><a class="button button-outline" href="mailto:support@indrastra.com">Contact support</a></div>
  </section>

  <footer class="footer"><div>© IndraStra Global Publishing Solutions Inc. · IndraStra MCP · ${stageLabel}</div><div class="footer-links"><a href="https://www.indrastra.com/">IndraStra Global</a><a href="https://github.com/indrastra/indrastra-mcp">GitHub</a><a href="https://github.com/indrastra/indrastra-mcp/issues">Report an issue</a><a href="/health">Health</a><a href="/privacy">Privacy policy</a><a href="/trust">Trust center</a></div></footer>
</div>
<script>
async function copyText(value) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Continue to the legacy fallback when clipboard permissions are unavailable.
    }
  }
  const field = document.createElement("textarea");
  field.value = value;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.appendChild(field);
  field.select();
  field.setSelectionRange(0, field.value.length);
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } finally {
    field.remove();
  }
  return copied;
}

document.querySelectorAll("[data-copy]").forEach((button) => {
  button.addEventListener("click", async () => {
    const value = button.getAttribute("data-copy") || "";
    try {
      const copied = await copyText(value);
      button.textContent = copied ? "Copied" : "Copy unavailable";
      if (copied) window.setTimeout(() => { button.textContent = "Copy endpoint"; }, 1600);
    } catch {
      button.textContent = "Copy unavailable";
    }
  });
});
</script>
</body>
</html>`;
}
