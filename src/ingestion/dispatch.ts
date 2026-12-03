import type { Env } from "../utils/env";
import { listRegisteredSources } from "./registry";
import { harvestRegistryFeed, harvestRegistryOaiPmh } from "./sync";

export type RegistryHarvestResult = {
  status: "success" | "failed" | "skipped";
  source_id: string;
  source_type: string;
  result?: unknown;
  error?: string;
};

const HARVEST_CONTROL_SOURCE = "control";
const HARVEST_CONTROL_SOURCE_ID = "global";
const HARVEST_LOCK_TTL_MS = 60 * 60 * 1000;
const HARVEST_CONTROL_INITIAL = JSON.stringify({
  paused: 0,
  lock_token: null,
  lock_expires_at: null,
});

export type HarvestControlState = {
  paused: boolean;
  locked: boolean;
  lock_expires_at: string | null;
};

async function ensureHarvestControlRow(env: Env): Promise<void> {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO harvest_state (source, source_id, checkpoint, updated_at) VALUES (?, ?, ?, ?)",
  ).bind(
    HARVEST_CONTROL_SOURCE,
    HARVEST_CONTROL_SOURCE_ID,
    HARVEST_CONTROL_INITIAL,
    new Date().toISOString(),
  ).run();
}

export async function getHarvestControlState(env: Env): Promise<HarvestControlState> {
  await ensureHarvestControlRow(env);
  const row = await env.DB.prepare(
    `SELECT
       COALESCE(json_extract(checkpoint, '$.paused'), 0) AS paused,
       json_extract(checkpoint, '$.lock_token') AS lock_token,
       json_extract(checkpoint, '$.lock_expires_at') AS lock_expires_at
     FROM harvest_state WHERE source = ? AND source_id = ?`,
  ).bind(HARVEST_CONTROL_SOURCE, HARVEST_CONTROL_SOURCE_ID)
    .first<{ paused: number; lock_token: string | null; lock_expires_at: string | null }>();
  const expiresAt = row?.lock_expires_at ? Date.parse(row.lock_expires_at) : Number.NaN;
  return {
    paused: Number(row?.paused ?? 0) === 1,
    locked: Boolean(row?.lock_token) && (!Number.isFinite(expiresAt) || expiresAt > Date.now()),
    lock_expires_at: row?.lock_expires_at ?? null,
  };
}

export async function isHarvestPaused(env: Env): Promise<boolean> {
  return (await getHarvestControlState(env)).paused;
}

export async function setHarvestPaused(env: Env, paused: boolean): Promise<void> {
  await ensureHarvestControlRow(env);
  await env.DB.prepare(
    `UPDATE harvest_state
     SET checkpoint = json_set(checkpoint, '$.paused', ?), updated_at = ?
     WHERE source = ? AND source_id = ?`,
  ).bind(paused ? 1 : 0, new Date().toISOString(), HARVEST_CONTROL_SOURCE, HARVEST_CONTROL_SOURCE_ID).run();
}

async function acquireHarvestLease(env: Env): Promise<string | null> {
  await ensureHarvestControlRow(env);
  const now = new Date();
  const nowIso = now.toISOString();
  const token = crypto.randomUUID();
  const expiresAt = new Date(now.getTime() + HARVEST_LOCK_TTL_MS).toISOString();
  const row = await env.DB.prepare(
    `UPDATE harvest_state
     SET checkpoint = json_set(checkpoint, '$.lock_token', ?, '$.lock_expires_at', ?), updated_at = ?
     WHERE source = ? AND source_id = ?
       AND COALESCE(json_extract(checkpoint, '$.paused'), 0) = 0
       AND (
         json_extract(checkpoint, '$.lock_token') IS NULL
         OR json_extract(checkpoint, '$.lock_expires_at') <= ?
       )
     RETURNING json_extract(checkpoint, '$.lock_token') AS lock_token`,
  ).bind(token, expiresAt, nowIso, HARVEST_CONTROL_SOURCE, HARVEST_CONTROL_SOURCE_ID, nowIso)
    .first<{ lock_token: string }>();
  return row?.lock_token === token ? token : null;
}

async function releaseHarvestLease(env: Env, token: string): Promise<void> {
  await env.DB.prepare(
    `UPDATE harvest_state
     SET checkpoint = json_set(checkpoint, '$.lock_token', NULL, '$.lock_expires_at', NULL), updated_at = ?
     WHERE source = ? AND source_id = ?
       AND json_extract(checkpoint, '$.lock_token') = ?`,
  ).bind(new Date().toISOString(), HARVEST_CONTROL_SOURCE, HARVEST_CONTROL_SOURCE_ID, token).run();
}

/**
 * Cron events can begin several seconds after their nominal boundary while
 * last_success_at is written at the end of the prior harvest. A small grace
 * avoids skipping an entire six-hour cycle when the event arrives just early.
 */
const SCHEDULE_EARLY_GRACE_MS = 60_000;

export function isSourceDue(source: { last_success_at?: string | null; harvest_interval_hours?: number | null }, now = Date.now()): boolean {
  if (!source.last_success_at) return true;
  const intervalHours = Math.max(1, Number(source.harvest_interval_hours) || 6);
  const lastSuccess = Date.parse(source.last_success_at);
  if (!Number.isFinite(lastSuccess)) return true;
  const intervalMs = intervalHours * 60 * 60 * 1000;
  return now - lastSuccess >= intervalMs - SCHEDULE_EARLY_GRACE_MS;
}

/**
 * The D1 control-row lease serializes scheduled and manual dispatch and gives
 * maintenance cutovers an atomic pause switch. The lease expires after five
 * minutes if a Worker invocation terminates before its finally block runs.
 */
export async function harvestRegisteredSources(env: Env, now = Date.now()): Promise<Record<string, RegistryHarvestResult>> {
  const leaseToken = await acquireHarvestLease(env);
  if (!leaseToken) {
    const control = await getHarvestControlState(env);
    return {
      __control__: {
        status: "skipped",
        source_id: "__control__",
        source_type: "control",
        error: control.paused ? "Harvest intake is paused for maintenance." : "Another harvest is already active.",
      },
    };
  }

  try {
    const sources = (await listRegisteredSources(env.DB, true)).filter((source) => isSourceDue(source, now));
    const results: Record<string, RegistryHarvestResult> = {};

    for (const source of sources) {
      const key = source.source_id;
      try {
        if (source.source_type === "oai-pmh") {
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
  } finally {
    try {
      await releaseHarvestLease(env, leaseToken);
    } catch (error) {
      console.error(JSON.stringify({
        event: "harvest_lease_release_failed",
        error_type: error instanceof Error ? error.name : "unknown",
      }));
    }
  }
}
