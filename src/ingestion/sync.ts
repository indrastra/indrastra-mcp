import type { Env } from "../utils/env";
import { parseAtomFeed, parseFeed, type NormalizedArticle } from "./atom";
import { parseOaiPmh } from "./oai-pmh";
import { selectPreferredRecords, shouldReplaceSource } from "./registry";
import { htmlToText } from "./xml";
import { enrichWikiPages } from "./mediawiki";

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

export async function upsertArticlesBatch(env: Env, articles: NormalizedArticle[]): Promise<Counts> {
  const counts: Counts = { seen: articles.length, added: 0, updated: 0, unchanged: 0 };
  if (!articles.length) return counts;

  const sourcePriorities = await env.DB.prepare("SELECT source_id, priority FROM sources").all<{ source_id: string; priority: number }>();
  const priorityBySourceId = new Map(sourcePriorities.results.map((row) => [row.source_id, Number(row.priority)]));
  const sourceIdFor = (article: NormalizedArticle) => article.source_id ?? (article.source === "oai-pmh" ? "indrastra-oai" : "indrastra-blog");
  const candidates = selectPreferredRecords(articles, priorityBySourceId);
  counts.unchanged += articles.length - candidates.length;
  const urls = candidates.map((article) => article.url);
  const placeholders = urls.map(() => "?").join(",");
  const existingResult = await env.DB.prepare(
    `SELECT url, content_hash, source, source_id FROM articles WHERE url IN (${placeholders})`,
  ).bind(...urls).all<{ url: string; content_hash: string | null; source: "atom" | "rss" | "oai-pmh"; source_id: string }>();
  const existingByUrl = new Map(existingResult.results.map((row) => [row.url, row]));
  const statements = [];

  for (const article of candidates) {
    const existing = existingByUrl.get(article.url);
    const sourceId = sourceIdFor(article);
    const hash = await articleHash(article);
    const incomingPriority = priorityBySourceId.get(sourceId) ?? 1000;
    const existingPriority = existing ? (priorityBySourceId.get(existing.source_id) ?? 1000) : 1000;

    if (existing && !shouldReplaceSource(existing.source_id, sourceId, existingPriority, incomingPriority)) {
      counts.unchanged++;
      continue;
    }
    if (existing && existing.content_hash === hash && existing.source === article.source && existing.source_id === sourceId) {
      counts.unchanged++;
      continue;
    }

    if (existing) counts.updated++;
    else counts.added++;

    statements.push(env.DB.prepare(
      `INSERT INTO articles
        (id, source, source_id, content_type, source_identifier, title, author, publication_date, updated_date, abstract, content, url, categories_json, ark_identifier, source_datestamp, last_harvested, content_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(url) DO UPDATE SET
         source = excluded.source,
         source_id = excluded.source_id,
         content_type = excluded.content_type,
         source_identifier = COALESCE(excluded.source_identifier, articles.source_identifier),
         title = excluded.title,
         author = COALESCE(excluded.author, articles.author),
         publication_date = COALESCE(excluded.publication_date, articles.publication_date),
         updated_date = COALESCE(excluded.updated_date, articles.updated_date),
         abstract = COALESCE(excluded.abstract, articles.abstract),
         content = COALESCE(excluded.content, articles.content),
         categories_json = CASE WHEN excluded.categories_json = '[]' THEN articles.categories_json ELSE excluded.categories_json END,
         ark_identifier = COALESCE(excluded.ark_identifier, articles.ark_identifier),
         source_datestamp = COALESCE(excluded.source_datestamp, articles.source_datestamp),
         last_harvested = excluded.last_harvested,
         content_hash = excluded.content_hash
       WHERE excluded.source_id = articles.source_id
          OR COALESCE((SELECT priority FROM sources WHERE source_id = excluded.source_id), 1000)
             < COALESCE((SELECT priority FROM sources WHERE source_id = articles.source_id), 1000)`,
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

const MAX_REGISTRY_FEED_BYTES = 1_000_000;
const MAX_REGISTRY_OAI_BYTES = 8_000_000;
const MAX_REGISTRY_FEED_PAGES = 8;
const REGISTRY_ALLOWED_HOSTS = new Set(["www.indrastra.com", "indrastra.com", "www.blogger.com", "blogger.com", "wiki.indrastra.com", "oai.indrastra.com"]);

export function validateRegistryEndpoint(urlValue: string): URL {
  const url = new URL(urlValue);
  if (url.protocol !== "https:" || !REGISTRY_ALLOWED_HOSTS.has(url.hostname) || url.username || url.password) {
    throw new Error("Rejected registry endpoint: HTTPS and an approved IndraStra host are required.");
  }
  return url;
}

export async function fetchRegistryResponse(urlValue: string, init: RequestInit): Promise<Response> {
  const url = validateRegistryEndpoint(urlValue);
  const response = await fetch(url.toString(), { ...init, redirect: "manual" });
  if ((response.status >= 300 && response.status < 400) || response.redirected) {
    throw new Error("Registry endpoint redirects are not allowed.");
  }
  return response;
}

const REGISTRY_FETCH_MAX_ATTEMPTS = 4;
const REGISTRY_RETRYABLE_STATUSES = new Set([408, 409, 425, 429]);

function retryDelayMs(response: Response | null, attempt: number): number {
  const retryAfter = response?.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const dateDelay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(dateDelay) && dateDelay > 0) return Math.min(dateDelay, 8000);
  }
  return Math.min(8000, 500 * (2 ** attempt)) + Math.floor(Math.random() * 250);
}

function isRetryableRegistryStatus(status: number): boolean {
  return REGISTRY_RETRYABLE_STATUSES.has(status) || status >= 500;
}

export async function fetchRegistryFeed(urlValue: string): Promise<string> {
  let requestUrl = validateRegistryEndpoint(urlValue);
  // Blogger's default feed can exceed the Worker response budget. Ask for a
  // bounded page up front, and shrink it further if a publisher returns a large page.
  if (requestUrl.hostname === "www.indrastra.com" || requestUrl.hostname === "indrastra.com" || requestUrl.hostname === "www.blogger.com" || requestUrl.hostname === "blogger.com") {
    if (!requestUrl.searchParams.has("max-results")) requestUrl.searchParams.set("max-results", "50");
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    let response: Response;
    try {
      response = await fetchRegistryResponse(requestUrl.toString(), {
        headers: {
          Accept: "application/atom+xml, application/rss+xml, application/xml, text/xml;q=0.9",
          "User-Agent": "IndraStra-MCP/1.0 (+https://mcp.indrastra.com)",
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch (error) {
      if (attempt >= REGISTRY_FETCH_MAX_ATTEMPTS - 1) {
        throw new Error(`Registry feed request failed after ${REGISTRY_FETCH_MAX_ATTEMPTS} attempts: ${error instanceof Error ? error.message : String(error)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs(null, attempt)));
      continue;
    }
    if (!response.ok) {
      const status = response.status;
      if (!isRetryableRegistryStatus(status) || attempt >= REGISTRY_FETCH_MAX_ATTEMPTS - 1) {
        throw new Error(`Registry feed HTTP ${status} from ${requestUrl.hostname} after ${attempt + 1} attempt(s)`);
      }
      await response.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs(response, attempt)));
      continue;
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (!/(xml|rss|atom)/i.test(contentType)) throw new Error("Registry endpoint returned an unexpected content type.");
    const declaredSize = Number(response.headers.get("content-length") ?? "0");
    if (declaredSize > MAX_REGISTRY_FEED_BYTES) {
      await response.body?.cancel();
    } else {
      const reader = response.body?.getReader();
      if (!reader) throw new Error("Registry feed response has no readable body.");
      const chunks: Uint8Array[] = [];
      let total = 0;
      let oversized = false;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > MAX_REGISTRY_FEED_BYTES) {
            oversized = true;
            await reader.cancel();
            break;
          }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      if (!oversized) {
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
        return new TextDecoder().decode(merged);
      }
    }
    const pageSize = Number(requestUrl.searchParams.get("max-results") ?? requestUrl.searchParams.get("limit") ?? "10");
    if (!Number.isFinite(pageSize) || pageSize <= 1 || attempt === 5) {
      throw new Error("Registry feed remains larger than the 1 MB response budget at the minimum page size.");
    }
    const smallerPageSize = Math.max(1, Math.floor(pageSize / 2));
    if (requestUrl.searchParams.has("max-results")) requestUrl.searchParams.set("max-results", String(smallerPageSize));
    else requestUrl.searchParams.set("limit", String(smallerPageSize));
  }
  throw new Error("Registry feed could not be fetched within the response budget.");
}

export async function getRegistryCheckpoint(env: Env, sourceType: "atom" | "rss", sourceId: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT checkpoint FROM harvest_state WHERE source = ? AND source_id = ?")
    .bind(sourceType, sourceId).first<{ checkpoint: string | null }>();
  return row?.checkpoint ?? null;
}

async function getRegistryIngestionWatermark(env: Env, sourceType: "atom" | "rss", sourceId: string): Promise<string | null> {
  try {
    const row = await env.DB.prepare("SELECT ingestion_watermark FROM harvest_state WHERE source = ? AND source_id = ?")
      .bind(sourceType, sourceId).first<{ ingestion_watermark: string | null }>();
    if (row?.ingestion_watermark) return row.ingestion_watermark;
  } catch {
    // Backward-compatible fallback while an additive watermark migration is rolling out.
  }
  const legacy = await env.DB.prepare("SELECT last_success_at FROM harvest_state WHERE source = ? AND source_id = ?")
    .bind(sourceType, sourceId).first<{ last_success_at: string | null }>();
  return legacy?.last_success_at ?? null;
}

export function resolveBloggerScanStartedAt(
  previousCheckpoint: string | null,
  storedScanStartedAt: string | null,
  ingestionWatermark: string | null,
  runStartedAt: string,
): string {
  return previousCheckpoint === ARCHIVE_COMPLETE
    ? runStartedAt
    : storedScanStartedAt ?? ingestionWatermark ?? runStartedAt;
}

async function getRegistryScanStartedAt(env: Env, sourceType: "atom" | "rss", sourceId: string): Promise<string | null> {
  try {
    const row = await env.DB.prepare("SELECT ingestion_scan_started_at FROM harvest_state WHERE source = ? AND source_id = ?")
      .bind(sourceType, sourceId).first<{ ingestion_scan_started_at: string | null }>();
    return row?.ingestion_scan_started_at ?? null;
  } catch {
    return null;
  }
}

export async function setRegistryCheckpoint(env: Env, sourceType: "atom" | "rss", sourceId: string, checkpoint: string | null): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO harvest_state (source, source_id, checkpoint, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(source, source_id) DO UPDATE SET checkpoint = excluded.checkpoint, updated_at = excluded.updated_at")
    .bind(sourceType, sourceId, checkpoint, now).run();
}

export async function harvestRegistryFeed(env: Env, sourceId: string, sourceType: "atom" | "rss", endpointUrl: string, contentType: string): Promise<{ seen: number; added: number; updated: number; unchanged: number; pages: number; checkpoint: string | null }> {
  const runStartedAt = new Date().toISOString();
  const run = await env.DB.prepare("INSERT INTO harvest_runs (source, source_id, started_at, status) VALUES (?, ?, ?, 'running')")
    .bind(sourceType, sourceId, runStartedAt).run();
  const runId = Number(run.meta.last_row_id);
  const counts: Counts = { seen: 0, added: 0, updated: 0, unchanged: 0 };
  const visited = new Set<string>();
  let pages = 0;
  let checkpoint: string | null = null;
  try {
    const previous = sourceType === "atom"
      ? await getRegistryCheckpoint(env, sourceType, sourceId)
      : null;
    const isBlogger = sourceId === "indrastra-blog" && sourceType === "atom";
    const storedScanStartedAt = isBlogger
      ? await getRegistryScanStartedAt(env, sourceType, sourceId)
      : null;
    const ingestionScanStartedAt = isBlogger
      ? resolveBloggerScanStartedAt(
          previous,
          storedScanStartedAt,
          await getRegistryIngestionWatermark(env, sourceType, sourceId),
          runStartedAt,
        )
      : null;
    if (isBlogger && ingestionScanStartedAt) {
      await env.DB.prepare(
        "INSERT INTO harvest_state (source, source_id, ingestion_scan_started_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(source, source_id) DO UPDATE SET ingestion_scan_started_at = excluded.ingestion_scan_started_at, updated_at = excluded.updated_at",
      ).bind(sourceType, sourceId, ingestionScanStartedAt, runStartedAt).run();
    }
    let firstPageUrl = endpointUrl;
    const incrementalBlogger = isBlogger && previous === ARCHIVE_COMPLETE;
    if (incrementalBlogger) {
      const previousWatermark = await getRegistryIngestionWatermark(env, sourceType, sourceId);
      if (previousWatermark) {
        const updatedSince = new Date(Date.parse(previousWatermark) - 60_000);
        if (!Number.isNaN(updatedSince.getTime())) {
          const url = validateRegistryEndpoint(endpointUrl);
          url.searchParams.set("updated-min", updatedSince.toISOString());
          url.searchParams.set("max-results", "50");
          firstPageUrl = url.toString();
        }
      }
    }

    const parseRegistryPage = async (xml: string) => {
      const parsed = parseFeed(xml, { sourceId, contentType });
      const articles = contentType === "wiki-page"
        ? await enrichWikiPages(parsed.articles)
        : parsed.articles;
      return { ...parsed, articles };
    };

    const first = await fetchRegistryFeed(firstPageUrl);
    const firstPage = await parseRegistryPage(first);
    mergeCounts(counts, await upsertArticlesBatch(env, firstPage.articles));
    pages = 1;

    if (sourceType === "atom") {
      let nextUrl = previous === ARCHIVE_COMPLETE
        ? (incrementalBlogger ? firstPage.nextUrl : null)
        : (previous || firstPage.nextUrl);
      while (nextUrl && pages < MAX_REGISTRY_FEED_PAGES && !visited.has(nextUrl)) {
        validateRegistryEndpoint(nextUrl);
        visited.add(nextUrl);
        const xml = await fetchRegistryFeed(nextUrl);
        const page = await parseRegistryPage(xml);
        mergeCounts(counts, await upsertArticlesBatch(env, page.articles));
        pages++;
        nextUrl = page.nextUrl;
        checkpoint = nextUrl ?? ARCHIVE_COMPLETE;
        await setRegistryCheckpoint(env, sourceType, sourceId, checkpoint);
      }
      if (previous === ARCHIVE_COMPLETE && !incrementalBlogger) {
        checkpoint = ARCHIVE_COMPLETE;
      } else if (nextUrl) {
        checkpoint = nextUrl;
      } else {
        checkpoint = ARCHIVE_COMPLETE;
      }
      await setRegistryCheckpoint(env, sourceType, sourceId, checkpoint);
    }

    const status = "success";
    const now = new Date().toISOString();
    await env.DB.prepare("UPDATE harvest_runs SET completed_at=?, status=?, records_seen=?, records_added=?, records_updated=? WHERE id=?")
      .bind(now, status, counts.seen, counts.added, counts.updated, runId).run();
    const bloggerScanComplete = isBlogger && checkpoint === ARCHIVE_COMPLETE;
    await env.DB.prepare(
      "INSERT INTO harvest_state (source, source_id, last_success_at, updated_at, ingestion_watermark, ingestion_scan_started_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(source, source_id) DO UPDATE SET last_success_at=excluded.last_success_at, updated_at=excluded.updated_at, ingestion_watermark=CASE WHEN excluded.ingestion_watermark IS NULL THEN harvest_state.ingestion_watermark ELSE excluded.ingestion_watermark END, ingestion_scan_started_at=excluded.ingestion_scan_started_at",
    ).bind(
      sourceType,
      sourceId,
      now,
      now,
      bloggerScanComplete ? ingestionScanStartedAt : null,
      isBlogger && !bloggerScanComplete ? ingestionScanStartedAt : null,
    ).run();
    return { ...counts, pages, checkpoint: checkpoint === ARCHIVE_COMPLETE ? null : checkpoint };
  } catch (error) {
    await env.DB.prepare("UPDATE harvest_runs SET completed_at=?, status='failed', records_seen=?, records_added=?, records_updated=?, error_message=? WHERE id=?")
      .bind(new Date().toISOString(), counts.seen, counts.added, counts.updated, String(error).slice(0,1000), runId).run();
    throw error;
  }
}

const MAX_REGISTRY_OAI_PAGES = 100;

export async function fetchRegistryOai(endpointUrl: string): Promise<string> {
  const response = await fetchRegistryResponse(endpointUrl, {
    headers: { Accept: "application/xml, text/xml;q=0.9" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Registry OAI-PMH HTTP ${response.status}`);
  const contentType = response.headers.get("content-type") ?? "";
  if (!/(xml|oai)/i.test(contentType)) throw new Error("Registry OAI-PMH endpoint returned an unexpected content type.");
  const declaredSize = Number(response.headers.get("content-length") ?? "0");
  if (declaredSize > MAX_REGISTRY_OAI_BYTES) throw new Error("Registry OAI-PMH response exceeds the 8 MB safety limit.");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Registry OAI-PMH response has no readable body.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REGISTRY_OAI_BYTES) { await reader.cancel(); throw new Error("Registry OAI-PMH response exceeds the 8 MB safety limit."); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(merged);
}

async function setRegistryOaiCheckpoint(env: Env, sourceId: string, checkpoint: string | null): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO harvest_state (source, source_id, checkpoint, updated_at) VALUES ('oai-pmh', ?, ?, ?) ON CONFLICT(source, source_id) DO UPDATE SET checkpoint=excluded.checkpoint, updated_at=excluded.updated_at")
    .bind(sourceId, checkpoint, now).run();
}


export async function harvestRegistryOaiPmh(env: Env, sourceId: string, endpointUrl: string, contentType: string): Promise<{ seen: number; added: number; updated: number; unchanged: number; pages: number }> {
  const run = await env.DB.prepare("INSERT INTO harvest_runs (source, source_id, started_at, status) VALUES ('oai-pmh', ?, ?, 'running')")
    .bind(sourceId, new Date().toISOString()).run();
  const runId = Number(run.meta.last_row_id);
  const counts: Counts = { seen: 0, added: 0, updated: 0, unchanged: 0 };
  let pages = 0;
  try {
    // Resumption tokens are session-scoped. Always begin a fresh ListRecords
    // request on each scheduled run; only follow tokens within this run.
    let token: string | null = null;
    let url = new URL(endpointUrl);
    url.searchParams.set("verb", "ListRecords");
    url.searchParams.set("metadataPrefix", "oai_dc");
    while (pages < MAX_REGISTRY_OAI_PAGES) {
      const xml = await fetchRegistryOai(url.toString());
      const page = parseOaiPmh(xml, { sourceId, contentType });
      if (page.error) throw new Error(`OAI-PMH returned ${page.error}`);
      mergeCounts(counts, await upsertArticlesBatch(env, page.articles));
      pages++;
      token = page.resumptionToken;
      await setRegistryOaiCheckpoint(env, sourceId, token);
      if (!token) break;
      url = new URL(endpointUrl);
      url.search = "";
      url.searchParams.set("verb", "ListRecords");
      url.searchParams.set("resumptionToken", token);
    }
    await setRegistryOaiCheckpoint(env, sourceId, null);
    const now = new Date().toISOString();
    await env.DB.prepare("UPDATE harvest_runs SET completed_at=?, status=?, records_seen=?, records_added=?, records_updated=? WHERE id=?")
      .bind(now, "success", counts.seen, counts.added, counts.updated, runId).run();
    await env.DB.prepare("INSERT INTO harvest_state (source, source_id, last_success_at, updated_at) VALUES ('oai-pmh', ?, ?, ?) ON CONFLICT(source, source_id) DO UPDATE SET last_success_at=excluded.last_success_at, updated_at=excluded.updated_at")
      .bind(sourceId, now, now).run();
    return { ...counts, pages };
  } catch (error) {
    await env.DB.prepare("UPDATE harvest_runs SET completed_at=?, status='failed', records_seen=?, records_added=?, records_updated=?, error_message=? WHERE id=?")
      .bind(new Date().toISOString(), counts.seen, counts.added, counts.updated, String(error).slice(0,1000), runId).run();
    throw error;
  }
}
