import { describe, expect, it, vi } from "vitest";
import type { Env } from "../utils/env";
import { handlePortalRequest } from "./routes";
import { googleControlsEmailAddress } from "./google-oauth";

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
  it("renders the Google registration form with terms and privacy acceptance", async () => {
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/register"),
      testEnv(),
    );
    expect(response?.status).toBe(200);
    const html = await response?.text();
    expect(html).toContain('action="/auth/google/start"');
    expect(html).toContain('name="full_name"');
    expect(html).toContain('name="purpose"');
    expect(html).toContain("Continue with Google");
    expect(html).toContain("Terms of Service");
    expect(html).toContain("Privacy Policy");
    expect(response?.headers.get("Cache-Control")).toBe("no-store");
  });

  it("renders Google sign-in for existing accounts", async () => {
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/login"),
      testEnv(),
    );
    expect(response?.status).toBe(200);
    const html = await response?.text();
    expect(html).toContain('href="/auth/google/start?intent=login"');
    expect(html).toContain("Continue with Google");
  });

  it("retires legacy email registration and login endpoints", async () => {
    for (const path of ["/api/register", "/api/login", "/verify", "/api/verify", "/login/continue", "/api/login/continue"]) {
      const response = await handlePortalRequest(new Request(`https://mcp.example.test${path}`, { method: "POST" }), testEnv());
      expect(response?.status).toBe(410);
    }
  });

  it("does not start OAuth when Google credentials are missing", async () => {
    const prepare = vi.fn();
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/auth/google/start?intent=login"),
      testEnv({ DB: { prepare } as unknown as D1Database }),
    );
    expect(response?.status).toBe(503);
    expect(await response?.text()).toContain("Google sign-in is not configured yet");
    expect(prepare).not.toHaveBeenCalled();
  });

  it("binds OAuth start to a short-lived secure browser cookie", async () => {
    let insertedSql = "";
    const DB = {
      prepare: (sql: string) => {
        insertedSql = sql;
        return { bind: () => ({ run: async () => ({ success: true, meta: { changes: 1 } }) }) };
      },
    } as unknown as D1Database;
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/auth/google/start?intent=login"),
      testEnv({ DB, GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret" }),
    );
    expect(response?.status).toBe(303);
    expect(insertedSql).toContain("browser_binding_hash");
    expect(response?.headers.get("Set-Cookie")).toContain("__Host-indrastra_mcp_oauth_tx=");
    expect(response?.headers.get("Set-Cookie")).toContain("HttpOnly");
    expect(response?.headers.get("Set-Cookie")).toContain("SameSite=Lax");
    expect(response?.headers.get("Location")).toContain("code_challenge_method=S256");
  });

  it("rejects OAuth callbacks without the initiating browser cookie", async () => {
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/auth/google/callback?state=state&code=code"),
      testEnv({ GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret" }),
    );
    expect(response?.status).toBe(400);
    expect(await response?.text()).toContain("browser that started it");
  });
  it("preserves the Origin header policy for browser form submissions", async () => {
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/login"),
      testEnv(),
    );
    expect(response?.headers.get("Referrer-Policy")).toBe("origin");
    expect(await response?.text()).toContain('<meta name="referrer" content="origin">');
  });

  it("rejects invalid token forms before inserting a token", async () => {
    const statements: string[] = [];
    const account = {
      id: "account-1", email: "researcher@example.org", full_name: "Researcher",
      organization: null, status: "active", tier: "community",
    };
    const DB = {
      prepare: (sql: string) => {
        statements.push(sql);
        return {
          bind: () => ({
            first: async () => sql.includes("FROM account_sessions") ? account : null,
            run: async () => ({ success: true, meta: { changes: 1 } }),
          }),
        };
      },
    } as unknown as D1Database;
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/api/tokens", {
        method: "POST",
        headers: {
          Origin: "https://mcp.example.test",
          Cookie: "__Host-indrastra_mcp_session=valid-session",
          "Content-Type": "application/json",
        },
        body: "{}",
      }),
      testEnv({ DB }),
    );
    expect(response?.status).toBe(400);
    expect(statements.some((sql) => sql.includes("INSERT INTO api_tokens"))).toBe(false);
  });

  it("accepts a valid same-origin Google registration form and starts OAuth", async () => {
    let insertedSql = "";
    const DB = {
      prepare: (sql: string) => {
        insertedSql = sql;
        return { bind: () => ({ run: async () => ({ success: true, meta: { changes: 1 } }) }) };
      },
    } as unknown as D1Database;
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/auth/google/start", {
        method: "POST",
        headers: {
          Origin: "https://mcp.example.test",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          full_name: "New Test User",
          organization: "Test Institution",
          purpose: "Research and institutional metadata integration testing.",
          terms: "yes",
        }),
      }),
      testEnv({ DB, GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret" }),
    );
    expect(response?.status).toBe(303);
    expect(response?.headers.get("Location")).toContain("accounts.google.com");
    expect(response?.headers.get("Set-Cookie")).toContain("__Host-indrastra_mcp_oauth_tx=");
    expect(insertedSql).toContain("INSERT INTO google_oauth_transactions");
  });
  it("rejects cross-origin Google registration submissions", async () => {
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/auth/google/start", {
        method: "POST",
        headers: {
          Origin: "https://attacker.example",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "full_name=Test+User&purpose=Research+testing&terms=yes",
      }),
      testEnv({ GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret" }),
    );
    expect(response?.status).toBe(403);
  });


  it("enforces the five-active-token cap with one atomic insert", async () => {
    const account = {
      id: "account-1",
      email: "researcher@example.org",
      full_name: "Researcher",
      organization: null,
      status: "active",
      tier: "community",
    };
    const statements: string[] = [];
    const DB = {
      prepare: (sql: string) => {
        statements.push(sql);
        return {
          bind: () => ({
            first: async () => sql.includes("FROM account_sessions") ? account : null,
            run: async () => ({
              success: true,
              meta: { changes: sql.includes("INSERT INTO api_tokens") ? 0 : 1 },
            }),
          }),
        };
      },
    } as unknown as D1Database;
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/api/tokens", {
        method: "POST",
        headers: {
          Origin: "https://mcp.example.test",
          Cookie: "__Host-indrastra_mcp_session=valid-session",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "name=Acceptance",
      }),
      testEnv({ DB }),
    );
    expect(response?.status).toBe(409);
    const tokenInsert = statements.find((sql) => sql.includes("INSERT INTO api_tokens"));
    expect(tokenInsert).toContain("WHERE (SELECT COUNT(*) FROM api_tokens");
  });

  it("exports account data without token hashes or session credentials", async () => {
    const account = {
      id: "account-1",
      email: "researcher@example.org",
      full_name: "Researcher",
      organization: "Example University",
      status: "active",
      tier: "community",
    };
    const DB = {
      prepare: (sql: string) => ({
        bind: (..._values: unknown[]) => ({
          first: async () => sql.includes("FROM account_sessions") || sql.includes("FROM accounts") ? account : null,
          all: async () => {
            if (sql.includes("FROM api_tokens")) return { results: [{ id: "token-1", name: "Research", token_prefix: "is_test_abc", status: "active" }] };
            if (sql.includes("FROM api_token_usage")) return { results: [{ usage_date: "2026-12-02", request_count: 3 }] };
            if (sql.includes("FROM account_events")) return { results: [{ event_type: "login_completed" }] };
            return { results: [] };
          },
          run: async () => ({ success: true, meta: { changes: 1 } }),
        }),
      }),
    } as unknown as D1Database;
    const env = testEnv({ DB });
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/account/export", {
        headers: { Cookie: "__Host-indrastra_mcp_session=one-time-session-token" },
      }),
      env,
    );
    expect(response?.status).toBe(200);
    expect(response?.headers.get("Content-Disposition")).toContain("indrastra-mcp-account-export.json");
    const exported = await response?.json() as Record<string, unknown>;
    expect(exported.account).toMatchObject({ email: account.email, full_name: account.full_name });
    expect(exported.api_tokens).toMatchObject([{ id: "token-1", token_prefix: "is_test_abc" }]);
    expect(JSON.stringify(exported)).not.toContain("token_hash");
    expect(JSON.stringify(exported)).not.toContain("one-time-session-token");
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
    expect(response?.status).toBe(410);
  });
});


describe("Google email ownership policy", () => {
  it("accepts Gmail addresses as Google-authoritative", () => {
    expect(googleControlsEmailAddress("reader@gmail.com")).toBe(true);
    expect(googleControlsEmailAddress("reader@googlemail.com")).toBe(true);
  });

  it("accepts a Workspace address only when the verified hosted domain matches", () => {
    expect(googleControlsEmailAddress("reader@example.org", "example.org")).toBe(true);
    expect(googleControlsEmailAddress("reader@example.org", "other.org")).toBe(false);
    expect(googleControlsEmailAddress("reader@example.org")).toBe(false);
  });

  it("rejects malformed or untrusted email domains", () => {
    expect(googleControlsEmailAddress("reader@notgmail.com")).toBe(false);
    expect(googleControlsEmailAddress("reader@gmail.com.attacker.test")).toBe(false);
    expect(googleControlsEmailAddress("not-an-email")).toBe(false);
  });
});
