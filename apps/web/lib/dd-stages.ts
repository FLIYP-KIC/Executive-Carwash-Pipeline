export const DD_STAGES = [
  "Identified",
  "Initial Screening",
  "Site Visit",
  "Property Diligence",
  "Owner Contact",
  "LOI Sent",
  "Under Contract",
  "Closed",
] as const;

export type DdStage = (typeof DD_STAGES)[number] | "Rejected";

export const REJECTED = "Rejected" as const;

// All selectable stages (pipeline + terminal Rejected).
export const ALL_STAGES: DdStage[] = [...DD_STAGES, REJECTED];

export function nextStage(stage: string): DdStage | null {
  const i = DD_STAGES.indexOf(stage as (typeof DD_STAGES)[number]);
  if (i === -1 || i === DD_STAGES.length - 1) return null;
  return DD_STAGES[i + 1];
}

export function isTerminal(stage: string): boolean {
  return stage === "Closed" || stage === REJECTED;
}
