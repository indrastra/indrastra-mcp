import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../utils/env";
import { authenticateApiToken, createSession, recordApiTokenUsage } from "./auth";
import { sha256 } from "./security";

afterEach(() => vi.restoreAllMocks());

describe("portal authentication", () => {
  it("stores only a hash of the newly created browser session token", async () => {
    const run = vi.fn().mockResolvedValue({ success: true, meta: { changes: 1 } });
    let boundValues: unknown[] = [];
    const DB = {
      prepare: vi.fn(() => ({
        bind: (...values: unknown[]) => {
          boundValues = values;
          return { run };
        },
      })),
    };
    const cookie = await createSession({ DB } as unknown as Env, "account-1");
    const rawToken = /__Host-indrastra_mcp_session=([^;]+)/.exec(cookie)?.[1];
    expect(rawToken).toBeTruthy();
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(boundValues[1]).toBe("account-1");
    expect(boundValues[2]).toBe(await sha256(decodeURIComponent(rawToken!)));
    expect(boundValues[2]).not.toBe(decodeURIComponent(rawToken!));
  });

  it("authenticates only active tokens using a SHA-256 hash", async () => {
    const raw = "is_test_" + "a".repeat(43);
    const first = vi.fn().mockResolvedValue({ id: "token-1", account_id: "account-1", tier: "community" });
    let queryHash = "";
    const DB = {
      prepare: vi.fn(() => ({
        bind: (hash: string) => {
          queryHash = hash;
          return { first };
        },
      })),
    };
    const request = new Request("https://mcp.example.test/mcp", {
      headers: { Authorization: `Bearer ${raw}` },
    });
    const result = await authenticateApiToken(request, { DB } as unknown as Env);
    expect(result).toMatchObject({ id: "token-1", account_id: "account-1", tier: "community" });
    expect(queryHash).toBe(await sha256(raw));
    expect(queryHash).not.toBe(raw);
  });

  it("records daily usage and last-used timestamps in one D1 batch", async () => {
    const batch = vi.fn().mockResolvedValue([]);
    const prepared: Array<{ sql: string; values: unknown[] }> = [];
    const DB = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => {
          prepared.push({ sql, values });
          return { sql, values };
        },
      }),
      batch,
    };
    await recordApiTokenUsage({ DB } as unknown as Env, "token-1");
    expect(batch).toHaveBeenCalledTimes(1);
    expect(prepared).toHaveLength(2);
    expect(prepared[0].sql).toContain("UPDATE api_tokens SET last_used_at");
    expect(prepared[1].sql).toContain("ON CONFLICT(token_id, usage_date) DO UPDATE");
    expect(prepared[1].values[0]).toBe("token-1");
  });
});
