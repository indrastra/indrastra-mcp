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

  it("atomically records account-wide daily usage and per-token usage", async () => {
    const prepared: Array<{ sql: string; values: unknown[] }> = [];
    const batch = vi.fn().mockResolvedValue([]);
    const DB = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => {
          prepared.push({ sql, values });
          return { first: async () => ({ request_count: 1 }) };
        },
      }),
      batch,
    };
    await expect(recordApiTokenUsage({ DB } as unknown as Env, "token-1", "account-1", 10_000)).resolves.toBe(true);
    expect(prepared).toHaveLength(3);
    expect(prepared[0].sql).toContain("INSERT INTO account_daily_usage");
    expect(prepared[0].sql).toContain("RETURNING request_count");
    expect(prepared[0].values).toEqual(["account-1", expect.any(String), expect.any(String), 10_000]);
    expect(prepared[1].sql).toContain("UPDATE api_tokens SET last_used_at");
    expect(prepared[2].sql).toContain("INSERT INTO api_token_usage");
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch.mock.calls[0][0]).toHaveLength(2);
  });

  it("does not increment token usage when the account daily quota is exhausted", async () => {
    const prepared: string[] = [];
    const batch = vi.fn();
    const DB = {
      prepare: (sql: string) => ({
        bind: () => {
          prepared.push(sql);
          return { first: async () => null };
        },
      }),
      batch,
    };
    await expect(recordApiTokenUsage({ DB } as unknown as Env, "token-1", "account-1", 1)).resolves.toBe(false);
    expect(prepared).toHaveLength(1);
    expect(batch).not.toHaveBeenCalled();
  });
});
