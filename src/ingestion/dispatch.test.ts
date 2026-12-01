import { beforeEach, describe, expect, it, vi } from "vitest";
import { harvestRegisteredSources } from "./dispatch";
import type { Env } from "../utils/env";

const { listRegisteredSources, harvestAtom, harvestRegistryFeed, harvestRegistryOaiPmh } = vi.hoisted(() => ({
  listRegisteredSources: vi.fn(),
  harvestAtom: vi.fn(),
  harvestRegistryFeed: vi.fn(),
  harvestRegistryOaiPmh: vi.fn(),
}));

vi.mock("./registry", () => ({ listRegisteredSources: (...args: unknown[]) => listRegisteredSources(...args) }));
vi.mock("./sync", () => ({
  harvestAtom: (...args: unknown[]) => harvestAtom(...args),
  harvestRegistryFeed: (...args: unknown[]) => harvestRegistryFeed(...args),
  harvestRegistryOaiPmh: (...args: unknown[]) => harvestRegistryOaiPmh(...args),
}));

const env = { DB: {} } as unknown as Env;

describe("registry harvest dispatcher", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("requests enabled sources only and routes source types", async () => {
    listRegisteredSources.mockResolvedValue([
      { source_id: "indrastra-blog", source_type: "atom", endpoint_url: "https://www.indrastra.com/feed", content_type: "article" },
      { source_id: "wiki-test", source_type: "atom", endpoint_url: "https://wiki.indrastra.com/feed", content_type: "wiki-page" },
      { source_id: "rss-test", source_type: "rss", endpoint_url: "https://www.indrastra.com/rss", content_type: "article" },
      { source_id: "oai-test", source_type: "oai-pmh", endpoint_url: "https://oai.indrastra.com/", content_type: "journal" },
      { source_id: "future", source_type: "future", endpoint_url: "https://indrastra.com/future", content_type: "unknown" },
    ]);
    harvestAtom.mockResolvedValue({ added: 1 });
    harvestRegistryFeed.mockResolvedValue({ added: 2 });
    harvestRegistryOaiPmh.mockResolvedValue({ added: 3 });

    const result = await harvestRegisteredSources(env);

    expect(listRegisteredSources).toHaveBeenCalledWith(env.DB, true);
    expect(harvestAtom).toHaveBeenCalledTimes(1);
    expect(harvestRegistryFeed).toHaveBeenCalledWith(env, "wiki-test", "atom", "https://wiki.indrastra.com/feed", "wiki-page");
    expect(harvestRegistryFeed).toHaveBeenCalledWith(env, "rss-test", "rss", "https://www.indrastra.com/rss", "article");
    expect(harvestRegistryOaiPmh).toHaveBeenCalledWith(env, "oai-test", "https://oai.indrastra.com/", "journal");
    expect(result.future.status).toBe("skipped");
    expect(result["indrastra-blog"].status).toBe("success");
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
