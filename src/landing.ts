export type LandingSource = {
  source_id: string;
  name: string;
  source_type: string;
  enabled: number;
  harvest_interval_hours: number;
  content_type: string;
  last_success_at: string | null;
};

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

export function buildLandingPage(stage: string, sources: LandingSource[], emailReady = true): string {
  const sourceRows = sources.map((source) => `
    <tr>
      <td>${escapeHtml(source.name)}</td>
      <td>${escapeHtml(sourceLabel(source.source_type))}</td>
      <td>${escapeHtml(source.content_type)}</td>
      <td>${source.enabled ? "Enabled" : "Disabled"}</td>
      <td>${source.enabled ? `Every ${escapeHtml(source.harvest_interval_hours)} hours` : "Not currently harvested"}</td>
      <td>${escapeHtml(source.last_success_at ?? "No successful harvest recorded")}</td>
    </tr>`).join("");
  const safeStage = escapeHtml(stage || "development");
  const accessCopy = emailReady
    ? "<p>Register or sign in to manage your IndraStra MCP API tokens. Verified API tokens are required for production MCP access.</p>"
    : "<p>Registration and sign-in are temporarily unavailable while transactional email is being configured.</p>";
  const logoUrl = "https://raw.githubusercontent.com/indrastra/indrastra-mcp/feature/multi-source-registry/public/indrastra-mcp-transparent.png";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>IndraStra MCP — Knowledge Retrieval Service</title>
<meta name="description" content="IndraStra MCP provides read-only, source-traceable access to IndraStra publications and knowledge resources for compatible AI clients.">
<meta name="theme-color" content="#EFEFEF">
<style>
:root{color-scheme:light;--ink:#172033;--muted:#5d687a;--blue:#0052D0;--line:#d7dfe9;--bg:#EFEFEF;--card:#fff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif}
header .wrap,main{max-width:1080px;margin:0 auto}header{background:var(--bg);color:var(--ink);padding:46px 22px 34px;border-bottom:1px solid var(--line)}header p{color:#465366;max-width:750px;margin:18px 0 16px}.brand-logo{display:block;width:min(100%,520px);height:auto;object-fit:contain;object-position:left center;margin:0 0 22px}h1{font-size:clamp(1.65rem,4vw,2.25rem);line-height:1.15;margin:0 0 12px;color:var(--ink)}h2{margin:0 0 12px;font-size:1.45rem}main{padding:24px 20px 64px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:16px}.card,section{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:22px;margin:18px 0}.card h2{font-size:1.1rem}.tag{display:inline-block;background:#e5effd;color:var(--blue);border-radius:99px;padding:3px 10px;font-size:.85rem;font-weight:650}.btn{display:inline-block;background:var(--blue);color:white;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600;margin:6px 8px 0 0}.btn.secondary{background:#e2e9f2;color:#20344f}table{border-collapse:collapse;width:100%;font-size:.94rem}th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top}th{background:#f2f6fb}code{background:#edf2f7;padding:2px 5px;border-radius:4px}footer{border-top:1px solid var(--line);padding-top:20px;color:var(--muted)}.muted{color:var(--muted)}a{color:var(--blue)}@media(max-width:760px){.table-wrap{overflow-x:auto}header{padding:32px 18px 26px}.brand-logo{width:min(100%,420px);margin-bottom:18px}main{padding:18px 14px 48px}section{padding:17px}}
</style>
</head>
<body>
<header><div class="wrap">
<img class="brand-logo" src="${logoUrl}" alt="IndraStra MCP®" width="520" height="62">
<span class="tag">Stage: ${safeStage}</span>
<h1>Knowledge Retrieval Service</h1>
<p>Read-only, source-traceable access to IndraStra publications and knowledge resources through the Model Context Protocol (MCP), designed for compatible AI clients and research workflows.</p>
<a class="btn" href="/mcp">MCP endpoint</a>
<a class="btn secondary" href="https://github.com/indrastra/indrastra-mcp">GitHub repository</a>
<a class="btn secondary" href="/service-status">Service status</a>
</div></header>
<main>
<div class="grid">
<div class="card"><h2>Service model</h2><p>Read-only discovery and retrieval. The MCP interface does not modify source publications.</p></div>
<div class="card"><h2>Source traceability</h2><p>Results include canonical source URLs and available bibliographic metadata.</p></div>
<div class="card"><h2>Harvesting</h2><p>Configured sources are refreshed on their registered intervals. Source status is shown below.</p></div>
<div class="card"><h2>Security</h2><p>Feed retrieval is restricted to approved HTTPS sources. The public MCP tool surface is read-only.</p></div>
</div>
<section><h2>Source coverage and refresh schedule</h2>
<p class="muted">Coverage is registry-based. Disabled sources are listed for transparency but are not currently harvested.</p>
<div class="table-wrap"><table><thead><tr><th>Source</th><th>Adapter</th><th>Content type</th><th>Status</th><th>Refresh</th><th>Last successful harvest</th></tr></thead><tbody>${sourceRows || "<tr><td colspan='6'>Source registry information is temporarily unavailable.</td></tr>"}</tbody></table></div>
</section>
<section><h2>Documentation</h2><p>Technical documentation, ingestion architecture, staging notes, and development roadmap are maintained in the public repository.</p>
<a class="btn" href="https://github.com/indrastra/indrastra-mcp/tree/main/docs">Documentation</a>
<a class="btn secondary" href="https://github.com/indrastra/indrastra-mcp/blob/main/README.md">README</a>
</section>
<section><h2>Limitations</h2><ul><li>Source availability and upstream metadata quality may affect results.</li><li>Harvesting is periodic; newly published or updated material may not be immediately available.</li><li>Only registered and enabled sources are included in ingestion.</li><li>MCP client compatibility must be confirmed through actual client testing.</li><li>This service is a retrieval interface, not an authoritative substitute for the original source.</li></ul></section>
<section><h2>Access and support</h2>${accessCopy}<a class="btn" href="/register">Register</a><a class="btn secondary" href="/login">Sign in</a><p>Support: <a href="mailto:support@indrastra.com">support@indrastra.com</a></p><a class="btn" href="https://github.com/indrastra/indrastra-mcp/issues">Report an issue</a></section>
<footer><p>IndraStra MCP · IndraStra Global Publishing Solutions Inc. · <a href="https://www.indrastra.com/">IndraStra Global</a></p><p>Service stage: ${safeStage} · <a href="/health">Health endpoint</a></p></footer>
</main></body></html>`;
}
