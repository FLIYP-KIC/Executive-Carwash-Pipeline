"use client";

import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { OSM_RASTER_STYLE } from "@/lib/map-style";

export function ParcelMiniMap({ geometry }: { geometry: GeoJSON.Geometry }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);

  useEffect(() => {
    if (map.current || !container.current) return;
    const m = new maplibregl.Map({
      container: container.current,
      style: OSM_RASTER_STYLE,
      center: [-66.45, 18.22],
      zoom: 10,
      interactive: true,
    });
    map.current = m;

    m.on("load", () => {
      m.addSource("parcel", {
        type: "geojson",
        data: { type: "Feature", geometry, properties: {} },
      });
      m.addLayer({
        id: "parcel-fill",
        type: "fill",
        source: "parcel",
        paint: { "fill-color": "#22c55e", "fill-opacity": 0.5, "fill-outline-color": "#15803d" },
      });

      const b = new maplibregl.LngLatBounds();
      const coords =
        geometry.type === "MultiPolygon"
          ? geometry.coordinates.flat(2)
          : geometry.type === "Polygon"
            ? geometry.coordinates.flat()
            : [];
      for (const c of coords) b.extend(c as [number, number]);
      if (coords.length) m.fitBounds(b, { padding: 60, maxZoom: 17, duration: 0 });
    });

    return () => {
      m.remove();
      map.current = null;
    };
  }, [geometry]);

  return <div ref={container} className="h-72 w-full overflow-hidden rounded-lg border" />;
}
