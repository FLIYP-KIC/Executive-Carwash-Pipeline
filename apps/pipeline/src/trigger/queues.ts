import { queue } from "@trigger.dev/sdk/v3";

export const crimQueue = queue({
  name: "crim",
  concurrencyLimit: 1,
});

export const firecrawlQueue = queue({
  name: "firecrawl",
  concurrencyLimit: 3,
});

export const arcgisQueue = queue({
  name: "arcgis",
  concurrencyLimit: 5,
});

export const overpassQueue = queue({
  name: "osm-overpass",
  concurrencyLimit: 1,
});

export const placesQueue = queue({
  name: "google-places",
  concurrencyLimit: 2,
});

export const censusQueue = queue({
  name: "census",
  concurrencyLimit: 3,
});
