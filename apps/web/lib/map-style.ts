import type { StyleSpecification, RasterSourceSpecification } from "maplibre-gl";

export interface BasemapRaster {
  sourceId: string;
  layerId: string;
  source: RasterSourceSpecification;
}

// Esri World Imagery — key-free satellite basemap. Attribution is required.
export const ESRI_SATELLITE: BasemapRaster = {
  sourceId: "esri-satellite",
  layerId: "esri-satellite",
  source: {
    type: "raster",
    tiles: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    ],
    tileSize: 256,
    attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
  },
};

// Esri reference labels — transparent overlay with road and place names,
// so the satellite view keeps its orientation.
export const ESRI_REFERENCE: BasemapRaster = {
  sourceId: "esri-reference",
  layerId: "esri-reference",
  source: {
    type: "raster",
    tiles: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
    ],
    tileSize: 256,
    attribution: "Labels © Esri",
  },
};

// Mapbox Satellite — higher-resolution, more frequently refreshed imagery
// (Maxar/Vexcel). Requires a public token (NEXT_PUBLIC_MAPBOX_TOKEN). @2x +
// tileSize 512 renders crisp retina imagery.
export function mapboxSatellite(token: string): BasemapRaster {
  return {
    sourceId: "satellite-imagery",
    layerId: "satellite-imagery",
    source: {
      type: "raster",
      tiles: [
        `https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}@2x.jpg90?access_token=${token}`,
      ],
      tileSize: 512,
      attribution: "Imagery © Mapbox, © Maxar",
    },
  };
}

// Resolve which satellite imagery to use: Mapbox when a token is configured,
// otherwise the key-free Esri World Imagery fallback.
export function satelliteImagery(token: string | undefined): BasemapRaster {
  return token ? mapboxSatellite(token) : ESRI_SATELLITE;
}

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
