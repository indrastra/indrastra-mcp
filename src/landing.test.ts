import { describe, expect, it } from "vitest";
import { buildLandingPage } from "./landing";

describe("public landing page", () => {
  it("renders the official logo, brand palette, source coverage, support, docs, limitations and health links", () => {
    const html = buildLandingPage("staging", [{
      source_id: "blog",
      name: "IndraStra <Blog>",
      source_type: "atom",
      enabled: 1,
      harvest_interval_hours: 6,
      content_type: "article",
      last_success_at: "2026-12-01T10:00:00Z",
    }, {
      source_id: "wiki",
      name: "Wiki@IndraStra",
      source_type: "atom",
      enabled: 0,
      harvest_interval_hours: 6,
      content_type: "wiki-page",
      last_success_at: null,
    }]);
    expect(html).toContain("Stage: staging");
    expect(html).toContain("IndraStra &lt;Blog&gt;");
    expect(html).toContain("Every 6 hours");
    expect(html).toContain("Not currently harvested");
    expect(html).toContain("Source coverage and refresh schedule");
    expect(html).toContain("#0052D0");
    expect(html).toContain("#EFEFEF");
    expect(html).toContain("indrastra-mcp-transparent.png");
    expect(html).toContain("href=\"/register\"");
    expect(html).toContain("href=\"/login\"");
    expect(html).toContain("href=\"/service-status\"");
    expect(html).toContain("Limitations");
    expect(html).toContain("support@indrastra.com");
    expect(html).toContain("/health");
    expect(html).toContain("/mcp");
  });

  it("explains when email-dependent registration is not configured", () => {
    const html = buildLandingPage("staging", [], false);
    expect(html).toContain("Registration and sign-in are temporarily unavailable");
    expect(html).toContain('href="/register"');
    expect(html).toContain('href="/login"');
  });

  it("renders a fallback when the registry is unavailable", () => {
    const html = buildLandingPage("development", []);
    expect(html).toContain("Source registry information is temporarily unavailable");
  });
});
