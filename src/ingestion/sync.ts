import type { Env } from "../utils/env";
import { parseAtomFeed, type NormalizedArticle } from "./atom";
import { parseOaiPmh } from "./oai-pmh";
import { htmlToText } from "./xml";

const ATOM_PAGE_SIZE = 50;
const MAX_ATOM_BACKFILL_PAGES = 8;
const MAX_OAI_PAGES = 100;
const FETCH_TIMEOUT_MS = 25000;
const ARCHIVE_COMPLETE = "DONE";

type Counts = { seen: number; added: number; updated: number; unchanged: number };

async function hashContent(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function articleHash(article: NormalizedArticle): Promise<string> {
  const canonicalText = htmlToText(article.content);
  const value = [
    article.title,
    article.author ?? "",
    article.publication_date ?? "",
    canonicalText,
    article.categories.join("|"),
  ].join("\n");
  return hashContent(value);
}

async function upsertArticlesBatch(env: Env, articles: NormalizedArticle[]): Promise<Counts> {
  const counts: Counts = { seen: articles.length, added: 0, updated: 0, unchanged: 0 };
  if (!articles.length) return counts;

  const urls = articles.map((article) => article.url);
  const placeholders = urls.map(() => "?").join(",");
  const existingResult = await env.DB.prepare(
    `SELECT url, content_hash, source, source_id FROM articles WHERE url IN (${placeholders})`,
  ).bind(...urls).all<{ url: string; content_hash: string | null; source: "atom" | "rss" | "oai-pmh"; source_id: string }>();
  const existingByUrl = new Map(existingResult.results.map((row) => [row.url, row]));

  const statements = [];
  for (const article of articles) {
    const existing = existingByUrl.get(article.url);
    const hash = await articleHash(article);

    // Atom is the richer primary source. Never allow OAI metadata to downgrade
    // an existing Atom record; OAI is used to populate records before Atom arrives.
    if ((existing?.source === "atom" || existing?.source === "rss") && article.source === "oai-pmh") {
      counts.unchanged++;
      continue;
    }

    if (existing && existing.content_hash === hash && existing.source === article.source && existing.source_id === (article.source_id ?? (article.source === "oai-pmh" ? "indrastra-oai" : "indrastra-blog"))) {
      counts.unchanged++;
      continue;
    }

    if (existing) counts.updated++;
    else counts.added++;

    const sourceId = article.source_id ?? (article.source === "oai-pmh" ? "indrastra-oai" : "indrastra-blog");
    statements.push(env.DB.prepare(
      `INSERT INTO articles
        (id, source, source_id, content_type, source_identifier, title, author, publication_date, updated_date, abstract, content, url, categories_json, ark_identifier, source_datestamp, last_harvested, content_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(url) DO UPDATE SET
         source = CASE WHEN articles.source IN ('atom', 'rss') AND excluded.source = 'oai-pmh' THEN articles.source ELSE excluded.source END,
         source_id = CASE WHEN articles.source IN ('atom', 'rss') AND excluded.source = 'oai-pmh' THEN articles.source_id ELSE excluded.source_id END,
         content_type = CASE WHEN articles.source IN ('atom', 'rss') AND excluded.source = 'oai-pmh' THEN articles.content_type ELSE excluded.content_type END,
         source_identifier = CASE WHEN articles.source IN ('atom', 'rss') AND excluded.source = 'oai-pmh' THEN articles.source_identifier ELSE COALESCE(excluded.source_identifier, articles.source_identifier) END,
         title = excluded.title,
         author = COALESCE(excluded.author, articles.author),
         publication_date = COALESCE(excluded.publication_date, articles.publication_date),
         updated_date = COALESCE(excluded.updated_date, articles.updated_date),
         abstract = CASE WHEN excluded.source IN ('atom', 'rss') THEN excluded.abstract ELSE COALESCE(articles.abstract, excluded.abstract) END,
         content = CASE WHEN excluded.source IN ('atom', 'rss') THEN excluded.content ELSE COALESCE(articles.content, excluded.content) END,
         categories_json = CASE WHEN excluded.source IN ('atom', 'rss') OR articles.source NOT IN ('atom', 'rss') THEN excluded.categories_json ELSE articles.categories_json END,
         source_datestamp = COALESCE(excluded.source_datestamp, articles.source_datestamp),
         last_harvested = excluded.last_harvested,
         content_hash = CASE WHEN excluded.source IN ('atom', 'rss') OR articles.source NOT IN ('atom', 'rss') THEN excluded.content_hash ELSE articles.content_hash END`,
    ).bind(
      await hashContent(article.url),
      article.source,
      sourceId,
      article.content_type ?? "article",
      article.source_identifier,
      article.title,
      article.author,
      article.publication_date,
      article.updated_date,
      article.abstract,
      article.content,
      article.url,
      JSON.stringify(article.categories),
      article.ark_identifier,
      article.source_datestamp,
      article.last_harvested,
      hash,
    ));
  }

  if (statements.length) await env.DB.batch(statements);
  return counts;
}

async function fetchXml(url: string, source: "atom" | "oai-pmh"): Promise<string> {
  const parsedUrl = new URL(url);
  const allowedHosts = source === "atom"
    ? ["www.indrastra.com", "indrastra.com", "www.blogger.com", "blogger.com"]
    : ["oai.indrastra.com"];
  if (parsedUrl.protocol !== "https:" || !allowedHosts.includes(parsedUrl.hostname)) {
    throw new Error(`Rejected unexpected ${source} feed URL host.`);
  }

  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { Accept: "application/xml, application/atom+xml, text/xml;q=0.9" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        if (!retryable || attempt === 2) throw new Error(`Feed HTTP ${response.status} from ${parsedUrl.hostname}`);
        const retryAfter = Number(response.headers.get("retry-after"));
        const delay = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 10000)
          : 500 * (2 ** attempt) + Math.floor(Math.random() * 250);
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      const text = await response.text();
      if (!text.includes("<")) throw new Error("Feed response did not appear to contain XML.");
      return text;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (lastError.message.startsWith("Feed HTTP") || attempt === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 500 * (2 ** attempt) + Math.floor(Math.random() * 250)));
    }
  }
  throw lastError ?? new Error("Feed request failed after retry attempts.");
}

function stableSourceId(source: "atom" | "oai-pmh"): string {
  return source === "atom" ? "indrastra-blog" : "indrastra-oai";
}

async function startRun(env: Env, source: "atom" | "oai-pmh"): Promise<number> {
  const sourceId = stableSourceId(source);
  const result = await env.DB.prepare(
    "INSERT INTO harvest_runs (source, source_id, started_at, status) VALUES (?, ?, ?, 'running')",
  ).bind(source, sourceId, new Date().toISOString()).run();
  return Number(result.meta.last_row_id);
}

async function finishRun(env: Env, runId: number, source: "atom" | "oai-pmh", status: "success" | "partial" | "failed", counts: Counts, error?: string): Promise<void> {
  await env.DB.prepare(
    "UPDATE harvest_runs SET completed_at = ?, status = ?, records_seen = ?, records_added = ?, records_updated = ?, error_message = ? WHERE id = ?",
  ).bind(new Date().toISOString(), status, counts.seen, counts.added, counts.updated, error?.slice(0, 1000) ?? null, runId).run();
  if (status === "success") {
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO harvest_state (source, source_id, last_success_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(source, source_id) DO UPDATE SET last_success_at = excluded.last_success_at, updated_at = excluded.updated_at",
    ).bind(source, stableSourceId(source), now, now).run();
  }
}

async function getCheckpoint(env: Env): Promise<string | null> {
  const row = await env.DB.prepare("SELECT checkpoint FROM harvest_state WHERE source_id = 'indrastra-blog'").first<{ checkpoint: string | null }>();
  return row?.checkpoint ?? null;
}

async function setCheckpoint(env: Env, checkpoint: string | null): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO harvest_state (source, source_id, checkpoint, updated_at) VALUES ('atom', 'indrastra-blog', ?, ?) ON CONFLICT(source, source_id) DO UPDATE SET checkpoint = excluded.checkpoint, updated_at = excluded.updated_at",
  ).bind(checkpoint, now).run();
}

function mergeCounts(target: Counts, incoming: Counts): void {
  target.seen += incoming.seen;
  target.added += incoming.added;
  target.updated += incoming.updated;
  target.unchanged += incoming.unchanged;
}

function normalizedAtomUrl(env: Env): string {
  const url = new URL(env.ATOM_FEED_URL ?? "https://www.indrastra.com/feeds/posts/default?alt=atom");
  url.searchParams.set("alt", "atom");
  url.searchParams.set("max-results", String(ATOM_PAGE_SIZE));
  url.searchParams.delete("start-index");
  return url.toString();
}

export async function harvestAtom(env: Env): Promise<{ seen: number; added: number; updated: number; unchanged: number; pages: number; archive_checkpoint: string | null }> {
  const runId = await startRun(env, "atom");
  const counts: Counts = { seen: 0, added: 0, updated: 0, unchanged: 0 };
  const visited = new Set<string>();
  let pages = 0;
  let checkpoint: string | null = null;

  try {
    // Always refresh the newest page so newly published or updated posts are discovered.
    const latestUrl = normalizedAtomUrl(env);
    const latestXml = await fetchXml(latestUrl, "atom");
    const latest = parseAtomFeed(latestXml);
    mergeCounts(counts, await upsertArticlesBatch(env, latest.articles));
    pages++;

    const priorCheckpoint = await getCheckpoint(env);
    if (priorCheckpoint === ARCHIVE_COMPLETE) {
      checkpoint = ARCHIVE_COMPLETE;
    } else {
      let nextUrl = priorCheckpoint || latest.nextUrl;
      if (!nextUrl) {
        checkpoint = ARCHIVE_COMPLETE;
      }

      while (nextUrl && pages <= MAX_ATOM_BACKFILL_PAGES && !visited.has(nextUrl)) {
        visited.add(nextUrl);
        const xml = await fetchXml(nextUrl, "atom");
        const page = parseAtomFeed(xml);
        mergeCounts(counts, await upsertArticlesBatch(env, page.articles));
        pages++;

        nextUrl = page.nextUrl;
        checkpoint = nextUrl ?? ARCHIVE_COMPLETE;
        await setCheckpoint(env, checkpoint);

        if (pages >= MAX_ATOM_BACKFILL_PAGES + 1) break;
      }

      if (checkpoint === null) checkpoint = ARCHIVE_COMPLETE;
    }

    await setCheckpoint(env, checkpoint);
    await finishRun(env, runId, "atom", "success", counts);
    return { ...counts, pages, archive_checkpoint: checkpoint === ARCHIVE_COMPLETE ? null : checkpoint };
  } catch (error) {
    await finishRun(env, runId, "atom", "failed", counts, String(error));
    throw error;
  }
}

export async function harvestOaiPmh(env: Env): Promise<{ seen: number; added: number; updated: number; unchanged: number; pages: number }> {
  const runId = await startRun(env, "oai-pmh");
  const counts: Counts = { seen: 0, added: 0, updated: 0, unchanged: 0 };
  const base = env.OAI_PMH_BASE_URL ?? "https://oai.indrastra.com/";
  let url = new URL(base);
  url.searchParams.set("verb", "ListRecords");
  url.searchParams.set("metadataPrefix", "oai_dc");
  let pages = 0;

  try {
    while (pages < MAX_OAI_PAGES) {
      pages++;
      const xml = await fetchXml(url.toString(), "oai-pmh");
      const page = parseOaiPmh(xml);
      if (page.error) throw new Error(`OAI-PMH returned ${page.error}`);
      mergeCounts(counts, await upsertArticlesBatch(env, page.articles));
      if (!page.resumptionToken) break;
      url = new URL(base);
      url.searchParams.set("verb", "ListRecords");
      url.searchParams.set("resumptionToken", page.resumptionToken);
    }
    await finishRun(env, runId, "oai-pmh", "success", counts);
    return { ...counts, pages };
  } catch (error) {
    await finishRun(env, runId, "oai-pmh", "failed", counts, String(error));
    throw error;
  }
}
