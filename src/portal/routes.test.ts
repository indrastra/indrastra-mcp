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
    expect(html).toContain("Registration is temporarily unavailable");
    expect(html).toContain('type="submit" disabled');
    expect(response?.headers.get("Cache-Control")).toBe("no-store");
  });

  it("renders the login form", async () => {
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/login"),
      testEnv(),
    );
    expect(response?.status).toBe(200);
    const html = await response?.text();
    expect(html).toContain('action="/api/login"');
    expect(html).toContain("Sign-in is temporarily unavailable");
    expect(html).toContain('type="submit" disabled');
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

  it("does not reveal an existing account when sign-in email delivery fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("unauthorized", { status: 401 }));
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
      prepare: (sql: string) => ({
        bind: () => ({
          first: async () => sql.includes("FROM accounts WHERE email") ? account : null,
          run: async () => {
            statements.push(sql);
            return { success: true, meta: { changes: 1 } };
          },
        }),
      }),
    } as unknown as D1Database;
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/api/login", {
        method: "POST",
        headers: {
          Origin: "https://mcp.example.test",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "email=researcher%40example.org",
      }),
      testEnv({ DB, ZEPTOMAIL_API_KEY: "test-secret" }),
    );
    expect(response?.status).toBe(202);
    expect(await response?.text()).toContain("If an active account exists");
    expect(statements.some((sql) => sql.includes("id != ?"))).toBe(false);
  });

  it("consumes previous sign-in links only after replacement email is accepted", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("accepted", { status: 200 }));
    const account = {
      id: "account-1", email: "researcher@example.org", full_name: "Researcher",
      organization: null, status: "active", tier: "community",
    };
    const statements: string[] = [];
    const DB = {
      prepare: (sql: string) => ({
        bind: () => ({
          first: async () => sql.includes("FROM accounts WHERE email") ? account : null,
          run: async () => {
            statements.push(sql);
            return { success: true, meta: { changes: 1 } };
          },
        }),
      }),
    } as unknown as D1Database;
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/api/login", {
        method: "POST",
        headers: {
          Origin: "https://mcp.example.test",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "email=researcher%40example.org",
      }),
      testEnv({ DB, ZEPTOMAIL_API_KEY: "test-secret" }),
    );
    expect(response?.status).toBe(202);
    expect(statements.some((sql) => sql.includes("id != ?"))).toBe(true);
  });

  it("keeps a delivered sign-in link valid when the audit write fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("accepted", { status: 200 }));
    const account = {
      id: "account-1", email: "researcher@example.org", full_name: "Researcher",
      organization: null, status: "active", tier: "community",
    };
    const statements: string[] = [];
    const DB = {
      prepare: (sql: string) => ({
        bind: () => ({
          first: async () => sql.includes("FROM accounts WHERE email") ? account : null,
          run: async () => {
            statements.push(sql);
            if (sql.includes("INSERT INTO account_events")) throw new Error("audit storage unavailable");
            return { success: true, meta: { changes: 1 } };
          },
        }),
      }),
    } as unknown as D1Database;
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/api/login", {
        method: "POST",
        headers: {
          Origin: "https://mcp.example.test",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "email=researcher%40example.org",
      }),
      testEnv({ DB, ZEPTOMAIL_API_KEY: "test-secret" }),
    );
    expect(response?.status).toBe(202);
    expect(statements.some((sql) => sql.includes("id != ?"))).toBe(true);
    expect(statements.some((sql) => sql.includes("UPDATE email_action_tokens") && sql.includes("WHERE id = ?"))).toBe(false);
  });

  it("uses the same sign-in response when no account exists", async () => {
    const prepare = vi.fn(() => ({
      bind: () => ({ first: async () => null }),
    }));
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/api/login", {
        method: "POST",
        headers: {
          Origin: "https://mcp.example.test",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "email=unknown%40example.org",
      }),
      testEnv({ DB: { prepare } as unknown as D1Database, ZEPTOMAIL_API_KEY: "test-secret" }),
    );
    expect(response?.status).toBe(202);
    expect(await response?.text()).toContain("If an active account exists");
  });

  it("rejects portal form bodies larger than 8 KB", async () => {
    const prepare = vi.fn();
    const body = new URLSearchParams({ email: `${"a".repeat(9000)}@example.org` }).toString();
    const response = await handlePortalRequest(
      new Request("https://mcp.example.test/api/login", {
        method: "POST",
        headers: {
          Origin: "https://mcp.example.test",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
      }),
      testEnv({ DB: { prepare } as unknown as D1Database, ZEPTOMAIL_API_KEY: "test-secret" }),
    );
    expect(response?.status).toBe(400);
    expect(prepare).not.toHaveBeenCalled();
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
    expect(response?.status).toBe(405);
  });
});
