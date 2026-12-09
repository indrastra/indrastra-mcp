import { describe, expect, it } from "vitest";
import type { Env } from "../utils/env";
import { loginPage, registerPage } from "./pages";

function testEnv(values: Partial<Env> = {}): Env {
  return { DB: {} as D1Database, ...values } as Env;
}

describe("Google OAuth portal pages", () => {
  it("renders registration without depending on transactional email configuration", () => {
    const html = registerPage(testEnv());
    expect(html).toContain('action="/auth/google/start"');
    expect(html).toContain('name="full_name"');
    expect(html).toContain('name="purpose"');
    expect(html).toContain("Continue with Google");
    expect(html).toContain("Terms of Service");
    expect(html).toContain("Privacy Policy");
    expect(html).toContain("indrastra-mcp-transparent.png");
    expect(html).toContain("href=\"/privacy\"");
  });

  it("renders Google sign-in without depending on email-provider secrets", () => {
    const html = loginPage(testEnv());
    expect(html).toContain('href="/auth/google/start?intent=login"');
    expect(html).toContain("Continue with Google");
    expect(html).toContain("indrastra-mcp-transparent.png");
    expect(html).not.toContain("ZeptoMail");
    expect(html).not.toContain("cPaaS");
  });
});
