import { asArray, htmlToText, textValue, xmlParser } from "./xml";
import type { NormalizedArticle } from "./atom";

export type OaiPage = {
  articles: NormalizedArticle[];
  resumptionToken: string | null;
  error: string | null;
};

export type OaiParseOptions = {
  sourceId?: string;
  contentType?: string;
  harvestedAt?: string;
};

export function parseOaiPmh(xml: string, harvestedAtOrOptions: string | OaiParseOptions = new Date().toISOString()): OaiPage {
  const options: OaiParseOptions = typeof harvestedAtOrOptions === "string"
    ? { harvestedAt: harvestedAtOrOptions }
    : harvestedAtOrOptions;
  const harvestedAt = options.harvestedAt ?? new Date().toISOString();
  const sourceId = options.sourceId ?? "indrastra-oai";
  const contentType = options.contentType ?? "article";
  const parsed = xmlParser.parse(xml) as Record<string, unknown>;
  const root = (parsed["OAI-PMH"] ?? {}) as Record<string, unknown>;
  const error = root.error as Record<string, unknown> | undefined;
  if (error) {
    const code = textValue(error["@_code"]) ?? "OAI-PMH error";
    return { articles: [], resumptionToken: null, error: code };
  }

  const listRecords = (root.ListRecords ?? {}) as Record<string, unknown>;
  const records = asArray<Record<string, unknown>>(listRecords.record as Record<string, unknown> | Record<string, unknown>[]);
  const tokenObject = listRecords.resumptionToken as Record<string, unknown> | string | undefined;
  const token = textValue(tokenObject);

  const articles: NormalizedArticle[] = [];
  for (const record of records) {
    const header = (record.header ?? {}) as Record<string, unknown>;
    const metadata = (record.metadata ?? {}) as Record<string, unknown>;
    const dc = (metadata["oai_dc:dc"] ?? metadata.dc ?? {}) as Record<string, unknown>;

    const title = textValue(dc["dc:title"] ?? dc.title);
    const identifiers = asArray(dc["dc:identifier"] ?? dc.identifier).map(textValue);
    const url = identifiers.find((identifier) => identifier?.startsWith("http")) ?? null;
    if (!title || !url) continue;

    const identifier = textValue(header.identifier);
    const date = textValue(dc["dc:date"] ?? dc.date) ?? textValue(header.datestamp);
    const creator = textValue(dc["dc:creator"] ?? dc.creator);
    const description = textValue(dc["dc:description"] ?? dc.description);
    const fullText = description;
    const excerpt = htmlToText(description).slice(0, 1200);
    const setSpecs = asArray(header.setSpec as unknown as string | string[]).map(textValue).filter((value): value is string => Boolean(value));
    const subjects = asArray(dc["dc:subject"] ?? dc.subject).map(textValue).filter((value): value is string => Boolean(value));
    const categories = [...new Set([...setSpecs, ...subjects])];

    articles.push({
      id: identifier ?? url,
      source: "oai-pmh",
      source_id: sourceId,
      content_type: contentType,
      source_identifier: identifier,
      title,
      author: creator,
      publication_date: date,
      updated_date: textValue(header.datestamp),
      abstract: excerpt || null,
      content: fullText,
      url,
      categories,
      ark_identifier: null,
      source_datestamp: textValue(header.datestamp),
      last_harvested: harvestedAt,
      content_hash: null,
    });
  }

  return { articles, resumptionToken: token, error: null };
}
