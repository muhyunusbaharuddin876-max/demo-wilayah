import type { Feature, GeoJsonObject } from "geojson";

export type RegionLevel = 0 | 1 | 2 | 3 | 4;

export interface RegionQuality {
  boundary_status?: string;
  source?: string;
  source_date?: string;
  [key: string]: unknown;
}

export interface Region {
  level: RegionLevel;
  code: string;
  name: string;
  type: string;
  parentCode: string | null;
  bpsCode?: string | null;
  hasBoundary: boolean;
  centroid?: { lat: number; lng: number } | null;
  bbox?: [number, number, number, number] | null;
  quality?: RegionQuality;
}

export interface RegionRef {
  kode: string;
  nama: string;
  tipe?: string;
}

export interface ReverseResult {
  provinsi: RegionRef | null;
  kabupaten: RegionRef | null;
  kecamatan: RegionRef | null;
  desa: RegionRef | null;
  matchedLevel?: number;
  boundaryStatus?: string;
  versiData?: string;
  outside?: boolean;
  reason?: string;
}

export interface ElevationResult {
  elevationM: number;
  unit: "m";
  source: "api" | "mock";
  note?: string;
}

export interface Poi {
  id: string;
  nama: string;
  kategori: string;
  lat: number;
  lng: number;
  jarakM: number;
  source: "api" | "mock";
}

export interface PoiResult {
  items: Poi[];
  source: "api" | "mock";
  note?: string;
}

export interface DatasetRelease {
  version: string;
  releasedAt?: string;
  changelog?: string;
  citation?: string;
}

export interface DatasetInfo {
  current: DatasetRelease | null;
  releases: DatasetRelease[];
  attribution: string[];
  disclaimer?: string;
  sourceEndpoint: string;
}

export interface ApiMeta {
  release?: string;
  versi_data?: string;
  request_id?: string;
  attribution?: string[];
  disclaimer?: string;
  alasan?: string;
  level_tercapai?: number;
  [key: string]: unknown;
}

export interface ApiTelemetry {
  endpoint: string;
  status: number | null;
  limit: string | null;
  remaining: string | null;
  reset: string | null;
  dataVersion: string | null;
  release?: string;
  attribution?: string[];
  disclaimer?: string;
  requestId?: string;
  simulated?: boolean;
}

export type SimulatedFailure = "401" | "429";

export type BoundaryFeature = Feature & {
  geometry: NonNullable<Feature["geometry"]>;
};

export type LeafletGeoJson = GeoJsonObject;
