import type { Env } from "../utils/env";
import { listRegisteredSources } from "./registry";
import { harvestAtom, harvestOaiPmh, harvestRegistryFeed, harvestRegistryOaiPmh } from "./sync";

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
export async function harvestRegisteredSources(env: Env): Promise<Record<string, RegistryHarvestResult>> {
  const sources = await listRegisteredSources(env.DB, true);
  const results: Record<string, RegistryHarvestResult> = {};

  for (const source of sources) {
    const key = source.source_id;
    try {
      if (source.source_type === "atom" && source.source_id === "indrastra-blog") {
        results[key] = { status: "success", source_id: key, source_type: source.source_type, result: await harvestAtom(env) };
      } else if (source.source_type === "oai-pmh" && source.source_id === "indrastra-oai") {
        results[key] = { status: "success", source_id: key, source_type: source.source_type, result: await harvestOaiPmh(env) };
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
