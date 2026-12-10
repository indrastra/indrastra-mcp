import { escapeHtml } from "./portal/security";
import { brandLogoHtml, brandLogoCss } from "./brand";

export type StatusSource = {
  source_id: string;
  name: string;
  source_type: string;
  content_type: string;
  enabled: number;
  harvest_interval_hours: number;
  last_success_at: string | null;
};

export type StatusRun = {
  source_id: string;
  status: string;
  started_at: string;
  completed_at: string | null;
  records_seen: number;
  records_added: number;
  records_updated: number;
};

function sourceType(value: string): string {
  if (value === "oai-pmh") return "OAI-PMH";
  if (value === "atom") return "Atom";
  if (value === "rss") return "RSS";
  return value;
}

export function buildStatusPage(
  stage: string,
  articleCount: number,
  ftsCount: number,
  sources: StatusSource[],
  runs: StatusRun[],
  latestRuns: StatusRun[] = runs,
): string {
  const sourceRows = sources.map((source) => {
    const latest = latestRuns.find((run) => run.source_id === source.source_id);
    return `<tr><td>${escapeHtml(source.name)}</td><td>${escapeHtml(sourceType(source.source_type))}</td><td>${source.enabled ? "Enabled" : "Disabled"}</td><td>${source.enabled ? `Every ${escapeHtml(source.harvest_interval_hours)} hours` : "Not harvested"}</td><td>${escapeHtml(source.last_success_at ?? "No successful harvest")}</td><td>${escapeHtml(latest?.status ?? "No run recorded")}</td></tr>`;
  }).join("");
  const runRows = runs.map((run) =>
    `<tr><td>${escapeHtml(run.source_id)}</td><td>${escapeHtml(run.status)}</td><td>${escapeHtml(run.started_at)}</td><td>${escapeHtml(run.records_seen)}</td><td>${escapeHtml(run.records_added)}</td><td>${escapeHtml(run.records_updated)}</td></tr>`,
  ).join("");
  const indexConsistent = articleCount === ftsCount;
  const stageLabel = escapeHtml(stage);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>Service status · IndraStra MCP</title>
<style>
:root{color-scheme:light;--ink:#172033;--muted:#5d687a;--blue:#0052D0;--line:#d7dfe9;--bg:#EFEFEF;--card:#fff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif}
main{max-width:1080px;margin:28px auto 36px;padding:0 18px}a{color:var(--blue)}${brandLogoCss}.site-header{max-width:1080px;margin:0 auto;padding:16px 18px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;gap:20px}.site-nav{display:flex;gap:20px;font-size:13px;font-weight:650}.site-nav a{text-decoration:none}.site-nav a:hover{text-decoration:underline}h1{font-size:2rem;margin:22px 0 8px}.muted{color:var(--muted)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px}.card,section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px;margin:16px 0}.value{font-size:1.7rem;font-weight:750}.label{color:var(--muted);font-size:.9rem}
.table-wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:.92rem}th,td{text-align:left;padding:10px;border-bottom:1px solid var(--line);vertical-align:top}th{background:#f2f6fb}
footer{border-top:1px solid var(--line);margin-top:28px;padding:16px 0;color:var(--muted)}
</style></head><body><main>
<header class="site-header">${brandLogoHtml()}<nav class="site-nav"><a href="/">Home</a><a href="/privacy">Privacy policy</a><a href="/trust">Trust center</a></nav></header><h1>Service status</h1><p class="muted">Public operational snapshot · Stage: ${stageLabel}</p>
<div class="grid">
<div class="card"><div class="value">${articleCount.toLocaleString()}</div><div class="label">Stored articles and knowledge records</div></div>
<div class="card"><div class="value">${ftsCount.toLocaleString()}</div><div class="label">Full-text search index records</div></div>
<div class="card"><div class="value">${indexConsistent ? "Counts match" : "Mismatch"}</div><div class="label">Article / FTS index row-count parity</div></div>
<div class="card"><div class="value">${sources.filter((source) => source.enabled).length} / ${sources.length}</div><div class="label">Enabled ingestion sources</div></div>
</div>
<section><h2>Ingestion sources</h2><div class="table-wrap"><table><thead><tr><th>Source</th><th>Adapter</th><th>Status</th><th>Refresh interval</th><th>Last successful harvest</th><th>Latest run</th></tr></thead><tbody>${sourceRows || "<tr><td colspan='6'>No source data available.</td></tr>"}</tbody></table></div></section>
<section><h2>Recent harvest runs</h2><div class="table-wrap"><table><thead><tr><th>Source ID</th><th>Status</th><th>Started</th><th>Seen</th><th>Added</th><th>Updated</th></tr></thead><tbody>${runRows || "<tr><td colspan='6'>No harvest runs recorded.</td></tr>"}</tbody></table></div></section>
<footer>IndraStra MCP · <a href="/">Home</a> · <a href="/privacy">Privacy policy</a> · <a href="/trust">Trust center</a> · <a href="/health">Health endpoint</a> · <a href="https://github.com/indrastra/indrastra-mcp">GitHub repository</a></footer>
</main></body></html>`;
}
