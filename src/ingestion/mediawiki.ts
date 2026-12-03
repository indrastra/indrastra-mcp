import { parseFeed, type FeedParseOptions, type NormalizedArticle } from "./atom";

const WIKI_API = "https://wiki.indrastra.com/api.php";
const MAX_RESPONSE_BYTES = 1_000_000;
const MAX_TITLES_PER_REQUEST = 10;
const REQUEST_TIMEOUT_MS = 25_000;

type MediaWikiRevision = {
  timestamp?: string;
  slots?: { main?: { content?: string; "*"?: string } };
  "*"?: string;
};

type MediaWikiPage = { title?: string; missing?: boolean; revisions?: MediaWikiRevision[]; categories?: Array<{ title?: string }>; extract?: string };
type MediaWikiResponse = { query?: { pages?: MediaWikiPage[] }; error?: { code?: string; info?: string } };

async function fetchJson(urlValue: string): Promise<MediaWikiResponse> {
  const url = new URL(urlValue);
  if (url.protocol !== "https:" || url.hostname !== "wiki.indrastra.com" || url.username || url.password) {
    throw new Error("Rejected MediaWiki API URL.");
  }
  const response = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    redirect: "manual",
  });
  if ((response.status >= 300 && response.status < 400) || response.redirected) {
    throw new Error("MediaWiki API redirects are not allowed.");
  }
  if (!response.ok) throw new Error(`MediaWiki API HTTP ${response.status}`);
  if (!/application\/json/i.test(response.headers.get("content-type") ?? "")) {
    throw new Error("MediaWiki API returned an unexpected content type.");
  }
  const declaredSize = Number(response.headers.get("content-length") ?? "0");
  if (declaredSize > MAX_RESPONSE_BYTES) throw new Error("MediaWiki API response exceeds 1 MB.");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("MediaWiki API response has no readable body.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("MediaWiki API response exceeds 1 MB.");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes)) as MediaWikiResponse;
}

function revisionContent(revision: MediaWikiRevision | undefined): string | null {
  if (!revision) return null;
  const content = revision.slots?.main?.content ?? revision.slots?.main?.["*"] ?? revision["*"];
  return typeof content === "string" && content.trim() ? content : null;
}

/** Enrich unique RecentChanges page identities with their latest full page wikitext. */
export async function enrichWikiPages(articles: NormalizedArticle[]): Promise<NormalizedArticle[]> {
  const unique = new Map<string, NormalizedArticle>();
  for (const article of articles) {
    if (article.content_type !== "wiki-page" || !article.source_identifier) continue;
    // RecentChanges is newest-first. Keep the first occurrence of a page in this feed.
    if (!unique.has(article.url)) unique.set(article.url, article);
  }
  const candidates = [...unique.values()];
  const results = new Map<string, NormalizedArticle>();
  for (let offset = 0; offset < candidates.length; offset += MAX_TITLES_PER_REQUEST) {
    const batch = candidates.slice(offset, offset + MAX_TITLES_PER_REQUEST);
    const url = new URL(WIKI_API);
    url.searchParams.set("action", "query");
    url.searchParams.set("prop", "revisions|categories|extracts");
    url.searchParams.set("rvslots", "main");
    url.searchParams.set("rvprop", "content|timestamp");
    url.searchParams.set("cllimit", "max");
    url.searchParams.set("exintro", "1");
    url.searchParams.set("explaintext", "1");
    url.searchParams.set("format", "json");
    url.searchParams.set("formatversion", "2");
    url.searchParams.set("titles", batch.map((article) => article.source_identifier).join("|"));
    const response = await fetchJson(url.toString());
    if (response.error) throw new Error(`MediaWiki API ${response.error.code ?? "error"}: ${response.error.info ?? "request failed"}`);
    const pages = response.query?.pages;
    if (!Array.isArray(pages)) throw new Error("MediaWiki API response did not contain page results.");
    for (const page of pages) {
      if (page.missing || !page.title) continue;
      const revision = page.revisions?.[0];
      const content = revisionContent(revision);
      if (!content) continue;
      const article = batch.find((candidate) => candidate.source_identifier === page.title || candidate.title === page.title);
      if (!article) continue;
      results.set(article.url, {
        ...article,
        title: page.title,
        content,
        updated_date: revision?.timestamp ?? article.updated_date,
        source_datestamp: revision?.timestamp ?? article.source_datestamp,
        abstract: page.extract?.trim() || article.abstract || content.slice(0, 1200),
        categories: (page.categories ?? []).map((category) => category.title?.replace(/^Category:/, "") ?? "").filter(Boolean),
      });
    }
  }
  // Preserve non-Wiki records unchanged, but emit only the newest RecentChanges
  // entry for each canonical Wiki page. The API enrichment map is keyed by page URL,
  // so returning the original array here would re-introduce duplicate edits.
  const emittedWikiPages = new Set<string>();
  return articles.flatMap((article) => {
    if (article.content_type !== "wiki-page" || !article.source_identifier) return [article];
    if (emittedWikiPages.has(article.url)) return [];
    emittedWikiPages.add(article.url);
    return [results.get(article.url) ?? article];
  });
}

/** Parse a RecentChanges feed and enrich it, collapsing repeated edits to one page record. */
export async function parseAndEnrichWikiFeed(xml: string, options: FeedParseOptions = {}): Promise<NormalizedArticle[]> {
  const parsed = parseFeed(xml, { ...options, contentType: options.contentType ?? "wiki-page" });
  return enrichWikiPages(parsed.articles);
}
