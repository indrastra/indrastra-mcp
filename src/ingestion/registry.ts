export type RegisteredSource = {
  source_id: string;
  name: string;
  source_type: "atom" | "rss" | "oai-pmh";
  endpoint_url: string;
  enabled: number;
  priority: number;
  harvest_interval_hours: number;
  content_type: string;
  metadata_json: string;
  last_success_at: string | null;
};

/**
 * Lower numeric priority wins. A same-source refresh is always allowed.
 * Unregistered sources receive a low precedence default (1000).
 */
export function shouldReplaceSource(existingSourceId: string, incomingSourceId: string, existingPriority: number, incomingPriority: number): boolean {
  if (existingSourceId === incomingSourceId) return true;
  return incomingPriority < existingPriority;
}

export type PrioritizedRecord = {
  url: string;
  source: "atom" | "rss" | "oai-pmh";
  source_id?: string;
};

/** Select one canonical record per URL; lower numeric priority wins, ties keep first-seen. */
export function selectPreferredRecords<T extends PrioritizedRecord>(
  records: T[],
  priorityBySourceId: Map<string, number>,
): T[] {
  const sourceIdFor = (record: PrioritizedRecord) =>
    record.source_id ?? (record.source === "oai-pmh" ? "indrastra-oai" : "indrastra-blog");
  const preferred = new Map<string, T>();
  for (const record of records) {
    const current = preferred.get(record.url);
    if (!current || (priorityBySourceId.get(sourceIdFor(record)) ?? 1000) <
      (priorityBySourceId.get(sourceIdFor(current)) ?? 1000)) {
      preferred.set(record.url, record);
    }
  }
  return [...preferred.values()];
}

export async function listRegisteredSources(db: D1Database, enabledOnly = false): Promise<RegisteredSource[]> {
  const where = enabledOnly ? "WHERE s.enabled = 1" : "";
  const result = await db.prepare(
    `SELECT s.source_id, s.name, s.source_type, s.endpoint_url, s.enabled, s.priority, s.harvest_interval_hours, s.content_type, s.metadata_json,
            (SELECT MAX(h.last_success_at) FROM harvest_state h WHERE h.source_id = s.source_id) AS last_success_at
     FROM sources s ${where} ORDER BY s.priority, s.source_id`,
  ).all<RegisteredSource>();
  return result.results;
}

export async function getRegisteredSource(db: D1Database, sourceId: string): Promise<RegisteredSource | null> {
  return db.prepare(
    `SELECT s.source_id, s.name, s.source_type, s.endpoint_url, s.enabled, s.priority, s.harvest_interval_hours, s.content_type, s.metadata_json,
            (SELECT MAX(h.last_success_at) FROM harvest_state h WHERE h.source_id = s.source_id) AS last_success_at
     FROM sources s WHERE s.source_id = ?`,
  ).bind(sourceId).first<RegisteredSource>();
}
