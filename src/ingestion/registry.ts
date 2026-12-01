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
};

/**
 * Lower numeric priority wins. A same-source refresh is always allowed.
 * Unregistered sources receive a low precedence default (1000).
 */
export function shouldReplaceSource(existingSourceId: string, incomingSourceId: string, existingPriority: number, incomingPriority: number): boolean {
  if (existingSourceId === incomingSourceId) return true;
  return incomingPriority < existingPriority;
}

export async function listRegisteredSources(db: D1Database, enabledOnly = false): Promise<RegisteredSource[]> {
  const where = enabledOnly ? "WHERE enabled = 1" : "";
  const result = await db.prepare(
    `SELECT source_id, name, source_type, endpoint_url, enabled, priority, harvest_interval_hours, content_type, metadata_json
     FROM sources ${where} ORDER BY priority, source_id`,
  ).all<RegisteredSource>();
  return result.results;
}

export async function getRegisteredSource(db: D1Database, sourceId: string): Promise<RegisteredSource | null> {
  return db.prepare(
    "SELECT source_id, name, source_type, endpoint_url, enabled, priority, harvest_interval_hours, content_type, metadata_json FROM sources WHERE source_id = ?",
  ).bind(sourceId).first<RegisteredSource>();
}
