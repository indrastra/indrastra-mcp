import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../utils/env";
import {
  accountActivatedEmail,
  PortalEmailDeliveryError,
  PortalEmailNotConfiguredError,
  loginEmail,
  quotaAlertEmail,
  securityNotificationEmail,
  sendPortalEmail,
  tokenCreatedEmail,
  tokenRevokedEmail,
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
    expect(url).toBe("https://api.zeptomail.com/v1.1/email");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Zoho-enczapikey test-api-key");
    const payload = JSON.parse(String(init?.body));
    expect(payload.from.address).toBe("mcp@indrastra.com");
    expect(payload.to[0].email_address.address).toBe("person@example.org");
    expect(payload.subject).toBe("Verify");
  });

  it("supports the configured regional ZeptoMail endpoint", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    await sendPortalEmail({
      ZEPTOMAIL_API_KEY: "test-api-key",
      ZEPTOMAIL_API_URL: "https://api.zeptomail.in/v1.1/email",
    } as Env, "person@example.org", "Verify", "", "");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.zeptomail.in/v1.1/email");
  });

  it("rejects unapproved or non-HTTPS email endpoints", async () => {
    await expect(sendPortalEmail({
      ZEPTOMAIL_API_KEY: "test-api-key",
      ZEPTOMAIL_API_URL: "https://attacker.example/v1.1/email",
    } as Env, "person@example.org", "Verify", "", ""))
      .rejects.toThrow("Invalid ZeptoMail API endpoint configuration.");
  });

  it("fails closed when the ZeptoMail secret is missing", async () => {
    await expect(sendPortalEmail({} as Env, "person@example.org", "Verify", "", ""))
      .rejects.toBeInstanceOf(PortalEmailNotConfiguredError);
  });

  it("retries transient failures with the same idempotency key", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("temporary failure", { status: 503 }))
      .mockResolvedValueOnce(new Response("accepted", { status: 200 }));
    await sendPortalEmail({
      ZEPTOMAIL_API_KEY: "test-api-key",
    } as Env, "person@example.org", "Verify", "<p>Verify</p>", "Verify");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    const second = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(first.idempotency_key).toBeTruthy();
    expect(first.idempotency_key).toBe(second.idempotency_key);
  });

  it("retries when reading a transient provider response body fails", async () => {
    const brokenBody = new ReadableStream<Uint8Array>({
      start(controller) { controller.error(new Error("response stream failed")); },
    });
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(brokenBody, { status: 503 }))
      .mockResolvedValueOnce(new Response("accepted", { status: 200 }));
    await sendPortalEmail({ ZEPTOMAIL_API_KEY: "test-api-key" } as Env,
      "person@example.org", "Verify", "<p>Verify</p>", "Verify");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).idempotency_key)
      .toBe(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).idempotency_key);
  });

  it("treats the provider duplicate-idempotency response as prior acceptance", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("temporary failure", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "TM_7001", message: "Duplicate idempotency key" }), { status: 409 }));
    await expect(sendPortalEmail({
      ZEPTOMAIL_API_KEY: "test-api-key",
    } as Env, "person@example.org", "Verify", "<p>Verify</p>", "Verify")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not follow redirects from the configured email provider", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {
      status: 302,
      headers: { location: "https://attacker.example/collect" },
    }));
    await expect(sendPortalEmail({
      ZEPTOMAIL_API_KEY: "test-api-key",
    } as Env, "person@example.org", "Verify", "", ""))
      .rejects.toBeInstanceOf(PortalEmailDeliveryError);
    expect(fetchMock.mock.calls[0][1]?.redirect).toBe("manual");
  });

  it("captures safe provider error details without exposing recipient or credentials", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      code: "INVALID_SENDER",
      message: "Sender person@example.org rejected; see https://provider.example/error; key abcdefghijklmnopqrstuvwxyz0123456789",
    }), { status: 401 }));
    let caught: unknown;
    try {
      await sendPortalEmail(
        { ZEPTOMAIL_API_KEY: "test-secret" } as Env,
        "person@example.org",
        "Verify",
        "",
        "",
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(PortalEmailDeliveryError);
    const deliveryError = caught as PortalEmailDeliveryError;
    expect(deliveryError.status).toBe(401);
    expect(deliveryError.providerCode).toBe("INVALID_SENDER");
    expect(deliveryError.providerMessage).toContain("[email]");
    expect(deliveryError.providerMessage).toContain("[url]");
    expect(deliveryError.providerMessage).toContain("[redacted]");
    expect(deliveryError.providerMessage).not.toContain("person@example.org");
    expect(deliveryError.providerMessage).not.toContain("test-secret");
    expect(deliveryError.providerMessage).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
  });

  it("extracts ZeptoMail errors nested under data", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: { error_code: "TM_3004", message: "Invalid sender configuration" },
        message: "error",
      }), { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: { error_code: "TM_3004", message: "Invalid sender configuration" },
        message: "error",
      }), { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: { error_code: "TM_3004", message: "Invalid sender configuration" },
        message: "error",
      }), { status: 500 }));
    let caught: unknown;
    try {
      await sendPortalEmail({ ZEPTOMAIL_API_KEY: "test" } as Env,
        "person@example.org", "Verify", "", "");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(PortalEmailDeliveryError);
    expect(caught).toMatchObject({
      status: 500,
      providerCode: "TM_3004",
      providerMessage: "Invalid sender configuration",
    });
  });

  it("captures sanitised non-JSON provider error responses", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("<html>upstream failure for person@example.org</html>", { status: 500 }))
      .mockResolvedValueOnce(new Response("<html>upstream failure for person@example.org</html>", { status: 500 }))
      .mockResolvedValueOnce(new Response("<html>upstream failure for person@example.org</html>", { status: 500 }));
    let caught: unknown;
    try {
      await sendPortalEmail({ ZEPTOMAIL_API_KEY: "test" } as Env,
        "person@example.org", "Verify", "", "");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(PortalEmailDeliveryError);
    expect(caught).toMatchObject({
      status: 500,
      providerCode: null,
      providerMessage: "<html>upstream failure for [email]</html>",
    });
  });

  it("captures provider error details after the final transient retry", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("temporary", { status: 503 }))
      .mockResolvedValueOnce(new Response("temporary", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { error_code: "INTERNAL_ERROR", message: "Provider temporarily unavailable" },
      }), { status: 500 }));
    let caught: unknown;
    try {
      await sendPortalEmail({ ZEPTOMAIL_API_KEY: "test" } as Env,
        "person@example.org", "Verify", "", "");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(PortalEmailDeliveryError);
    expect(caught).toMatchObject({
      status: 500,
      providerCode: "INTERNAL_ERROR",
      providerMessage: "Provider temporarily unavailable",
    });
  });

  it("builds an account activation confirmation", () => {
    const activated = accountActivatedEmail("https://mcp.example.test", "Researcher");
    expect(activated.html).toContain("your account is now active");
    expect(activated.text).toContain("/dashboard");
  });

  it("builds token, quota and security notification templates without exposing secrets", () => {
    const created = tokenCreatedEmail("https://mcp.example.test", "Researcher", "Research", "is_live_abcd");
    const revoked = tokenRevokedEmail("https://mcp.example.test", "Researcher", "Research", "is_live_abcd");
    const quota = quotaAlertEmail("https://mcp.example.test", "Researcher", 8000, 10000);
    const security = securityNotificationEmail("https://mcp.example.test", "Researcher", "A new sign-in was completed.");
    expect(created.html).toContain("is_live_abcd…");
    expect(created.html).not.toContain("api-key-value");
    expect(revoked.text).toContain("was revoked");
    expect(quota.text).toContain("8,000 of 10,000");
    expect(security.html).toContain("account security notice");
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
