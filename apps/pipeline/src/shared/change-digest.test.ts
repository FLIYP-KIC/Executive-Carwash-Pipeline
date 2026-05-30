import { describe, it, expect } from "vitest";
import { buildChangeDigest, type ChangeRow } from "./change-digest";

const rows: ChangeRow[] = [
  { changeType: "new_parcel", deltaSummary: "New parcel 060-000-001-01", catastro: "060-000-001-01" },
  { changeType: "price_change", deltaSummary: "Assessed value: 100000 → 120000", catastro: "060-000-001-02" },
  { changeType: "new_parcel", deltaSummary: "New parcel 060-000-001-03", catastro: "060-000-001-03" },
];

describe("buildChangeDigest", () => {
  it("counts changes by type and lists them", () => {
    const digest = buildChangeDigest(rows);
    expect(digest.total).toBe(3);
    expect(digest.byType.new_parcel).toBe(2);
    expect(digest.byType.price_change).toBe(1);
    expect(digest.text).toContain("3 change");
    expect(digest.text).toContain("new_parcel: 2");
  });

  it("handles an empty change set", () => {
    const digest = buildChangeDigest([]);
    expect(digest.total).toBe(0);
    expect(digest.text).toContain("No changes");
  });
});
