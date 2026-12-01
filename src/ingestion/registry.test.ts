import { describe, expect, it } from "vitest";
import { shouldReplaceSource } from "./registry";

describe("registered source priority", () => {
  it("allows a refresh from the same source regardless of priority", () => {
    expect(shouldReplaceSource("source-a", "source-a", 20, 50)).toBe(true);
  });

  it("allows lower numeric priority to replace higher numeric priority", () => {
    expect(shouldReplaceSource("source-b", "source-a", 20, 10)).toBe(true);
  });

  it("blocks equal priority from a different source", () => {
    expect(shouldReplaceSource("source-b", "source-a", 10, 10)).toBe(false);
  });

  it("blocks a lower-ranked source from overwriting a higher-ranked source", () => {
    expect(shouldReplaceSource("source-a", "source-b", 10, 20)).toBe(false);
  });
});
