import type { StyleSpecification } from "maplibre-gl";

// Key-free OSM raster basemap. Fine for a low-volume internal tool.
// Upgrade path: swap to a MapTiler vector style with NEXT_PUBLIC_MAPTILER_KEY.
export const OSM_RASTER_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "© OpenStreetMap contributors",
    },
  },
  layers: [{ id: "osm", type: "raster", source: "osm" }],
};

// Puerto Rico default view (covers the 10 target municipios).
export const PR_CENTER: [number, number] = [-66.45, 18.22];
export const PR_ZOOM = 8.2;
