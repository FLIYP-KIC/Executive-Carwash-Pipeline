import { describe, it, expect } from "vitest";
import { resolveUserName, DEFAULT_USER } from "@/lib/identity";

describe("resolveUserName", () => {
  it("returns the trimmed name when present", () => {
    expect(resolveUserName("  Brad ")).toBe("Brad");
  });
  it("falls back to the default for null/empty", () => {
    expect(resolveUserName(null)).toBe(DEFAULT_USER);
    expect(resolveUserName("")).toBe(DEFAULT_USER);
    expect(resolveUserName("   ")).toBe(DEFAULT_USER);
  });
  it("caps length at 40 chars", () => {
    expect(resolveUserName("x".repeat(60)).length).toBe(40);
  });
});
