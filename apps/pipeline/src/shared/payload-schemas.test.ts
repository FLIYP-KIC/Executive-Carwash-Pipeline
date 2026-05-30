import { describe, it, expect } from "vitest";
import { MunicipioPayload, ListingSourcePayload, parsePayload } from "./payload-schemas";

describe("parsePayload", () => {
  it("returns the parsed value on valid input", () => {
    expect(parsePayload(MunicipioPayload, { municipioCode: "DORADO" })).toEqual({ municipioCode: "DORADO" });
  });

  it("throws a clear error naming the task + missing field", () => {
    expect(() => parsePayload(MunicipioPayload, {}, "scrape.census-dataset")).toThrow(
      /scrape\.census-dataset.*municipioCode/s
    );
  });

  it("rejects an unknown listing source", () => {
    expect(() => parsePayload(ListingSourcePayload, { source: "zillow" })).toThrow(/source/);
  });
});
