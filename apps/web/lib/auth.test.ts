import { describe, it, expect, beforeEach } from "vitest";

describe("isValidPasscode", () => {
  beforeEach(() => {
    process.env.DASHBOARD_PASSCODE = "TestPass123";
  });

  it("returns true for the correct passcode", async () => {
    const { isValidPasscode } = await import("@/lib/auth");
    expect(isValidPasscode("TestPass123")).toBe(true);
  });

  it("returns false for a wrong passcode", async () => {
    const { isValidPasscode } = await import("@/lib/auth");
    expect(isValidPasscode("wrong")).toBe(false);
  });

  it("returns false for null input", async () => {
    const { isValidPasscode } = await import("@/lib/auth");
    expect(isValidPasscode(null)).toBe(false);
  });

  it("returns false when env var is not set", async () => {
    delete process.env.DASHBOARD_PASSCODE;
    const { isValidPasscode } = await import("@/lib/auth");
    expect(isValidPasscode("anything")).toBe(false);
  });
});
