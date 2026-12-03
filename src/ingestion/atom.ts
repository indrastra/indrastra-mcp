import { asArray, htmlToText, textValue, xmlParser } from "./xml";

export type NormalizedArticle = {
  id: string;
  source: "atom" | "rss" | "oai-pmh";
  source_identifier: string | null;
  title: string;
  author: string | null;
  publication_date: string | null;
  updated_date: string | null;
  abstract: string | null;
  content: string | null;
  url: string;
  categories: string[];
  ark_identifier: string | null;
  source_datestamp: string | null;
  last_harvested: string;
  content_hash: string | null;
  source_id?: string;
  content_type?: string;
};

export type ParsedFeedPage = {
  articles: NormalizedArticle[];
  nextUrl: string | null;
  totalResults: number | null;
  startIndex: number | null;
  itemsPerPage: number | null;
};

export type FeedParseOptions = {
  sourceId?: string;
  contentType?: string;
  harvestedAt?: string;
};

function linkHref(link: unknown, relation?: string): string | null {
  if (typeof link === "string") return link.trim() || null;
  for (const item of asArray<Record<string, unknown>>(link as Record<string, unknown> | Record<string, unknown>[])) {
    const rel = textValue(item["@_rel"]) ?? "alternate";
    if (!relation || rel === relation) {
      const href = textValue(item["@_href"]);
      if (href) return href;
    }
  }
  return null;
}

function numberValue(value: unknown): number | null {
  const text = textValue(value);
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function rssDate(value: unknown): string | null {
  const raw = textValue(value);
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? raw : new Date(parsed).toISOString();
}

function xmlField(record: Record<string, unknown>, localName: string, aliases: string[] = []): unknown {
  for (const key of [localName, ...aliases]) {
    if (record[key] !== undefined) return record[key];
  }
  const match = Object.keys(record).find((key) => key.split(":").at(-1) === localName);
  return match ? record[match] : undefined;
}

function parseAtom(feed: Record<string, unknown>, options: FeedParseOptions): ParsedFeedPage {
  const entries = asArray<Record<string, unknown>>(feed.entry as Record<string, unknown> | Record<string, unknown>[]);
  const articles: NormalizedArticle[] = [];
  const harvestedAt = options.harvestedAt ?? new Date().toISOString();
  for (const entry of entries) {
    const title = textValue(entry.title);
    const url = linkHref(entry.link, "alternate") ?? linkHref(entry.link);
    if (!title || !url) continue;
    const authorObject = (entry.author ?? {}) as Record<string, unknown>;
    const isWikiPage = options.contentType === "wiki-page";
    // RecentChanges summaries are edit summaries, not page content. Do not index them
    // as full article content; the source stays disabled until page-content enrichment.
    const content = isWikiPage ? null : (textValue(entry.content) ?? textValue(entry.summary));
    const published = textValue(entry.published);
    const updated = textValue(entry.updated);
    const excerpt = htmlToText(content).slice(0, 1200);
    const categories = asArray<Record<string, unknown>>(entry.category as Record<string, unknown> | Record<string, unknown>[])
      .map((category) => textValue(category["@_term"])).filter((term): term is string => Boolean(term));
    const identifier = textValue(entry.id);
    // MediaWiki RecentChanges titles are display labels and can differ in case from
    // the canonical page title. The revision URL carries the exact page title.
    const wikiPageTitle = isWikiPage
      ? (() => {
          try {
            const revisionUrl = new URL(identifier ?? url);
            return revisionUrl.searchParams.get("title")?.replaceAll("_", " ") ?? title;
          } catch {
            return title;
          }
        })()
      : title;
    // RecentChanges links point to revision diffs, not stable page URLs. Normalize
    // identity to the canonical page title so edits update one page record.
    const canonicalUrl = isWikiPage
      ? (() => {
          const pageUrl = new URL("https://wiki.indrastra.com/index.php");
          pageUrl.searchParams.set("title", wikiPageTitle);
          return pageUrl.toString();
        })()
      : url;
    articles.push({
      id: isWikiPage ? canonicalUrl : (identifier ?? url), source: "atom", source_id: options.sourceId, content_type: options.contentType,
      source_identifier: isWikiPage ? wikiPageTitle : identifier, title: wikiPageTitle,
      author: textValue(authorObject.name), publication_date: published ?? updated, updated_date: updated,
      abstract: textValue(entry.summary) ?? excerpt, content, url: canonicalUrl, categories, ark_identifier: null,
      source_datestamp: updated ?? published, last_harvested: harvestedAt, content_hash: null,
    });
  }
  return {
    articles, nextUrl: linkHref(feed.link, "next"),
    totalResults: numberValue(feed["openSearch:totalResults"]),
    startIndex: numberValue(feed["openSearch:startIndex"]),
    itemsPerPage: numberValue(feed["openSearch:itemsPerPage"]),
  };
}

function parseRss(channel: Record<string, unknown>, options: FeedParseOptions): ParsedFeedPage {
  const items = asArray<Record<string, unknown>>(channel.item as Record<string, unknown> | Record<string, unknown>[]);
  const articles: NormalizedArticle[] = [];
  const harvestedAt = options.harvestedAt ?? new Date().toISOString();
  for (const item of items) {
    const title = textValue(xmlField(item, "title"));
    const url = textValue(xmlField(item, "link")) ?? textValue(xmlField(item, "guid"));
    if (!title || !url || !url.startsWith("http")) continue;
    const content = textValue(xmlField(item, "encoded", ["content:encoded"])) ?? textValue(xmlField(item, "description"));
    const published = rssDate(xmlField(item, "pubDate") ?? xmlField(item, "date"));
    const identifier = textValue(xmlField(item, "guid")) ?? url;
    const cats = asArray(xmlField(item, "category") as string | string[]).map(textValue).filter((v): v is string => Boolean(v));
    articles.push({
      id: identifier, source: "rss", source_id: options.sourceId, content_type: options.contentType, source_identifier: identifier, title,
      author: textValue(xmlField(item, "creator") ?? xmlField(item, "author")), publication_date: published,
      updated_date: rssDate(item["atom:updated"]), abstract: htmlToText(textValue(item.description)).slice(0,1200),
      content, url, categories: cats, ark_identifier: null, source_datestamp: published,
      last_harvested: harvestedAt, content_hash: null,
    });
  }
  return { articles, nextUrl: null, totalResults: items.length, startIndex: null, itemsPerPage: items.length };
}

export function parseAtomFeed(xml: string, harvestedAt = new Date().toISOString()): ParsedFeedPage {
  return parseFeed(xml, { harvestedAt });
}

export function parseFeed(xml: string, options: FeedParseOptions = {}): ParsedFeedPage {
  const parsed = xmlParser.parse(xml) as Record<string, unknown>;
  if (parsed.feed) return parseAtom(parsed.feed as Record<string, unknown>, options);
  if (parsed.rss) {
    const rss = parsed.rss as Record<string, unknown>;
    return parseRss((rss.channel ?? {}) as Record<string, unknown>, options);
  }
  const rdfKey = Object.keys(parsed).find((key) => key === "RDF" || key.split(":").at(-1) === "RDF");
  if (rdfKey) {
    const rdf = parsed[rdfKey] as Record<string, unknown>;
    return parseRss(rdf, options);
  }
  throw new Error("Feed XML is neither recognized Atom nor RSS.");
}
