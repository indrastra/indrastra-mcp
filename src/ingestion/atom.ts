import { asArray, htmlToText, textValue, xmlParser } from "./xml";

export type NormalizedArticle = {
  id: string;
  source: "atom" | "oai-pmh";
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
};

type ParsedAtomPage = {
  articles: NormalizedArticle[];
  nextUrl: string | null;
  totalResults: number | null;
  startIndex: number | null;
  itemsPerPage: number | null;
};

function linkHref(link: unknown, relation?: string): string | null {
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

export function parseAtomFeed(xml: string, harvestedAt = new Date().toISOString()): ParsedAtomPage {
  const parsed = xmlParser.parse(xml) as Record<string, unknown>;
  const feed = (parsed.feed ?? {}) as Record<string, unknown>;
  const entries = asArray<Record<string, unknown>>(feed.entry as Record<string, unknown> | Record<string, unknown>[]);
  const articles: NormalizedArticle[] = [];

  for (const entry of entries) {
    const title = textValue(entry.title);
    const url = linkHref(entry.link, "alternate") ?? linkHref(entry.link);
    if (!title || !url) continue;

    const authorObject = (entry.author ?? {}) as Record<string, unknown>;
    const content = textValue(entry.content) ?? textValue(entry.summary);
    const published = textValue(entry.published);
    const updated = textValue(entry.updated);
    const contentExcerpt = htmlToText(content).slice(0, 1200);
    const categories = asArray<Record<string, unknown>>(entry.category as Record<string, unknown> | Record<string, unknown>[])
      .map((category) => textValue(category["@_term"]))
      .filter((term): term is string => Boolean(term));

    const sourceId = textValue(entry.id);
    articles.push({
      id: sourceId ?? url,
      source: "atom",
      source_identifier: sourceId,
      title,
      author: textValue(authorObject.name),
      publication_date: published ?? updated,
      updated_date: updated,
      abstract: textValue(entry.summary) ?? contentExcerpt,
      content,
      url,
      categories,
      ark_identifier: null,
      source_datestamp: updated ?? published,
      last_harvested: harvestedAt,
      content_hash: null,
    });
  }

  return {
    articles,
    nextUrl: linkHref(feed.link, "next"),
    totalResults: numberValue(feed["openSearch:totalResults"]),
    startIndex: numberValue(feed["openSearch:startIndex"]),
    itemsPerPage: numberValue(feed["openSearch:itemsPerPage"]),
  };
}
