import type { Env } from "../utils/env";
import { parseAtomFeed, type NormalizedArticle } from "./atom";
import { parseOaiPmh } from "./oai-pmh";

const MAX_ATOM_PAGES = 20;
const MAX_OAI_PAGES = 100;
const FETCH_TIMEOUT_MS = 25000;

async function hashContent(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function stableRecordId(article: NormalizedArticle): Promise<string> {
  return hashContent(article.url);
}

async function upsertArticle(env: Env, article: NormalizedArticle): Promise<"added" | "updated" | "unchanged"> {
  const id = await stableRecordId(article);
  const hash = await hashContent([article.title, article.author, article.publication_date, article.abstract, article.content, article.categories.join("|")].join("\n"));
  const existing = await env.DB.prepare("SELECT content_hash FROM articles WHERE url = ?").bind(article.url).first<{ content_hash: string | null }>();

  const contentHash = existing?.content_hash ?? null;
  if (existing && contentHash === hash) {
    await env.DB.prepare("UPDATE articles SET source = ?, source_identifier = COALESCE(?, source_identifier), last_harvested = ? WHERE url = ?")
      .bind(article.source, article.source_identifier, article.last_harvested, article.url).run();
    return "unchanged";
  }

  await env.DB.prepare(
    `INSERT INTO articles
      (id, source, source_identifier, title, author, publication_date, updated_date, abstract, content, url, categories_json, ark_identifier, source_datestamp, last_harvested, content_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(url) DO UPDATE SET
       source = CASE WHEN articles.source = 'atom' THEN articles.source ELSE excluded.source END,
       source_identifier = COALESCE(excluded.source_identifier, articles.source_identifier),
       title = excluded.title,
       author = COALESCE(excluded.author, articles.author),
       publication_date = COALESCE(excluded.publication_date, articles.publication_date),
       updated_date = COALESCE(excluded.updated_date, articles.updated_date),
       abstract = COALESCE(excluded.abstract, articles.abstract),
       content = COALESCE(excluded.content, articles.content),
       categories_json = CASE WHEN excluded.categories_json = '[]' THEN articles.categories_json ELSE excluded.categories_json END,
       source_datestamp = COALESCE(excluded.source_datestamp, articles.source_datestamp),
       last_harvested = excluded.last_harvested,
       content_hash = excluded.content_hash`,
  ).bind(
    id, article.source, article.source_identifier, article.title, article.author, article.publication_date,
    article.updated_date, article.abstract, article.content, article.url, JSON.stringify(article.categories),
    article.ark_identifier, article.source_datestamp, article.last_harvested, hash,
  ).run();

  return existing ? "updated" : "added";
}

async function fetchXml(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: { Accept: "application/xml, application/atom+xml, text/xml;q=0.9" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Feed HTTP ${response.status} for ${new URL(url).origin`);
  const text = await response.text();
  if (!text.includes("<")) throw new Error("Feed response did not appear to contain XML.");
  return text;
}

async function startRun(env: Env, source: "atom" | "oai-pmh"): Promise<number> {
  const result = await env.DB.prepare(
    "INSERT INTO harvest_runs (source, started_at, status) VALUES (?, ?, 'running')",
  ).bind(source, new Date().toISOString()).run();
  return Number(result.meta.last_row_id);
}

async function finishRun(env: Env, runId: number, source: "atom" | "oai-pmh", status: "success" | "partial" | "failed", counts: { seen: number; added: number; updated: number }, error?: string): Promise<void> {
  await env.DB.prepare(
    "UPDATE harvest_runs SET completed_at = ?, status = ?, records_seen = ?, records_added = ?, records_updated = ?, error_message = ? WHERE id = ?",
  ).bind(new Date().toISOString(), status, counts.seen, counts.added, counts.updated, error?.slice(0, 1000) ?? null, runId).run();
  if (status === "success") {
    await env.DB.prepare(
      "INSERT INTO harvest_state (source, last_success_at, updated_at) VALUES (?, ?, ?) ON CONFLICT(source) DO UPDATE SET last_success_at = excluded.last_success_at, updated_at = excluded.updated_at",
    ).bind(source, new Date().toISOString(), new Date().toISOString()).run();
  }
}

export async function harvestAtom(env: Env): Promise<{ seen: number; added: number; updated: number; pages: number }> {
  const runId = await startRun(env, "atom");
  const counts = { seen: 0, added: 0, updated: 0 };
  const visited = new Set<string>();
  let nextUrl: string | null = env.ATOM_FEED_URL ?? "https://www.indrastra.com/feeds/posts/default?alt=atom&max-results=100";
  let pages = 0;

  try {
    while (nextUrl && pages < MAX_ATOM_PAGES && !visited.has(nextUrl)) {
      visited.add(nextUrl);
      pages++;
      const xml = await fetchXml(nextUrl);
      const page = parseAtomFeed(xml);
      counts.seen += page.articles.length;
      for (const article of page.articles) {
        const result = await upsertArticle(env, article);
        if (result === "added") counts.added++;
        if (result === "updated") counts.updated++;
      }
      nextUrl = page.nextUrl;
    }
    const status = nextUrl ? "partial" : "success";
    await finishRun(env, runId, "atom", status, counts, status === "partial" ? "Atom pagination stopped at the configured page limit." : undefined);
    return { ...counts, pages };
  } catch (error) {
    await finishRun(env, runId, "atom", "failed", counts, String(error));
    throw error;
  }
}

export async function harvestOaiPmh(env: Env): Promise<{ seen: number; added: number; updated: number; pages: number }> {
  const runId = await startRun(env, "oai-pmh");
  const counts = { seen: 0, added: 0, updated: 0 };
  const base = env.OAI_PMH_BASE_URL ?? "https://oai.indrastra.com/";
  let url = new URL(base);
  url.searchParams.set("verb", "ListRecords");
  url.searchParams.set("metadataPrefix", "oai_dc");
  let pages = 0;

  try {
    while (pages < MAX_OAI_PAGES) {
      pages++;
      const xml = await fetchXml(url.toString());
      const page = parseOaiPmh(xml);
      if (page.error) throw new Error(`OAI-PMH returned ${page.error}`);
      counts.seen += page.articles.length;
      for (const article of page.articles) {
        const result = await upsertArticle(env, article);
        if (result === "added") counts.added++;
        if (result === "updated") counts.updated++;
      }
      if (!page.resumptionToken) break;
      url = new URL(base);
      url.searchParams.set("verb", "ListRecords");
      url.searchParams.set("resumptionToken", page.resumptionToken);
    }
    const status = pages >= MAX_OAI_PAGES ? "partial" : "success";
    await finishRun(env, runId, "oai-pmh", status, counts, status === "partial" ? "OAI-PMH pagination stopped at configured page limit." : undefined);
    return { ...counts, pages };
  } catch (error) {
    await finishRun(env, runId, "oai-pmh", "failed", counts, String(error));
    throw error;
  }
}

export async function harvestAll(env: Env): Promise<{ atom: unknown; oai_pmh: unknown }> {
  const atom = await harvestAtom(env);
  const oai_pmh = await harvestOaiPmh(env);
  return { atom, oai_pmh };
}
