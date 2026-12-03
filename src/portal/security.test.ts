import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bearerToken,
  escapeHtml,
  isSameOriginPost,
  randomToken,
  readCookie,
  sha256,
} from "./security";

describe("portal security helpers", () => {
  afterEach(() => vi.restoreAllMocks());

  it("hashes the same token deterministically", async () => {
    expect(await sha256("test-token")).toBe(await sha256("test-token"));
    expect(await sha256("test-token")).not.toBe(await sha256("other-token"));
  });

  it("generates high-entropy URL-safe tokens", () => {
    const token = randomToken(32);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken(32)).not.toBe(token);
  });

  it("escapes HTML content", () => {
    expect(escapeHtml('<script>"&\'')).toBe("&lt;script&gt;&quot;&amp;&#39;");
  });

  it("reads a named cookie", () => {
    const request = new Request("https://mcp.example.test/", {
      headers: { Cookie: "other=1; __Host-session=abc%2F123" },
    });
    expect(readCookie(request, "__Host-session")).toBe("abc/123");
    expect(readCookie(request, "missing")).toBeNull();
    const malformed = new Request("https://mcp.example.test/", {
      headers: { Cookie: "__Host-session=%E0%A4%A" },
    });
    expect(readCookie(malformed, "__Host-session")).toBeNull();
  });

  it("accepts only bearer tokens with the expected format", () => {
    const token = "is_live_" + "a".repeat(43);
    expect(bearerToken(new Request("https://mcp.example.test/mcp", {
      headers: { Authorization: `Bearer ${token}` },
    }))).toBe(token);
    expect(bearerToken(new Request("https://mcp.example.test/mcp", {
      headers: { Authorization: "Basic abc" },
    }))).toBeNull();
  });

  it("rejects cross-origin and missing-origin form submissions", () => {
    expect(isSameOriginPost(new Request("https://mcp.example.test/api/register", {
      method: "POST",
      headers: { Origin: "https://attacker.example" },
    }))).toBe(false);
    expect(isSameOriginPost(new Request("https://mcp.example.test/api/register", {
      method: "POST",
    }))).toBe(false);
  });

  it("accepts same-origin form submissions", () => {
    expect(isSameOriginPost(new Request("https://mcp.example.test/api/register", {
      method: "POST",
      headers: { Origin: "https://mcp.example.test" },
    }))).toBe(true);
  });
});
