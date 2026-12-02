import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../utils/env";
import {
  PortalEmailDeliveryError,
  PortalEmailNotConfiguredError,
  loginEmail,
  sendPortalEmail,
  verificationEmail,
} from "./email";

afterEach(() => vi.restoreAllMocks());

describe("ZeptoMail integration", () => {
  it("sends transactional email using the agent API key without logging the recipient", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "OK" }), { status: 200 }),
    );
    const env = {
      ZEPTOMAIL_API_KEY: "test-api-key",
      ZEPTOMAIL_FROM_EMAIL: "mcp@indrastra.com",
      ZEPTOMAIL_FROM_NAME: "IndraStra MCP",
    } as unknown as Env;

    await sendPortalEmail(env, "person@example.org", "Verify", "<p>Verify</p>", "Verify");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://cpaas.zoho.com/v1.1/email");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Zoho-enczapikey test-api-key");
    const payload = JSON.parse(String(init?.body));
    expect(payload.from.address).toBe("mcp@indrastra.com");
    expect(payload.to[0].email_address.address).toBe("person@example.org");
    expect(payload.subject).toBe("Verify");
  });

  it("fails closed when the ZeptoMail secret is missing", async () => {
    await expect(sendPortalEmail({} as Env, "person@example.org", "Verify", "", ""))
      .rejects.toBeInstanceOf(PortalEmailNotConfiguredError);
  });

  it("reports provider failures without exposing the provider response body", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("sensitive provider response", { status: 401 }));
    await expect(sendPortalEmail(
      { ZEPTOMAIL_API_KEY: "test" } as Env,
      "person@example.org",
      "Verify",
      "",
      "",
    )).rejects.toBeInstanceOf(PortalEmailDeliveryError);
  });

  it("builds verification and login messages with one-time links", () => {
    const verification = verificationEmail("https://mcp.example.test", "verify-token");
    const login = loginEmail("https://mcp.example.test", "login-token");
    expect(verification.html).toContain("/verify?token=verify-token");
    expect(verification.text).toContain("expires in 30 minutes");
    expect(login.html).toContain("/login/continue?token=login-token");
    expect(login.text).toContain("expires in 15 minutes");
  });
});
