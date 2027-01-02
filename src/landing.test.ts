import { describe, expect, it } from "vitest";
import { buildLandingPage } from "./landing";

describe("public landing page", () => {
  const sources = [{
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
  }];

  it("renders the redesigned service overview, endpoint, tools, sources and account links", () => {
    const html = buildLandingPage("staging", sources);
    expect(html).toContain("Staging environment");
    expect(html).toContain("IndraStra &lt;Blog&gt;");
    expect(html).toContain("Every 6 hours");
    expect(html).toContain("Paused");
    expect(html).toContain("Registered source connectors");
    expect(html).toContain("Knowledge, connected to");
    expect(html).toContain("https://indrastra-mcp-staging.indrastra1.workers.dev/mcp");
    expect(html).toContain("Streamable HTTP");
    expect(html).toContain("Bearer token required");
    expect(html).toContain("search_indrastra");
    expect(html).toContain("get_article");
    expect(html).toContain("get_latest_articles");
    expect(html).toContain("get_harvest_status");
    expect(html).toContain("server_status");
    expect(html).toContain("OAuth 2.1 interoperability is not currently available.");
    expect(html).not.toContain("oauth-interoperability.md");
    expect(html).toContain("#0052D0");
    expect(html).toContain("#EFEFEF");
    expect(html).toContain("/brand/logo.png");
    expect(html).toContain("brand-tagline");
    expect(html).toContain('href="/register"');
    expect(html).toContain('href="/login"');
    expect(html).toContain('href="/service-status"');
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain("support@indrastra.com");
    expect(html).toContain('href="/health"');
    expect(html).toContain("2");
    expect(html).toContain("Available MCP tools");
  });

  it("provides a fallback when the Clipboard API is unavailable or denied", () => {
    const html = buildLandingPage("production", sources);
    expect(html).toContain("async function copyText(value)");
    expect(html).toContain("navigator.clipboard && window.isSecureContext");
    expect(html).toContain('document.execCommand("copy")');
    expect(html).toContain('button.textContent = copied ? "Copied" : "Copy unavailable"');
  });

  it("uses the production custom-domain MCP endpoint on the production landing page", () => {
    const html = buildLandingPage("production", sources);
    expect(html).toContain("https://mcp.indrastra.com/mcp");
    expect(html).not.toContain("https://indrastra-mcp-staging.indrastra1.workers.dev/mcp");
    expect(html.match(/https:\/\/mcp\.indrastra\.com\/mcp/g)).toHaveLength(3);
  });

  it("keeps staging and feature-branch references out of the production landing page", () => {
    const html = buildLandingPage("production", sources);
    expect(html.toLowerCase()).not.toContain("staging");
    expect(html).not.toContain("feature/google-oauth-production");
    expect(html).not.toContain("oauth-interoperability.md");
    expect(html).toContain("Authentication is provided through IndraStra API bearer tokens.");
    expect(html).toContain("https://github.com/indrastra/indrastra-mcp/tree/main/docs");
  });

  it("explains when email-dependent registration is not configured", () => {
    const html = buildLandingPage("staging", [], false);
    expect(html).toContain("Account registration and sign-in are temporarily unavailable");
    expect(html).toContain('href="/register"');
    expect(html).toContain('href="/login"');
    expect(html).toContain("0");
    expect(html).toContain("Registered sources");
  });

  it("renders a fallback when the registry is unavailable", () => {
    const html = buildLandingPage("development", []);
    expect(html).toContain("Source registry information is temporarily unavailable");
  });

  it("escapes source-controlled content in both source cards and registry table", () => {
    const html = buildLandingPage("staging", [{
      source_id: 'x"><script>alert(1)</script>',
      name: '<img src=x onerror=alert(1)>',
      source_type: "atom",
      enabled: 1,
      harvest_interval_hours: 6,
      content_type: '<script>alert(2)</script>',
      last_success_at: "not-a-date<script>alert(3)</script>",
    }]);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&lt;script&gt;alert(2)&lt;/script&gt;");
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    expect(html).not.toContain('<script>alert(2)</script>');
  });
});
