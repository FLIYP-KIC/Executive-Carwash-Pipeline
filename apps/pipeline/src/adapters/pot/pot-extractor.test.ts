import { describe, it, expect, vi } from "vitest";
import { PotExtractor } from "./pot-extractor";

describe("PotExtractor", () => {
  it("returns structured rules from the LLM JSON response", async () => {
    const fakeLlm = vi.fn().mockResolvedValue(
      JSON.stringify({ rules: [{ rule_type: "overlay", rule_text: "Comercial restringido en zona costera" }] })
    );
    const ex = new PotExtractor(fakeLlm);
    const rules = await ex.extract("…document text…");
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({ ruleType: "overlay", ruleText: "Comercial restringido en zona costera" });
  });

  it("returns [] when the LLM yields no parseable JSON", async () => {
    const ex = new PotExtractor(vi.fn().mockResolvedValue("sorry, no rules"));
    expect(await ex.extract("x")).toEqual([]);
  });
});
