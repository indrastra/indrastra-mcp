import { describe, expect, it } from "vitest";
import { buildStatusPage } from "./status";

describe("public operational status page", () => {
  it("renders index integrity, source state and recent harvest activity", () => {
    const html = buildStatusPage("staging", 3260, 3260, [{
      source_id: "indrastra-blog",
      name: "IndraStra <Global>",
      source_type: "atom",
      content_type: "article",
      enabled: 1,
      harvest_interval_hours: 6,
      last_success_at: "2026-12-02T18:00:00Z",
    }], [{
      source_id: "indrastra-blog",
      status: "success",
      started_at: "2026-12-02T18:00:00Z",
      completed_at: "2026-12-02T18:00:04Z",
      records_seen: 10,
      records_added: 0,
      records_updated: 0,
    }]);
    expect(html).toContain("Stage: staging");
    expect(html).toContain("indrastra-mcp-transparent.png");
    expect(html).toContain("Privacy policy");
    expect(html).toContain("3,260");
    expect(html).toContain("Counts match");
    expect(html).toContain("IndraStra &lt;Global&gt;");
    expect(html).toContain("Every 6 hours");
    expect(html).toContain("Recent harvest runs");
    expect(html).toContain("success");
  });

  it("uses per-source latest runs even when they are outside the recent activity window", () => {
    const html = buildStatusPage("staging", 10, 10, [{
      source_id: "oai-source",
      name: "OAI",
      source_type: "oai-pmh",
      content_type: "article",
      enabled: 1,
      harvest_interval_hours: 6,
      last_success_at: null,
    }], [{
      source_id: "blog-source",
      status: "success",
      started_at: "2026-12-03T00:00:00Z",
      completed_at: "2026-12-03T00:00:01Z",
      records_seen: 10,
      records_added: 10,
      records_updated: 0,
    }], [{
      source_id: "oai-source",
      status: "failed",
      started_at: "2026-12-02T18:00:00Z",
      completed_at: "2026-12-02T18:00:01Z",
      records_seen: 0,
      records_added: 0,
      records_updated: 0,
    }]);
    expect(html).toContain("failed");
    expect(html).not.toContain("No run recorded");
  });

  it("reports a mismatch when the full-text index count differs", () => {
    const html = buildStatusPage("staging", 10, 9, [], []);
    expect(html).toContain("Mismatch");
  });
});
