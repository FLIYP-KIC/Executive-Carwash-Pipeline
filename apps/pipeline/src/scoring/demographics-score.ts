import { stepScore } from "./curves";

const POP_TABLE: [number, number][] = [[75000, 100], [50000, 75], [30000, 50], [15000, 25]];
const INCOME_TABLE: [number, number][] = [[50000, 100], [40000, 85], [30000, 70], [25000, 50], [20000, 30]];
const VEH_TABLE: [number, number][] = [[1.8, 100], [1.5, 85], [1.2, 70], [1.0, 50], [0.8, 25]];
const AGE_2574_TABLE: [number, number][] = [[70, 100], [60, 80], [50, 60], [40, 40]];
const AGE_5574_TABLE: [number, number][] = [[25, 100], [20, 80], [15, 60], [10, 40]];

// Neutral defaults (~50th-percentile) used when a component is missing.
const NEUTRAL = { pop: 40, income: 50, veh: 50, age2574: 40, age5574: 40 };

export interface DemographicsInput {
  population: number | null;
  medianHhIncome: number | null;
  vehiclesPerHh: number | null;
  pctAge25To74: number | null;
  pctAge55To74: number | null;
}

export function demographicsScore(input: DemographicsInput): number {
  const pop = input.population === null ? NEUTRAL.pop : stepScore(input.population, POP_TABLE, 0);
  const income = input.medianHhIncome === null ? NEUTRAL.income : stepScore(input.medianHhIncome, INCOME_TABLE, 0);
  const veh = input.vehiclesPerHh === null ? NEUTRAL.veh : stepScore(input.vehiclesPerHh, VEH_TABLE, 0);
  const age2574 = input.pctAge25To74 === null ? NEUTRAL.age2574 : stepScore(input.pctAge25To74, AGE_2574_TABLE, 20);
  const age5574 = input.pctAge55To74 === null ? NEUTRAL.age5574 : stepScore(input.pctAge55To74, AGE_5574_TABLE, 20);

  return Math.round(0.3 * pop + 0.3 * income + 0.25 * veh + 0.1 * age2574 + 0.05 * age5574);
}
