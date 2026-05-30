import { describe, it, expect } from "vitest";
import { isUpcoming, statusFor } from "./auction-types";

describe("isUpcoming", () => {
  it("treats future dates as upcoming", () => {
    expect(isUpcoming("2999-01-01", new Date("2026-05-29"))).toBe(true);
    expect(isUpcoming("2020-01-01", new Date("2026-05-29"))).toBe(false);
    expect(isUpcoming(null, new Date("2026-05-29"))).toBe(true); // unknown date = keep as upcoming
  });
});

describe("statusFor", () => {
  it("maps future→upcoming, past→completed", () => {
    expect(statusFor("2999-01-01", new Date("2026-05-29"))).toBe("upcoming");
    expect(statusFor("2020-01-01", new Date("2026-05-29"))).toBe("completed");
  });
});
