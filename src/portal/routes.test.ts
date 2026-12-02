import { describe, expect, it, vi } from "vitest";
import type { Env } from "../utils/env";
import { handlePortalRequest } from "./routes";

function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    DEPLOYMENT_STAGE: "staging",
    APP_BASE_URL: "https://mcp.example.test",
    TERMS_URL: "https://www.indrastra.com/p/legal-kit-copyright-indrastra-global.html",
    PRIVACY_URL: "https://www.indrastra.com/p/privacy-policy.html",
    ...overrides,
  };
}

describe("portal routes", () => {
  it("renders the registration form with terms and privacy acceptance", async () => {
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/register"),
      testEnv(),
    );
    expect(response?.status).toBe(200);
    const html = await response?.text();
    expect(html).toContain('action="/api/register"');
    expect(html).toContain("Work email");
    expect(html).toContain("Terms of Service");
    expect(html).toContain("Privacy Policy");
    expect(response?.headers.get("Cache-Control")).toBe("no-store");
  });

  it("renders the login form", async () => {
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/login"),
      testEnv(),
    );
    expect(response?.status).toBe(200);
    expect(await response?.text()).toContain('action="/api/login"');
  });

  it("does not create accounts when transactional email is not configured", async () => {
    const prepare = vi.fn();
    const env = testEnv({ DB: { prepare } as unknown as D1Database });
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/api/register", {
        method: "POST",
        headers: {
          Origin: "https://mcp.example.test",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "full_name=Test+User&email=test%40example.org&purpose=Research+testing&terms=yes",
      }),
      env,
    );
    expect(response?.status).toBe(503);
    expect(prepare).not.toHaveBeenCalled();
  });

  it("rejects cross-origin form submissions", async () => {
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/api/register", {
        method: "POST",
        headers: {
          Origin: "https://attacker.example",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "full_name=Test+User",
      }),
      testEnv(),
    );
    expect(response?.status).toBe(403);
  });

  it("returns null for non-portal routes", async () => {
    await expect(handlePortalRequest(
      new Request("https://mcp.example.test/mcp"),
      testEnv(),
    )).resolves.toBeNull();
  });

  it("returns 405 for unsupported portal methods", async () => {
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/api/register"),
      testEnv(),
    );
    expect(response?.status).toBe(405);
  });
});
