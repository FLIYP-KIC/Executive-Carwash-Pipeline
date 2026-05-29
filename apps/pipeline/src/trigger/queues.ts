import { queue, type Queue } from "@trigger.dev/sdk";

export const crimQueue: Queue = queue({
  name: "crim",
  concurrencyLimit: 1,
});

export const firecrawlQueue: Queue = queue({
  name: "firecrawl",
  concurrencyLimit: 3,
});

export const arcgisQueue: Queue = queue({
  name: "arcgis",
  concurrencyLimit: 5,
});

export const overpassQueue: Queue = queue({
  name: "osm-overpass",
  concurrencyLimit: 1,
});

export const placesQueue: Queue = queue({
  name: "google-places",
  concurrencyLimit: 2,
});

export const censusQueue: Queue = queue({
  name: "census",
  concurrencyLimit: 3,
});
