import type {
  ApiMeta,
  ApiTelemetry,
  BoundaryFeature,
  BoundaryListResult,
  DatasetInfo,
  DatasetRelease,
  ElevationResult,
  Pagination,
  Poi,
  PoiResult,
  Region,
  RegionLevel,
  RegionRef,
  ReverseResult,
  SimulatedFailure,
} from "./types";

const API_PREFIX = "/api";

export const POI_CATEGORIES = [
  { value: "semua", label: "Semua kategori" },
  { value: "pendidikan", label: "Pendidikan" },
  { value: "kesehatan", label: "Kesehatan" },
  { value: "kuliner", label: "Kuliner" },
  { value: "transportasi", label: "Transportasi" },
] as const;

let simulatedFailure: SimulatedFailure | null = null;
let telemetryListener: ((telemetry: ApiTelemetry) => void) | null = null;
let errorListener: ((error: ApiError) => void) | null = null;

// Endpoint yang tidak ada di sandbox (404 route) ditandai agar tidak dipanggil berulang.
let elevationEndpointMissing = false;
let poiEndpointMissing = false;

export function setSimulatedFailure(mode: SimulatedFailure | null) {
  simulatedFailure = mode;
}

export function setTelemetryListener(
  listener: ((telemetry: ApiTelemetry) => void) | null,
) {
  telemetryListener = listener;
  return () => {
    if (telemetryListener === listener) telemetryListener = null;
  };
}

export function setErrorListener(listener: ((error: ApiError) => void) | null) {
  errorListener = listener;
  return () => {
    if (errorListener === listener) errorListener = null;
  };
}

interface ApiErrorOptions {
  status?: number | null;
  code: string;
  message: string;
  serverMessage?: string;
  retryAfterSeconds?: number | null;
  body?: unknown;
}

export class ApiError extends Error {
  status: number | null;
  code: string;
  serverMessage: string;
  retryAfterSeconds: number | null;
  body: unknown;

  constructor(options: ApiErrorOptions) {
    super(options.message);
    this.name = "ApiError";
    this.status = options.status ?? null;
    this.code = options.code;
    this.serverMessage = options.serverMessage ?? options.message;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
    this.body = options.body;
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (typeof error === "object" &&
      error !== null &&
      "name" in error &&
      (error as { name?: string }).name === "AbortError")
  );
}

export function describeApiError(error: unknown): string {
  if (!(error instanceof ApiError)) {
    const message = error instanceof Error ? error.message : String(error);
    return `Terjadi kesalahan tak terduga: ${message}`;
  }
  if (error.code === "unauthorized" || error.status === 401) {
    return `Autentikasi gagal (401): API key tidak dikirim atau tidak valid. Periksa API_KEY di file .env lalu restart "npm run dev". Pesan server: ${error.serverMessage}`;
  }
  if (error.code === "rate_limited" || error.status === 429) {
    const wait = error.retryAfterSeconds
      ? `Coba lagi dalam ${error.retryAfterSeconds} detik.`
      : "Tunggu sebentar lalu coba lagi.";
    const quotaHint = /quota/i.test(error.serverMessage)
      ? "Kuota pemakaian API habis untuk periode ini. "
      : "";
    return `Batas permintaan tercapai (429). ${quotaHint}${wait} Pesan server: ${error.serverMessage}`;
  }
  if (error.code === "outside_coverage") {
    return "Titik berada di luar cakupan data atau di laut (outside_coverage).";
  }
  if (error.code === "boundary_unavailable") {
    return "Wilayah ini tidak memiliki batas pada rilis dataset ini (boundary_unavailable).";
  }
  if (
    error.code === "not_found" ||
    (error.status === 404 && error.code === "http_404")
  ) {
    return `Wilayah atau data tidak ditemukan (not_found). Pesan server: ${error.serverMessage}`;
  }
  if (error.code === "response_too_large" || error.status === 413) {
    return (
      "Permintaan batas wilayah terlalu besar. Kecilkan jumlah data per halaman atau gunakan detail yang lebih ringan. Pesan server: " +
      error.serverMessage
    );
  }
  if (error.code === "release_unavailable") {
    return `Rilis data yang diminta tidak tersedia (release_unavailable). Pesan server: ${error.serverMessage}`;
  }
  return error.message;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, Math.ceil(seconds));
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs))
    return Math.max(0, Math.ceil((dateMs - Date.now()) / 1000));
  return null;
}

function extractAttribution(
  body: unknown,
  meta?: ApiMeta,
): string[] | undefined {
  if (isRecord(body) && Array.isArray(body.attribution)) {
    const list = body.attribution.filter(
      (item): item is string => typeof item === "string",
    );
    if (list.length > 0) return list;
  }
  if (meta && Array.isArray(meta.attribution)) {
    const list = meta.attribution.filter(
      (item): item is string => typeof item === "string",
    );
    if (list.length > 0) return list;
  }
  return undefined;
}

function releaseFromMeta(meta?: ApiMeta): string | undefined {
  return asString(meta?.release) ?? asString(meta?.versi_data);
}

function readResultMeta(body: unknown, meta?: ApiMeta) {
  return {
    release: releaseFromMeta(meta),
    attribution: extractAttribution(body, meta) ?? [],
    disclaimer: asString(meta?.disclaimer),
  };
}

function normalizePagination(raw: unknown): Pagination | undefined {
  if (!isRecord(raw)) return undefined;
  const page = asNumber(raw.page);
  const limit = asNumber(raw.limit);
  const total = asNumber(raw.total);
  if (page === undefined || limit === undefined || total === undefined) {
    return undefined;
  }
  const withoutBoundary = asNumber(raw.without_boundary);
  return {
    ...raw,
    page: Math.trunc(page),
    limit: Math.trunc(limit),
    total: Math.trunc(total),
    without_boundary:
      withoutBoundary === undefined ? undefined : Math.trunc(withoutBoundary),
  };
}

function buildTelemetry(
  endpoint: string,
  status: number,
  headers: Headers,
  body: unknown,
): ApiTelemetry {
  const meta =
    isRecord(body) && isRecord(body.meta) ? (body.meta as ApiMeta) : undefined;
  return {
    endpoint,
    status,
    limit: headers.get("X-RateLimit-Limit"),
    remaining: headers.get("X-RateLimit-Remaining"),
    reset: headers.get("X-RateLimit-Reset"),
    dataVersion:
      headers.get("X-Data-Version") ??
      (typeof meta?.versi_data === "string" ? meta.versi_data : null),
    release: typeof meta?.release === "string" ? meta.release : undefined,
    attribution: extractAttribution(body, meta),
    disclaimer:
      typeof meta?.disclaimer === "string" ? meta.disclaimer : undefined,
    requestId:
      typeof meta?.request_id === "string" ? meta.request_id : undefined,
    simulated: false,
  };
}

function simulatedError(mode: SimulatedFailure): ApiError {
  if (mode === "401") {
    return new ApiError({
      status: 401,
      code: "unauthorized",
      serverMessage: "[simulasi] invalid_key",
      message:
        'Autentikasi gagal (401) [simulasi]: API key tidak dikirim atau tidak valid. Periksa API_KEY di file .env lalu restart "npm run dev".',
    });
  }
  return new ApiError({
    status: 429,
    code: "rate_limited",
    serverMessage: "[simulasi] too_many_requests",
    retryAfterSeconds: 15,
    message:
      "Batas permintaan tercapai (429) [simulasi]. Coba lagi dalam 15 detik. Pesan server: [simulasi] too_many_requests",
  });
}

function createHttpError(
  res: Response,
  body: unknown,
  rawText: string,
): ApiError {
  const root = isRecord(body) ? body : {};
  const errObj = isRecord(root.error) ? root.error : {};
  const rawCode = typeof errObj.code === "string" ? errObj.code : "";
  const rawMessage =
    typeof errObj.message === "string"
      ? errObj.message
      : typeof root.message === "string"
        ? root.message
        : rawText.trim() || res.statusText || `HTTP ${res.status}`;

  let code = rawCode || `http_${res.status}`;
  if (res.status === 401) code = "unauthorized";
  else if (res.status === 429) code = "rate_limited";
  else if (res.status === 404 && !rawCode) code = "http_404";

  const retryAfterSeconds = parseRetryAfter(res.headers.get("Retry-After"));
  let message = rawMessage;
  if (res.status === 400) {
    message = `Permintaan tidak valid (400): ${rawMessage}`;
  } else if (res.status === 401) {
    message = `Autentikasi gagal (401): ${rawMessage}. Periksa API_KEY di file .env lalu restart "npm run dev".`;
  } else if (res.status === 429) {
    const wait = retryAfterSeconds
      ? `Coba lagi dalam ${retryAfterSeconds} detik.`
      : "Tunggu sebentar lalu coba lagi.";
    message = `Batas permintaan tercapai (429): ${rawMessage} ${wait}`;
  } else if (res.status >= 500) {
    message = `Kesalahan server (${res.status}): ${rawMessage}`;
  }

  return new ApiError({
    status: res.status,
    code,
    message,
    serverMessage: rawMessage,
    retryAfterSeconds,
    body,
  });
}

interface RawResponse {
  body: unknown;
  meta?: ApiMeta;
}

async function request(
  path: string,
  params?: Record<string, string | number | undefined>,
  signal?: AbortSignal,
): Promise<RawResponse> {
  if (simulatedFailure) {
    const error = simulatedError(simulatedFailure);
    errorListener?.(error);
    throw error;
  }

  const search = new URLSearchParams();
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") search.set(key, String(value));
    }
  }
  const url = `${API_PREFIX}${path}${search.size > 0 ? `?${search.toString()}` : ""}`;

  let res: Response;
  try {
    res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  } catch (error) {
    if (isAbortError(error)) throw error;
    const apiError = new ApiError({
      code: "network",
      message:
        'Tidak dapat terhubung ke proxy API Vite (/api). Pastikan "npm run dev" berjalan dan SANDBOX_BASE_URL di .env benar.',
      serverMessage: error instanceof Error ? error.message : String(error),
    });
    errorListener?.(apiError);
    throw apiError;
  }

  const rawText = await res.text();
  let body: unknown = null;
  if (rawText.trim() !== "") {
    try {
      body = JSON.parse(rawText);
    } catch {
      body = null;
    }
  }

  const telemetry = buildTelemetry(path, res.status, res.headers, body);
  telemetryListener?.(telemetry);

  if (!res.ok) {
    const error = createHttpError(res, body, rawText);
    errorListener?.(error);
    throw error;
  }

  // Sebagian error validasi sandbox dikirim dengan HTTP 200? Jaga-jaga bila ada field error.
  if (isRecord(body) && isRecord(body.error) && body.success === false) {
    const error = createHttpError(res, body, rawText);
    errorListener?.(error);
    throw error;
  }

  const meta =
    isRecord(body) && isRecord(body.meta) ? (body.meta as ApiMeta) : undefined;
  return { body, meta };
}

const LEVEL_BY_NAME: Record<string, RegionLevel> = {
  negara: 0,
  provinsi: 1,
  prov: 1,
  kabupaten: 2,
  kab: 2,
  kota: 2,
  "kabupaten/kota": 2,
  kecamatan: 3,
  kec: 3,
  desa: 4,
  kelurahan: 4,
  "desa/kelurahan": 4,
};

function normalizeLevel(rawLevel: unknown, rawType: unknown): RegionLevel {
  const numeric = asNumber(rawLevel);
  if (numeric !== undefined && numeric >= 0 && numeric <= 4) {
    return Math.trunc(numeric) as RegionLevel;
  }
  if (typeof rawLevel === "string") {
    const mapped = LEVEL_BY_NAME[rawLevel.toLowerCase()];
    if (mapped !== undefined) return mapped;
  }
  if (typeof rawType === "string") {
    const mapped = LEVEL_BY_NAME[rawType.toLowerCase()];
    if (mapped !== undefined) return mapped;
  }
  return 0;
}

export function levelLabel(level: number): string {
  switch (level) {
    case 0:
      return "Negara";
    case 1:
      return "Provinsi";
    case 2:
      return "Kabupaten/Kota";
    case 3:
      return "Kecamatan";
    case 4:
      return "Desa/Kelurahan";
    default:
      return `Level ${level}`;
  }
}

function normalizeRegion(raw: unknown): Region | null {
  if (!isRecord(raw)) return null;
  const code = asString(raw.code) ?? asString(raw.kode) ?? "";
  const name = asString(raw.name) ?? asString(raw.nama) ?? "";
  if (!code || !name) return null;

  const level = normalizeLevel(raw.level, raw.type);
  const type = asString(raw.type) ?? levelLabel(level).toLowerCase();
  const parentCode = asString(raw.parent_code) ?? asString(raw.parent) ?? null;
  const bpsCode = asString(raw.bps_code) ?? null;
  const hasBoundary =
    typeof raw.has_boundary === "boolean" ? raw.has_boundary : true;

  let centroid: Region["centroid"] = null;
  if (isRecord(raw.centroid)) {
    const lat = asNumber(raw.centroid.lat);
    const lng = asNumber(raw.centroid.lng) ?? asNumber(raw.centroid.lon);
    if (lat !== undefined && lng !== undefined) centroid = { lat, lng };
  }

  let bbox: Region["bbox"] = null;
  if (Array.isArray(raw.bbox) && raw.bbox.length === 4) {
    const values = raw.bbox.map(asNumber);
    if (values.every((value): value is number => value !== undefined)) {
      bbox = [values[0], values[1], values[2], values[3]];
    }
  }

  const quality = isRecord(raw.quality)
    ? (raw.quality as Region["quality"])
    : undefined;
  return {
    level,
    code,
    name,
    type,
    parentCode,
    bpsCode,
    hasBoundary,
    centroid,
    bbox,
    quality,
  };
}

export interface RegionListResult {
  items: Region[];
  pagination?: Pagination;
  meta?: ApiMeta;
  release?: string;
  attribution?: string[];
  disclaimer?: string;
}

export async function fetchRegions(
  params: {
    level?: RegionLevel;
    parent?: string;
    page?: number;
    limit?: number;
    release?: string;
  },
  signal?: AbortSignal,
): Promise<RegionListResult> {
  const { body, meta } = await request(
    "/regions",
    {
      level: params.level,
      parent: params.parent,
      page: params.page,
      limit: params.limit ?? 100,
      release: params.release,
    },
    signal,
  );
  const rawData = isRecord(body) ? body.data : undefined;
  const rawItems = Array.isArray(rawData) ? rawData : [];
  const items = rawItems
    .map(normalizeRegion)
    .filter((region): region is Region => region !== null);
  const pagination = normalizePagination(
    isRecord(body) ? body.pagination : undefined,
  );
  const details = readResultMeta(body, meta);
  return {
    items,
    pagination,
    meta,
    release: details.release,
    attribution: details.attribution,
    disclaimer: details.disclaimer,
  };
}

export async function searchRegions(
  query: string,
  level: RegionLevel | undefined,
  limit: number,
  signal?: AbortSignal,
  release?: string,
): Promise<RegionListResult> {
  const { body, meta } = await request(
    "/search",
    { q: query.trim(), level, limit, release },
    signal,
  );
  const rawData = isRecord(body) ? body.data : undefined;
  const rawItems = Array.isArray(rawData) ? rawData : [];
  const items = rawItems
    .map(normalizeRegion)
    .filter((region): region is Region => region !== null);
  const details = readResultMeta(body, meta);
  return {
    items,
    meta,
    release: details.release,
    attribution: details.attribution,
    disclaimer: details.disclaimer,
  };
}

function toBoundaryFeature(raw: unknown): BoundaryFeature | null {
  if (!isRecord(raw)) return null;
  if (raw.type !== "Feature") return null;
  if (!isRecord(raw.geometry)) return null;
  return raw as unknown as BoundaryFeature;
}

export async function fetchBoundary(
  code: string,
  signal?: AbortSignal,
  release?: string,
) {
  const { body, meta } = await request(
    `/regions/${encodeURIComponent(code)}/boundary`,
    { detail: "full", release },
    signal,
  );
  const data = isRecord(body) ? body.data : undefined;
  let feature: BoundaryFeature | null = null;

  if (isRecord(data)) {
    if (data.type === "FeatureCollection" && Array.isArray(data.features)) {
      feature = toBoundaryFeature(data.features[0]);
    } else if (data.type === "Feature") {
      feature = toBoundaryFeature(data);
    } else if (isRecord(data.geometry)) {
      feature = toBoundaryFeature({
        type: "Feature",
        properties: isRecord(data.properties) ? data.properties : { code },
        geometry: data.geometry,
      });
    }
  }

  if (!feature) {
    throw new ApiError({
      code: "boundary_unavailable",
      message: "Wilayah ini tidak memiliki geometri batas pada respons API.",
      body,
    });
  }
  const details = readResultMeta(body, meta);
  return { feature, meta, ...details };
}

export interface BoundariesParams {
  parent?: string;
  level?: RegionLevel;
  page?: number;
  limit?: number;
  detail?: "full" | "simplified";
  release?: string;
}

export async function fetchBoundaries(
  params: BoundariesParams,
  signal?: AbortSignal,
): Promise<BoundaryListResult> {
  const { body, meta } = await request(
    "/boundaries",
    {
      parent: params.parent,
      level: params.level,
      page: params.page ?? 1,
      limit: params.limit ?? 5,
      detail: params.detail ?? "full",
      release: params.release,
    },
    signal,
  );
  const data = isRecord(body) ? body.data : undefined;
  const rawFeatures =
    isRecord(data) && Array.isArray(data.features) ? data.features : [];
  const features = rawFeatures
    .map(toBoundaryFeature)
    .filter((feature): feature is BoundaryFeature => feature !== null);
  const pagination = normalizePagination(
    isRecord(body) ? body.pagination : undefined,
  );
  const details = readResultMeta(body, meta);
  return {
    features,
    pagination,
    meta,
    ...details,
  };
}

function toRef(raw: unknown): RegionRef | null {
  if (!isRecord(raw)) return null;
  const kode = asString(raw.kode) ?? asString(raw.code);
  const nama = asString(raw.nama) ?? asString(raw.name);
  if (!kode || !nama) return null;
  const level =
    raw.level !== undefined || raw.type !== undefined
      ? normalizeLevel(raw.level, raw.type)
      : undefined;
  return {
    kode,
    nama,
    tipe: asString(raw.tipe) ?? asString(raw.type),
    level,
    parentCode: asString(raw.parent_code) ?? asString(raw.parent) ?? null,
    bpsCode: asString(raw.bps_code) ?? null,
    hasBoundary:
      typeof raw.has_boundary === "boolean" ? raw.has_boundary : undefined,
    quality: isRecord(raw.quality)
      ? (raw.quality as RegionRef["quality"])
      : undefined,
  };
}

function regionToRef(region: Region): RegionRef {
  return {
    kode: region.code,
    nama: region.name,
    tipe: region.type,
    level: region.level,
    parentCode: region.parentCode,
    bpsCode: region.bpsCode ?? null,
    hasBoundary: region.hasBoundary,
    quality: region.quality,
  };
}

export async function fetchReverse(
  lat: number,
  lng: number,
  signal?: AbortSignal,
  release?: string,
): Promise<ReverseResult> {
  try {
    const { body, meta } = await request(
      "/locate",
      { lat: lat.toFixed(6), lon: lng.toFixed(6), release },
      signal,
    );
    const details = readResultMeta(body, meta);
    const data = isRecord(body) ? body.data : null;
    const versiData = details.release;

    if (!data) {
      return {
        provinsi: null,
        kabupaten: null,
        kecamatan: null,
        desa: null,
        hierarchy: [],
        outside: true,
        reason:
          asString(meta?.alasan) ??
          "Titik berada di luar cakupan data atau di laut.",
        versiData,
        release: details.release,
        attribution: details.attribution,
        disclaimer: details.disclaimer,
      };
    }

    if (!isRecord(data)) {
      return {
        provinsi: null,
        kabupaten: null,
        kecamatan: null,
        desa: null,
        hierarchy: [],
        outside: true,
        reason: "Respons lokasi tidak dikenali.",
        versiData,
        release: details.release,
        attribution: details.attribution,
        disclaimer: details.disclaimer,
      };
    }

    const locateData: Record<string, unknown> = data;
    if (
      "provinsi" in locateData ||
      "kabupaten" in locateData ||
      "kecamatan" in locateData
    ) {
      const provinsi = toRef(locateData.provinsi);
      const kabupaten = toRef(locateData.kabupaten);
      const kecamatan = toRef(locateData.kecamatan);
      const desa = toRef(locateData.desa);
      const hierarchy = [provinsi, kabupaten, kecamatan, desa]
        .filter((item): item is RegionRef => item !== null)
        .sort((a, b) => (a.level ?? 0) - (b.level ?? 0));
      return {
        provinsi,
        kabupaten,
        kecamatan,
        desa,
        hierarchy,
        matchedLevel:
          asNumber(locateData.level_tercapai) ?? asNumber(meta?.level_tercapai),
        boundaryStatus: asString(locateData.boundary_status),
        versiData,
        release: details.release,
        attribution: details.attribution,
        disclaimer: details.disclaimer,
      };
    }

    const hierarchyRaw = locateData.hierarchy;
    const hierarchyItems = Array.isArray(hierarchyRaw) ? hierarchyRaw : [];
    let provinsi: RegionRef | null = null;
    let kabupaten: RegionRef | null = null;
    let kecamatan: RegionRef | null = null;
    let desa: RegionRef | null = null;
    const hierarchy: RegionRef[] = [];
    for (const raw of hierarchyItems) {
      const region = normalizeRegion(raw);
      if (!region) continue;
      const ref = regionToRef(region);
      hierarchy.push(ref);
      if (region.level === 1) provinsi = ref;
      else if (region.level === 2) kabupaten = ref;
      else if (region.level === 3) kecamatan = ref;
      else if (region.level === 4) desa = ref;
    }
    hierarchy.sort((a, b) => (a.level ?? 0) - (b.level ?? 0));

    return {
      provinsi,
      kabupaten,
      kecamatan,
      desa,
      hierarchy,
      matchedLevel:
        asNumber(locateData.matched_level) ?? asNumber(meta?.level_tercapai),
      boundaryStatus: asString(locateData.boundary_status),
      versiData,
      release: details.release,
      attribution: details.attribution,
      disclaimer: details.disclaimer,
    };
  } catch (error) {
    if (isAbortError(error)) throw error;
    if (error instanceof ApiError && error.code === "outside_coverage") {
      const root = isRecord(error.body) ? error.body : {};
      const meta = isRecord(root.meta) ? (root.meta as ApiMeta) : undefined;
      const details = readResultMeta(error.body, meta);
      return {
        provinsi: null,
        kabupaten: null,
        kecamatan: null,
        desa: null,
        hierarchy: [],
        outside: true,
        reason:
          error.serverMessage ||
          "Titik berada di luar cakupan data atau di laut.",
        versiData: details.release,
        release: details.release,
        attribution: details.attribution,
        disclaimer: details.disclaimer,
      };
    }
    throw error;
  }
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mockElevation(lat: number, lng: number): ElevationResult {
  const rng = mulberry32(
    hashString(`elev:${lat.toFixed(5)},${lng.toFixed(5)}`),
  );
  return {
    elevationM: Math.round(rng() * 450),
    unit: "m",
    source: "mock",
    note: "Endpoint /elevation tidak tersedia di sandbox (HTTP 404). Nilai ini mock deterministik lokal, bukan data elevasi nyata.",
  };
}

export async function fetchElevation(
  lat: number,
  lng: number,
  signal?: AbortSignal,
): Promise<ElevationResult> {
  if (!elevationEndpointMissing) {
    try {
      const { body } = await request("/elevation", { lat, lng }, signal);
      const data = isRecord(body) ? body.data : undefined;
      let value: number | undefined;
      if (typeof data === "number") value = data;
      else if (isRecord(data)) {
        value =
          asNumber(data.elevation_m) ??
          asNumber(data.elevation) ??
          asNumber(data.elevationM) ??
          asNumber(data.meters) ??
          asNumber(data.value);
      }
      if (value !== undefined) {
        return { elevationM: value, unit: "m", source: "api" };
      }
      return {
        elevationM: 0,
        unit: "m",
        source: "mock",
        note: "Respons /elevation tidak memuat field elevasi yang dikenali; menampilkan nilai mock.",
      };
    } catch (error) {
      if (isAbortError(error)) throw error;
      if (
        error instanceof ApiError &&
        error.status === 404 &&
        error.code === "http_404"
      ) {
        elevationEndpointMissing = true;
      } else {
        throw error;
      }
    }
  }
  return mockElevation(lat, lng);
}

const MOCK_POI_NAMES: Record<string, string[]> = {
  pendidikan: [
    "SD Negeri 1 (mock)",
    "SMP Negeri 2 (mock)",
    "SMA Negeri 1 (mock)",
    "Perpustakaan (mock)",
  ],
  kesehatan: [
    "Puskesmas (mock)",
    "Klinik Pratama (mock)",
    "Apotek Sehat (mock)",
    "Posyandu (mock)",
  ],
  kuliner: [
    "Warung Makan (mock)",
    "Kedai Kopi (mock)",
    "Pasar Tradisional (mock)",
    "Toko Roti (mock)",
  ],
  transportasi: [
    "Halte Bus (mock)",
    "Stasiun (mock)",
    "Terminal (mock)",
    "Jembatan (mock)",
  ],
};

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function mockPois(
  lat: number,
  lng: number,
  radius: number,
  kategori: string,
  limit: number,
): PoiResult {
  const categories =
    kategori && kategori !== "semua"
      ? [kategori]
      : POI_CATEGORIES.filter((item) => item.value !== "semua").map(
          (item) => item.value,
        );
  const rng = mulberry32(
    hashString(`poi:${lat.toFixed(5)},${lng.toFixed(5)},${radius},${kategori}`),
  );
  const items: Poi[] = [];
  const cosLat = Math.cos((lat * Math.PI) / 180) || 1;

  for (let i = 0; i < 14 && items.length < limit; i += 1) {
    const category = categories[i % categories.length];
    const names = MOCK_POI_NAMES[category] ?? ["Tempat Menarik (mock)"];
    const name = names[Math.floor(rng() * names.length)];
    const angle = rng() * Math.PI * 2;
    const distance = radius * (0.12 + 0.83 * rng());
    const dLat = (distance * Math.cos(angle)) / 111320;
    const dLng = (distance * Math.sin(angle)) / (111320 * cosLat);
    const poiLat = lat + dLat;
    const poiLng = lng + dLng;
    const actualDistance = haversineMeters(lat, lng, poiLat, poiLng);
    if (actualDistance > radius) continue;
    items.push({
      id: `mock-${i}-${category}`,
      nama: name,
      kategori: category,
      lat: poiLat,
      lng: poiLng,
      jarakM: actualDistance,
      source: "mock",
    });
  }

  // Hindari duplikat nama berurutan; urutkan berdasarkan jarak.
  items.sort((a, b) => a.jarakM - b.jarakM);
  return {
    items,
    source: "mock",
    note: "Endpoint /poi/nearby tidak tersedia di sandbox (HTTP 404). Menampilkan POI mock deterministik lokal di sekitar titik.",
  };
}

export async function fetchNearbyPois(
  lat: number,
  lng: number,
  radius: number,
  kategori: string,
  limit: number,
  signal?: AbortSignal,
): Promise<PoiResult> {
  if (!poiEndpointMissing) {
    try {
      const { body } = await request(
        "/poi/nearby",
        {
          lat,
          lng,
          radius,
          kategori: kategori && kategori !== "semua" ? kategori : undefined,
          limit,
        },
        signal,
      );
      const rawData = isRecord(body) ? body.data : undefined;
      const rawItems = Array.isArray(rawData) ? rawData : [];
      const items: Poi[] = [];
      rawItems.forEach((raw, index) => {
        if (!isRecord(raw)) return;
        const poiLat = asNumber(raw.lat) ?? asNumber(raw.latitude);
        const poiLng =
          asNumber(raw.lng) ?? asNumber(raw.lon) ?? asNumber(raw.longitude);
        if (poiLat === undefined || poiLng === undefined) return;
        items.push({
          id: asString(raw.id) ?? asString(raw.kode) ?? `poi-${index}`,
          nama: asString(raw.nama) ?? asString(raw.name) ?? "POI tanpa nama",
          kategori:
            asString(raw.kategori) ?? asString(raw.category) ?? "lainnya",
          lat: poiLat,
          lng: poiLng,
          jarakM:
            asNumber(raw.jarak_m) ??
            asNumber(raw.distance_m) ??
            asNumber(raw.distance) ??
            haversineMeters(lat, lng, poiLat, poiLng),
          source: "api",
        });
      });
      return { items, source: "api" };
    } catch (error) {
      if (isAbortError(error)) throw error;
      if (
        error instanceof ApiError &&
        error.status === 404 &&
        error.code === "http_404"
      ) {
        poiEndpointMissing = true;
      } else {
        throw error;
      }
    }
  }
  return mockPois(lat, lng, radius, kategori, limit);
}

function strOrUndef(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

export async function fetchDatasets(
  signal?: AbortSignal,
): Promise<DatasetInfo> {
  const { body, meta } = await request("/releases", undefined, signal);
  const details = readResultMeta(body, meta);

  const rawData = isRecord(body) ? body.data : undefined;
  const rawItems: unknown[] = Array.isArray(rawData)
    ? rawData
    : Array.isArray(body)
      ? body
      : rawData
        ? [rawData]
        : [];
  const releases: DatasetRelease[] = rawItems
    .filter(isRecord)
    .map((item, index) => ({
      version: String(
        item.version ??
          item.versi ??
          item.release ??
          item.rilis ??
          `dataset-${index + 1}`,
      ),
      releasedAt: strOrUndef(item.released_at ?? item.tanggal ?? item.date),
      changelog: strOrUndef(item.changelog ?? item.catatan ?? item.description),
      citation: strOrUndef(
        item.citation ?? item.lisensi ?? item.license ?? item.attribution,
      ),
    }));

  return {
    current: releases[0] ?? null,
    releases,
    attribution: details.attribution,
    disclaimer: details.disclaimer,
    sourceEndpoint: "/releases",
  };
}
