import { beforeEach, describe, expect, it, vi } from "vitest";
import { harvestRegisteredSources, isSourceDue } from "./dispatch";
import type { Env } from "../utils/env";

const { listRegisteredSources, harvestRegistryFeed, harvestRegistryOaiPmh } = vi.hoisted(() => ({
  listRegisteredSources: vi.fn(),
  harvestRegistryFeed: vi.fn(),
  harvestRegistryOaiPmh: vi.fn(),
}));

vi.mock("./registry", () => ({ listRegisteredSources: (...args: unknown[]) => listRegisteredSources(...args) }));
vi.mock("./sync", () => ({
  harvestRegistryFeed: (...args: unknown[]) => harvestRegistryFeed(...args),
  harvestRegistryOaiPmh: (...args: unknown[]) => harvestRegistryOaiPmh(...args),
}));

const env = {
  DB: {
    prepare: (sql: string) => ({
      bind: (...values: unknown[]) => ({
        run: async () => ({ success: true, meta: { changes: 1 } }),
        first: async () => sql.includes("RETURNING json_extract(checkpoint, '$.lock_token') AS lock_token")
          ? { lock_token: values[0] }
          : null,
      }),
    }),
  },
} as unknown as Env;

describe("source interval scheduling", () => {
  const now = Date.parse("2026-12-02T12:00:00.000Z");
  it("runs sources with no successful harvest", () => expect(isSourceDue({ last_success_at: null, harvest_interval_hours: 6 }, now)).toBe(true));
  it("waits until the configured interval has elapsed", () => {
    expect(isSourceDue({ last_success_at: "2026-12-02T07:00:00.000Z", harvest_interval_hours: 6 }, now)).toBe(false);
    expect(isSourceDue({ last_success_at: "2026-12-02T05:59:59.000Z", harvest_interval_hours: 6 }, now)).toBe(true);
  });
  it("allows up to one minute of Cron scheduling jitter", () => {
    expect(isSourceDue({
      last_success_at: "2026-12-02T18:00:59.857Z",
      harvest_interval_hours: 6,
    }, Date.parse("2026-12-03T00:00:33.423Z"))).toBe(true);
  });
  it("does not run sources more than one minute before their interval", () => {
    expect(isSourceDue({
      last_success_at: "2026-12-02T18:02:00.000Z",
      harvest_interval_hours: 6,
    }, Date.parse("2026-12-03T00:00:00.000Z"))).toBe(false);
  });
  it("treats invalid timestamps as due", () => expect(isSourceDue({ last_success_at: "invalid", harvest_interval_hours: 6 }, now)).toBe(true));
});

describe("registry harvest dispatcher", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not dispatch new harvests while maintenance is paused", async () => {
    const pausedEnv = {
      DB: {
        prepare: (sql: string) => ({
          bind: (...values: unknown[]) => ({
            run: async () => ({ success: true, meta: { changes: 1 } }),
            first: async () => {
              if (sql.includes("RETURNING json_extract(checkpoint, '$.lock_token') AS lock_token")) return null;
              if (sql.includes("COALESCE(json_extract(checkpoint, '$.paused'), 0) AS paused")) {
                return { paused: 1, lock_token: null, lock_expires_at: null };
              }
              return null;
            },
          }),
        }),
      },
    } as unknown as Env;

    const result = await harvestRegisteredSources(pausedEnv);
    expect(result.__control__.status).toBe("skipped");
    expect(result.__control__.error).toContain("paused");
    expect(listRegisteredSources).not.toHaveBeenCalled();
  });

  it("requests enabled sources only and routes source types", async () => {
    listRegisteredSources.mockResolvedValue([
      { source_id: "indrastra-blog", source_type: "atom", endpoint_url: "https://www.indrastra.com/feed", content_type: "article" },
      { source_id: "wiki-test", source_type: "atom", endpoint_url: "https://wiki.indrastra.com/feed", content_type: "wiki-page" },
      { source_id: "rss-test", source_type: "rss", endpoint_url: "https://www.indrastra.com/rss", content_type: "article" },
      { source_id: "oai-test", source_type: "oai-pmh", endpoint_url: "https://oai.indrastra.com/", content_type: "journal" },
      { source_id: "future", source_type: "future", endpoint_url: "https://indrastra.com/future", content_type: "unknown" },
    ]);
    harvestRegistryFeed.mockResolvedValue({ added: 2 });
    harvestRegistryOaiPmh.mockResolvedValue({ added: 3 });

    const result = await harvestRegisteredSources(env);

    expect(listRegisteredSources).toHaveBeenCalledWith(env.DB, true);
    expect(harvestRegistryFeed).toHaveBeenCalledWith(env, "indrastra-blog", "atom", "https://www.indrastra.com/feed", "article");
    expect(harvestRegistryFeed).toHaveBeenCalledWith(env, "wiki-test", "atom", "https://wiki.indrastra.com/feed", "wiki-page");
    expect(harvestRegistryFeed).toHaveBeenCalledWith(env, "rss-test", "rss", "https://www.indrastra.com/rss", "article");
    expect(harvestRegistryOaiPmh).toHaveBeenCalledWith(env, "oai-test", "https://oai.indrastra.com/", "journal");
    expect(result.future.status).toBe("skipped");
    expect(result["indrastra-blog"].status).toBe("success");
  });

  it("skips sources whose configured interval has not elapsed", async () => {
    listRegisteredSources.mockResolvedValue([
      { source_id: "recent", source_type: "rss", endpoint_url: "https://www.indrastra.com/recent", content_type: "article", harvest_interval_hours: 6, last_success_at: "2026-12-02T11:00:00.000Z" },
      { source_id: "due", source_type: "rss", endpoint_url: "https://www.indrastra.com/due", content_type: "article", harvest_interval_hours: 6, last_success_at: "2026-12-02T05:00:00.000Z" },
    ]);
    harvestRegistryFeed.mockResolvedValue({ added: 1 });

    const result = await harvestRegisteredSources(env, Date.parse("2026-12-02T12:00:00.000Z"));

    expect(result.recent).toBeUndefined();
    expect(result.due.status).toBe("success");
    expect(harvestRegistryFeed).toHaveBeenCalledTimes(1);
  });

  it("allows a failed source to recover on the next scheduled dispatch", async () => {
    listRegisteredSources.mockResolvedValue([
      { source_id: "recovering", source_type: "rss", endpoint_url: "https://www.indrastra.com/recovering", content_type: "article" },
    ]);
    harvestRegistryFeed.mockRejectedValueOnce(new Error("temporary network failure"))
      .mockResolvedValueOnce({ added: 1 });

    const failed = await harvestRegisteredSources(env);
    const recovered = await harvestRegisteredSources(env);

    expect(failed.recovering.status).toBe("failed");
    expect(recovered.recovering.status).toBe("success");
    expect(harvestRegistryFeed).toHaveBeenCalledTimes(2);
  });

  it("isolates source failures so later sources still run", async () => {
    listRegisteredSources.mockResolvedValue([
      { source_id: "bad", source_type: "rss", endpoint_url: "https://www.indrastra.com/bad", content_type: "article" },
      { source_id: "good", source_type: "rss", endpoint_url: "https://www.indrastra.com/good", content_type: "article" },
    ]);
    harvestRegistryFeed.mockRejectedValueOnce(new Error("simulated failure")).mockResolvedValueOnce({ added: 1 });

    const result = await harvestRegisteredSources(env);

    expect(result.bad.status).toBe("failed");
    expect(result.good.status).toBe("success");
    expect(harvestRegistryFeed).toHaveBeenCalledTimes(2);
  });
});
