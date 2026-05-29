export type LlmExtract = (documentText: string) => Promise<string>;

export interface PotRuleRow {
  ruleType: string;
  ruleText: string;
}

export class PotExtractor {
  constructor(private readonly llm: LlmExtract) {}

  async extract(documentText: string): Promise<PotRuleRow[]> {
    const raw = await this.llm(documentText);
    try {
      const start = raw.indexOf("{");
      const end = raw.lastIndexOf("}");
      if (start < 0 || end < 0) return [];
      const parsed = JSON.parse(raw.slice(start, end + 1)) as {
        rules?: Array<{ rule_type: string; rule_text: string }>;
      };
      return (parsed.rules ?? []).map((r) => ({ ruleType: r.rule_type, ruleText: r.rule_text }));
    } catch {
      return [];
    }
  }
}
