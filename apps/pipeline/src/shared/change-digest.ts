import type { ChangeType } from "@cw/types";

export interface ChangeRow {
  changeType: ChangeType;
  deltaSummary: string;
  catastro: string | null;
}

export interface ChangeDigest {
  total: number;
  byType: Partial<Record<ChangeType, number>>;
  text: string;
}

export function buildChangeDigest(rows: ChangeRow[]): ChangeDigest {
  const byType: Partial<Record<ChangeType, number>> = {};
  for (const r of rows) byType[r.changeType] = (byType[r.changeType] ?? 0) + 1;

  if (rows.length === 0) {
    return { total: 0, byType, text: "No changes detected in window." };
  }

  const typeLines = Object.entries(byType)
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `  ${t}: ${n}`)
    .join("\n");
  const samples = rows.slice(0, 20).map((r) => `  • ${r.deltaSummary}`).join("\n");

  return {
    total: rows.length,
    byType,
    text: `${rows.length} change(s) detected.\nBy type:\n${typeLines}\n\nSamples:\n${samples}`,
  };
}
