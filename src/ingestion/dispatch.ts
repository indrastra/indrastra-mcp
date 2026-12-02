import type { Env } from "../utils/env";
import { listRegisteredSources } from "./registry";
import { harvestAtom, harvestRegistryFeed, harvestRegistryOaiPmh } from "./sync";

export type RegistryHarvestResult = {
  status: "success" | "failed" | "skipped";
  source_id: string;
  source_type: string;
  result?: unknown;
  error?: string;
};

/**
 * Registry-driven dispatch for the existing validated IndraStra adapters.
 * Sources with new/unknown IDs or types fail closed until their adapter is
 * implemented and endpoint validation is completed.
 */
export function isSourceDue(source: { last_success_at?: string | null; harvest_interval_hours?: number | null }, now = Date.now()): boolean {
  if (!source.last_success_at) return true;
  const intervalHours = Math.max(1, Number(source.harvest_interval_hours) || 6);
  const lastSuccess = Date.parse(source.last_success_at);
  if (!Number.isFinite(lastSuccess)) return true;
  return now - lastSuccess >= intervalHours * 60 * 60 * 1000;
}

export async function harvestRegisteredSources(env: Env, now = Date.now()): Promise<Record<string, RegistryHarvestResult>> {
  const sources = (await listRegisteredSources(env.DB, true)).filter((source) => isSourceDue(source, now));
  const results: Record<string, RegistryHarvestResult> = {};

  for (const source of sources) {
    const key = source.source_id;
    try {
      if (source.source_type === "atom" && source.source_id === "indrastra-blog") {
        results[key] = { status: "success", source_id: key, source_type: source.source_type, result: await harvestAtom(env) };
      } else if (source.source_type === "oai-pmh") {
        results[key] = { status: "success", source_id: key, source_type: source.source_type, result: await harvestRegistryOaiPmh(env, key, source.endpoint_url, source.content_type) };
      } else if (source.source_type === "atom" || source.source_type === "rss") {
        results[key] = { status: "success", source_id: key, source_type: source.source_type, result: await harvestRegistryFeed(env, key, source.source_type, source.endpoint_url, source.content_type) };
      } else {
        results[key] = {
          status: "skipped",
          source_id: key,
          source_type: source.source_type,
          error: "No validated adapter is available for this registry entry. Source remains unharvested.",
        };
      }
    } catch (error) {
      results[key] = { status: "failed", source_id: key, source_type: source.source_type, error: String(error) };
      console.error(JSON.stringify({ event: "registry_source_harvest_failed", source_id: key, error: String(error) }));
    }
  }

  return results;
}
