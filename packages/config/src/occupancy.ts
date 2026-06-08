/** Tunable thresholds for parcel-occupancy classification. */
export interface OccupancyThresholds {
  /** ≥ this lot-coverage % ⇒ developed */
  developedCoveragePct: number;
  /** ≥ this single-building m² ⇒ developed */
  developedBuildingM2: number;
  /** ≥ this coverage % (below developed) ⇒ likely_developed */
  likelyCoveragePct: number;
}

export const occupancyThresholds: OccupancyThresholds = {
  developedCoveragePct: 15,
  developedBuildingM2: 150,
  likelyCoveragePct: 3,
};
