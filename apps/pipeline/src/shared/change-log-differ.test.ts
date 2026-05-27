import { describe, it, expect } from "vitest";
import { diffParcel } from "./change-log-differ";

const existing = {
  catastro: "12345",
  ownerName: "Smith LLC",
  assessedValue: "450000",
  taxStatus: "current",
  zoningCode: "C-3",
};

describe("diffParcel", () => {
  it("returns an empty array when nothing changed", () => {
    const changes = diffParcel(existing, { ...existing }, BigInt(1));
    expect(changes).toEqual([]);
  });

  it("detects assessed value change", () => {
    const changes = diffParcel(
      existing,
      { ...existing, assessedValue: "520000" },
      BigInt(1)
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      catastro: "12345",
      changeType: "price_change",
      fieldName: "assessedValue",
      oldValue: "450000",
      newValue: "520000",
    });
    expect(changes[0].deltaSummary).toContain("Assessed value");
  });

  it("detects tax status change", () => {
    const changes = diffParcel(
      existing,
      { ...existing, taxStatus: "delinquent" },
      BigInt(1)
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].changeType).toBe("tax_status_change");
  });

  it("detects owner change", () => {
    const changes = diffParcel(
      existing,
      { ...existing, ownerName: "Jones Corp" },
      BigInt(1)
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].changeType).toBe("owner_change");
  });

  it("detects zoning change", () => {
    const changes = diffParcel(
      existing,
      { ...existing, zoningCode: "C-2" },
      BigInt(1)
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].changeType).toBe("zoning_change");
  });

  it("returns multiple changes when multiple fields differ", () => {
    const changes = diffParcel(
      existing,
      { ...existing, assessedValue: "600000", ownerName: "Jones Corp" },
      BigInt(1)
    );
    expect(changes).toHaveLength(2);
    expect(changes.map((c) => c.changeType).sort()).toEqual([
      "owner_change",
      "price_change",
    ]);
  });
});
