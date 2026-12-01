import { describe, expect, it } from "vitest";
import worker from "./index";
import type { Env } from "./utils/env";

function makeEnv(): Env {
  const db = {
    prepare: () => ({
      first: async () => ({ count: 0 }),
      all: async () => ({ results: [] }),
      bind: () => ({
        first: async () => null,
        all: async () => ({ results: [] }),
      }),
    }),
  } as unknown as D1Database;
  return { DB: db, MCP_SERVER_NAME: "IndraStra MCP Test", MCP_SERVER_VERSION: "0.1.0", DEPLOYMENT_STAGE: "test" };
}

const ctx = { waitUntil: () => undefined } as unknown as ExecutionContext;

async function postRpc(method: string, id: number, params: Record<string, unknown> = {}) {
  const request = new Request("https://mcp.test/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const response = await worker.fetch(request, makeEnv(), ctx);
  const raw = await response.text();
  const dataLine = raw.split("\\n").find((line) => line.startsWith("data:"));
  const payloadText = dataLine ? dataLine.slice(5).trim() : raw;
  let payload: Record<string, unknown> | null = null;
  try { payload = JSON.parse(payloadText) as Record<string, unknown>; } catch { /* asserted below */ }
  return { response, payload, raw };
}

describe("MCP HTTP transport acceptance", () => {
  it("accepts protocol initialization over the deployed /mcp route", async () => {
    const { response, payload, raw } = await postRpc("initialize", 1, {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "IndraStra MCP transport test", version: "1.0.0" },
    });
    expect(response.status).toBe(200);
    expect(payload?.jsonrpc).toBe("2.0");
    expect(payload?.id).toBe(1);
    expect(payload?.result).toMatchObject({
      protocolVersion: "2025-11-25",
      serverInfo: { name: "IndraStra MCP Test", version: "0.1.0" },
      capabilities: { tools: {} },
    });
    expect(raw).not.toContain("Unauthorized");
  });

  it("returns an HTTP method error for GET on the MCP endpoint", async () => {
    const response = await worker.fetch(new Request("https://mcp.test/mcp", { method: "GET" }), makeEnv(), ctx);
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toContain("POST");
  });

  it("keeps the health endpoint separate from MCP transport", async () => {
    const response = await worker.fetch(new Request("https://mcp.test/health"), makeEnv(), ctx);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      service: "IndraStra MCP Test",
      status: "available",
      mcp_endpoint: "/mcp",
      stage: "test",
    });
  });
});
