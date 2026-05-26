import { customType } from "drizzle-orm/pg-core";

// GeoJSON shapes accepted by these types.
export interface PointGeoJSON {
  type: "Point";
  coordinates: [number, number];
}

export interface PolygonGeoJSON {
  type: "Polygon";
  coordinates: [number, number][][];
}

export interface MultiPolygonGeoJSON {
  type: "MultiPolygon";
  coordinates: [number, number][][][];
}

export interface LineStringGeoJSON {
  type: "LineString";
  coordinates: [number, number][];
}

/**
 * PostGIS POINT with SRID 4326.
 * Reads/writes as GeoJSON. PostGIS converts via ST_AsGeoJSON / ST_GeomFromGeoJSON.
 */
export const geometryPoint = customType<{
  data: PointGeoJSON;
  driverData: string;
}>({
  dataType() {
    return "geometry(Point, 4326)";
  },
  toDriver(value) {
    return JSON.stringify(value);
  },
  fromDriver(value) {
    if (typeof value === "string") return JSON.parse(value) as PointGeoJSON;
    return value as PointGeoJSON;
  },
});

export const geometryPolygon = customType<{
  data: PolygonGeoJSON;
  driverData: string;
}>({
  dataType() {
    return "geometry(Polygon, 4326)";
  },
  toDriver(value) {
    return JSON.stringify(value);
  },
  fromDriver(value) {
    if (typeof value === "string") return JSON.parse(value) as PolygonGeoJSON;
    return value as PolygonGeoJSON;
  },
});

export const geometryMultiPolygon = customType<{
  data: MultiPolygonGeoJSON;
  driverData: string;
}>({
  dataType() {
    return "geometry(MultiPolygon, 4326)";
  },
  toDriver(value) {
    return JSON.stringify(value);
  },
  fromDriver(value) {
    if (typeof value === "string")
      return JSON.parse(value) as MultiPolygonGeoJSON;
    return value as MultiPolygonGeoJSON;
  },
});

export const geometryLineString = customType<{
  data: LineStringGeoJSON;
  driverData: string;
}>({
  dataType() {
    return "geometry(LineString, 4326)";
  },
  toDriver(value) {
    return JSON.stringify(value);
  },
  fromDriver(value) {
    if (typeof value === "string")
      return JSON.parse(value) as LineStringGeoJSON;
    return value as LineStringGeoJSON;
  },
});
