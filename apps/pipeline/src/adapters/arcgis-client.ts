export interface ArcGISQueryParams {
  where: string;
  outFields: string;
  resultRecordCount?: number;
  geometryFilter?: {
    geometry: string; // GeoJSON string
    geometryType: "esriGeometryEnvelope" | "esriGeometryPolygon";
    spatialRel: string;
  };
}

export interface ArcGISFeature {
  type: "Feature";
  geometry: unknown;
  properties: Record<string, unknown>;
}

interface ArcGISQueryResponse {
  type: "FeatureCollection";
  features: ArcGISFeature[];
  exceededTransferLimit?: boolean;
}

export class ArcGISClient {
  constructor(
    private readonly baseUrl: string,
    private readonly pageSize: number = 1000
  ) {}

  async queryAll(params: ArcGISQueryParams): Promise<ArcGISFeature[]> {
    const features: ArcGISFeature[] = [];
    let offset = 0;
    let exceeded = true;

    while (exceeded) {
      const response = await this.queryPage(params, offset);
      features.push(...response.features);
      exceeded = response.exceededTransferLimit === true;
      offset += this.pageSize;
    }

    return features;
  }

  private async queryPage(
    params: ArcGISQueryParams,
    offset: number
  ): Promise<ArcGISQueryResponse> {
    const url = `${this.baseUrl}/query`;
    const body = new URLSearchParams({
      where: params.where,
      outFields: params.outFields,
      f: "geojson",
      outSR: "4326",
      resultOffset: String(offset),
      resultRecordCount: String(this.pageSize),
      returnGeometry: "true",
    });

    if (params.geometryFilter) {
      body.set("geometry", params.geometryFilter.geometry);
      body.set("geometryType", params.geometryFilter.geometryType);
      body.set("spatialRel", params.geometryFilter.spatialRel);
      body.set("inSR", "4326");
    }

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
    });

    if (!res.ok) {
      throw new Error(
        `ArcGIS query failed: ${res.status} ${res.statusText}`
      );
    }

    return (await res.json()) as ArcGISQueryResponse;
  }
}
