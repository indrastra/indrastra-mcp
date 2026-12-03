import { describe, expect, it } from "vitest";
import type { Env } from "../utils/env";
import { loginPage, registerPage } from "./pages";

function testEnv(values: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    ...values,
  } as Env;
}

describe("portal email configuration state", () => {
  it("enables registration and sign-in when the cPaaS key is configured", () => {
    const env = testEnv({ CPAAS_API_KEY: "configured-test-key" });
    const registration = registerPage(env);
    const login = loginPage(env);

    expect(registration).toContain('name="full_name"');
    expect(registration).not.toContain('name="full_name" autocomplete="name" maxlength="120" required disabled');
    expect(registration).not.toContain("transactional email is being configured");
    expect(login).not.toContain('name="email" type="email" autocomplete="email" maxlength="254" required disabled');
    expect(login).not.toContain("transactional email is being configured");
  });

  it("keeps legacy staging-secret compatibility", () => {
    const env = testEnv({ ZEPTOMAIL_API_KEY: "legacy-test-key" });
    expect(registerPage(env)).not.toContain("transactional email is being configured");
    expect(loginPage(env)).not.toContain("transactional email is being configured");
  });

  it("disables registration and sign-in when no email key is configured", () => {
    const env = testEnv();
    expect(registerPage(env)).toContain("transactional email is being configured");
    expect(loginPage(env)).toContain("transactional email is being configured");
  });
});
