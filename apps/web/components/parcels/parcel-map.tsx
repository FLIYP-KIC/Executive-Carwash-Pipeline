"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useRouter } from "next/navigation";
import { OSM_RASTER_STYLE, PR_CENTER, PR_ZOOM, ESRI_REFERENCE, satelliteImagery } from "@/lib/map-style";
import { SCORE_STOPS } from "@/lib/score-color";
import { Button } from "@/components/ui/button";
import { MapLegend } from "@/components/parcels/map-legend";

type FC = GeoJSON.FeatureCollection;

// Mapbox imagery when NEXT_PUBLIC_MAPBOX_TOKEN is set, else key-free Esri.
const SATELLITE = satelliteImagery(process.env.NEXT_PUBLIC_MAPBOX_TOKEN);

interface ParcelMapProps {
  parcels: FC;
  competitors: FC;
  traffic: FC;
}

export function ParcelMap({ parcels, competitors, traffic }: ParcelMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const router = useRouter();
  const [showCompetitors, setShowCompetitors] = useState(true);
  const [showTraffic, setShowTraffic] = useState(false);
  const [satellite, setSatellite] = useState(false);

  // Init map once
  useEffect(() => {
    if (map.current || !container.current) return;
    const m = new maplibregl.Map({
      container: container.current,
      style: OSM_RASTER_STYLE,
      center: PR_CENTER,
      zoom: PR_ZOOM,
    });
    map.current = m;

    m.on("load", () => {
      m.addSource("parcels", { type: "geojson", data: parcels });
      m.addSource("competitors", { type: "geojson", data: competitors });
      m.addSource("traffic", { type: "geojson", data: traffic });

      m.addLayer({
        id: "traffic-lines",
        type: "line",
        source: "traffic",
        layout: { visibility: "none" },
        paint: { "line-color": "#2563eb", "line-width": 1.5, "line-opacity": 0.6 },
      });

      m.addLayer({
        id: "parcels-fill",
        type: "fill",
        source: "parcels",
        paint: {
          "fill-color": [
            "step",
            ["coalesce", ["get", "composite_score"], 0],
            SCORE_STOPS[0].color,
            SCORE_STOPS[1].threshold, SCORE_STOPS[1].color,
            SCORE_STOPS[2].threshold, SCORE_STOPS[2].color,
            SCORE_STOPS[3].threshold, SCORE_STOPS[3].color,
          ],
          "fill-opacity": 0.55,
          "fill-outline-color": "#1f2937",
        },
      });

      m.addLayer({
        id: "competitors-points",
        type: "circle",
        source: "competitors",
        paint: {
          "circle-radius": 5,
          "circle-color": [
            "match",
            ["get", "type"],
            "modern_express", "#dc2626",
            "self_serve", "#7c3aed",
            "full_service", "#0891b2",
            "#6b7280",
          ],
          "circle-stroke-width": 1,
          "circle-stroke-color": "#ffffff",
        },
      });

      // Satellite basemap (hidden by default), inserted beneath the data
      // layers so parcels/competitors/traffic always render on top.
      m.addSource(SATELLITE.sourceId, SATELLITE.source);
      m.addLayer(
        { id: SATELLITE.layerId, type: "raster", source: SATELLITE.sourceId, layout: { visibility: "none" } },
        "traffic-lines"
      );
      m.addSource(ESRI_REFERENCE.sourceId, ESRI_REFERENCE.source);
      m.addLayer(
        { id: ESRI_REFERENCE.layerId, type: "raster", source: ESRI_REFERENCE.sourceId, layout: { visibility: "none" } },
        "traffic-lines"
      );

      m.on("click", "parcels-fill", (e) => {
        const f = e.features?.[0];
        const catastro = f?.properties?.catastro as string | undefined;
        if (catastro) router.push(`/parcels/${catastro}`);
      });
      m.on("mouseenter", "parcels-fill", () => {
        m.getCanvas().style.cursor = "pointer";
      });
      m.on("mouseleave", "parcels-fill", () => {
        m.getCanvas().style.cursor = "";
      });

      fitToData(m, parcels);
    });

    return () => {
      m.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update parcels data when filters change
  useEffect(() => {
    const m = map.current;
    if (!m || !m.isStyleLoaded()) return;
    (m.getSource("parcels") as GeoJSONSource | undefined)?.setData(parcels);
    fitToData(m, parcels);
  }, [parcels]);

  // Toggle competitor layer
  useEffect(() => {
    const m = map.current;
    if (!m || !m.getLayer("competitors-points")) return;
    m.setLayoutProperty("competitors-points", "visibility", showCompetitors ? "visible" : "none");
  }, [showCompetitors]);

  // Toggle traffic layer
  useEffect(() => {
    const m = map.current;
    if (!m || !m.getLayer("traffic-lines")) return;
    m.setLayoutProperty("traffic-lines", "visibility", showTraffic ? "visible" : "none");
  }, [showTraffic]);

  // Toggle satellite basemap (imagery + reference labels; hide OSM underneath)
  useEffect(() => {
    const m = map.current;
    if (!m || !m.getLayer(SATELLITE.layerId)) return;
    const setVis = (id: string, on: boolean) =>
      m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    setVis(SATELLITE.layerId, satellite);
    setVis(ESRI_REFERENCE.layerId, satellite);
    if (m.getLayer("osm")) setVis("osm", !satellite);
  }, [satellite]);

  return (
    <div className="relative h-[480px] w-full overflow-hidden rounded-lg border">
      <div ref={container} className="h-full w-full" />
      <div className="absolute right-3 top-3 z-10 flex flex-col gap-2">
        <Button
          size="sm"
          variant={showCompetitors ? "default" : "secondary"}
          onClick={() => setShowCompetitors((v) => !v)}
        >
          Competitors
        </Button>
        <Button
          size="sm"
          variant={showTraffic ? "default" : "secondary"}
          onClick={() => setShowTraffic((v) => !v)}
        >
          Traffic
        </Button>
        <Button
          size="sm"
          variant={satellite ? "default" : "secondary"}
          aria-pressed={satellite}
          onClick={() => setSatellite((v) => !v)}
        >
          Satellite
        </Button>
      </div>
      <MapLegend showCompetitors={showCompetitors} showTraffic={showTraffic} />
    </div>
  );
}

function fitToData(m: maplibregl.Map, fc: GeoJSON.FeatureCollection) {
  const b = new maplibregl.LngLatBounds();
  let any = false;
  for (const f of fc.features) {
    eachCoord(f.geometry, ([lng, lat]) => {
      b.extend([lng, lat]);
      any = true;
    });
  }
  if (any) m.fitBounds(b, { padding: 40, maxZoom: 14, duration: 0 });
}

function eachCoord(geom: GeoJSON.Geometry, cb: (c: [number, number]) => void) {
  if (geom.type === "Point") cb(geom.coordinates as [number, number]);
  else if (geom.type === "Polygon" || geom.type === "MultiLineString")
    geom.coordinates.flat().forEach((c) => cb(c as [number, number]));
  else if (geom.type === "MultiPolygon")
    geom.coordinates.flat(2).forEach((c) => cb(c as [number, number]));
  else if (geom.type === "LineString")
    geom.coordinates.forEach((c) => cb(c as [number, number]));
}
