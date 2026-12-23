import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { FlyTarget } from "./components/MapView";
import { MapView } from "./components/MapView";
import {
  ApiError,
  describeApiError,
  fetchBoundaries,
  fetchBoundary,
  fetchDatasets,
  fetchElevation,
  fetchNearbyPois,
  fetchRegions,
  fetchReverse,
  isAbortError,
  levelLabel,
  POI_CATEGORIES,
  searchRegions,
  setErrorListener,
  setSimulatedFailure,
  setTelemetryListener,
} from "./lib/api";
import type {
  ApiTelemetry,
  BoundaryFeature,
  DatasetInfo,
  ElevationResult,
  Pagination,
  Poi,
  Region,
  RegionLevel,
  ReverseResult,
  SimulatedFailure,
} from "./lib/types";
import "./App.css";

type LoadState = "idle" | "loading" | "success" | "empty" | "error";

interface ListState<T> {
  status: LoadState;
  items: T[];
  error?: string;
  release?: string;
  attribution?: string[];
  disclaimer?: string;
}

interface SelectTier {
  status: LoadState;
  items: Region[];
  error?: string;
}

interface BoundaryState {
  status: LoadState;
  feature: BoundaryFeature | null;
  note?: string;
  error?: string;
  release?: string;
  attribution?: string[];
  disclaimer?: string;
}

interface ChildBoundariesState {
  status: LoadState;
  features: BoundaryFeature[];
  pagination?: Pagination;
  release?: string;
  attribution?: string[];
  disclaimer?: string;
  error?: string;
  page: number;
  limit: number;
  parentCode?: string;
}

interface ReverseState {
  status: LoadState;
  result?: ReverseResult;
  error?: string;
}

interface ElevationState {
  status: LoadState;
  result?: ElevationResult;
  error?: string;
}

interface PoiState {
  status: LoadState;
  items: Poi[];
  source?: "api" | "mock";
  note?: string;
  error?: string;
  center?: { lat: number; lng: number };
}

interface DatasetState {
  status: LoadState;
  info?: DatasetInfo;
  error?: string;
}

const INITIAL_CENTER = { lat: -2.5489, lng: 118.0149 };
const OUTSIDE_SAMPLE = { lat: -7.3167, lng: 174.7 };
const CHILD_PAGE_SIZE = 10;

function LoadingLine({ label }: { label: string }) {
  return (
    <p className="loading-line" role="status">
      <span className="spinner" aria-hidden="true" />
      {label}
    </p>
  );
}

function Badge({
  tone,
  children,
}: {
  tone: "api" | "mock" | "info" | "warn";
  children: ReactNode;
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

function boundaryQuality(feature: BoundaryFeature | null) {
  const props = feature?.properties;
  if (!props || typeof props !== "object") return null;
  const quality = (props as Record<string, unknown>).quality;
  if (!quality || typeof quality !== "object") return null;
  const record = quality as Record<string, unknown>;
  const result = {
    status:
      typeof record.boundary_status === "string"
        ? record.boundary_status
        : undefined,
    source: typeof record.source === "string" ? record.source : undefined,
    sourceDate:
      typeof record.source_date === "string" ? record.source_date : undefined,
  };
  return result.status || result.source || result.sourceDate ? result : null;
}

function App() {
  const [simMode, setSimMode] = useState<"normal" | SimulatedFailure>("normal");
  const [telemetry, setTelemetry] = useState<ApiTelemetry | null>(null);
  const [globalAlert, setGlobalAlert] = useState<string | null>(null);
  const [attribution, setAttribution] = useState<string[]>([]);

  const [datasetState, setDatasetState] = useState<DatasetState>({
    status: "loading",
  });

  const [provinces, setProvinces] = useState<SelectTier>({
    status: "loading",
    items: [],
  });
  const [regencies, setRegencies] = useState<SelectTier>({
    status: "idle",
    items: [],
  });
  const [districts, setDistricts] = useState<SelectTier>({
    status: "idle",
    items: [],
  });
  const [provinceCode, setProvinceCode] = useState("");
  const [regencyCode, setRegencyCode] = useState("");
  const [districtCode, setDistrictCode] = useState("");

  const [selectedRegion, setSelectedRegion] = useState<Region | null>(null);
  const [boundaryState, setBoundaryState] = useState<BoundaryState>({
    status: "idle",
    feature: null,
  });
  const [childBoundaries, setChildBoundaries] = useState<ChildBoundariesState>({
    status: "idle",
    features: [],
    page: 1,
    limit: CHILD_PAGE_SIZE,
  });

  const [query, setQuery] = useState("");
  const [searchLevel, setSearchLevel] = useState("");
  const [searchState, setSearchState] = useState<ListState<Region>>({
    status: "idle",
    items: [],
  });

  const [pickedPoint, setPickedPoint] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [reverseState, setReverseState] = useState<ReverseState>({
    status: "idle",
  });
  const [elevationState, setElevationState] = useState<ElevationState>({
    status: "idle",
  });
  const [flyTarget, setFlyTarget] = useState<FlyTarget | null>(null);

  const [poiRadius, setPoiRadius] = useState(1000);
  const [poiKategori, setPoiKategori] = useState("semua");
  const [poiState, setPoiState] = useState<PoiState>({
    status: "idle",
    items: [],
  });

  const boundaryAbortRef = useRef<AbortController | null>(null);
  const childBoundaryAbortRef = useRef<AbortController | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);
  const elevationAbortRef = useRef<AbortController | null>(null);
  const poiAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      boundaryAbortRef.current?.abort();
      childBoundaryAbortRef.current?.abort();
      reverseAbortRef.current?.abort();
      elevationAbortRef.current?.abort();
      poiAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setSimulatedFailure(simMode === "normal" ? null : simMode);
  }, [simMode]);

  useEffect(() => {
    const offTelemetry = setTelemetryListener((next) => {
      setTelemetry(next);
      if (next.attribution && next.attribution.length > 0) {
        setAttribution(next.attribution);
      }
      if (next.status !== null && next.status < 400) {
        setGlobalAlert(null);
      }
    });
    const offError = setErrorListener((error) => {
      if (error.code === "unauthorized" || error.code === "rate_limited") {
        setGlobalAlert(describeApiError(error));
      }
    });
    return () => {
      offTelemetry();
      offError();
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: muat ulang data saat mode uji berubah
  useEffect(() => {
    const controller = new AbortController();
    setDatasetState({ status: "loading" });
    fetchDatasets(controller.signal)
      .then((info) => {
        if (controller.signal.aborted) return;
        setDatasetState({ status: "success", info });
        if (info.attribution.length > 0) setAttribution(info.attribution);
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setDatasetState({ status: "error", error: describeApiError(error) });
      });
    return () => controller.abort();
  }, [simMode]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: muat ulang data saat mode uji berubah
  useEffect(() => {
    const controller = new AbortController();
    setProvinceCode("");
    setRegencyCode("");
    setDistrictCode("");
    setRegencies({ status: "idle", items: [] });
    setDistricts({ status: "idle", items: [] });
    setProvinces({ status: "loading", items: [] });
    fetchRegions({ level: 1, limit: 100 }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setProvinces(
          result.items.length > 0
            ? { status: "success", items: result.items }
            : { status: "empty", items: [] },
        );
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setProvinces({
          status: "error",
          items: [],
          error: describeApiError(error),
        });
      });
    return () => controller.abort();
  }, [simMode]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: muat ulang data saat mode uji berubah
  useEffect(() => {
    if (!provinceCode) {
      setRegencies({ status: "idle", items: [] });
      return;
    }
    const controller = new AbortController();
    setRegencies({ status: "loading", items: [] });
    fetchRegions(
      { level: 2, parent: provinceCode, limit: 200 },
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setRegencies(
          result.items.length > 0
            ? { status: "success", items: result.items }
            : { status: "empty", items: [] },
        );
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setRegencies({
          status: "error",
          items: [],
          error: describeApiError(error),
        });
      });
    return () => controller.abort();
  }, [provinceCode, simMode]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: muat ulang data saat mode uji berubah
  useEffect(() => {
    if (!regencyCode) {
      setDistricts({ status: "idle", items: [] });
      return;
    }
    const controller = new AbortController();
    setDistricts({ status: "loading", items: [] });
    fetchRegions(
      { level: 3, parent: regencyCode, limit: 200 },
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setDistricts(
          result.items.length > 0
            ? { status: "success", items: result.items }
            : { status: "empty", items: [] },
        );
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setDistricts({
          status: "error",
          items: [],
          error: describeApiError(error),
        });
      });
    return () => controller.abort();
  }, [regencyCode, simMode]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: muat ulang data saat mode uji berubah
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setSearchState({ status: "idle", items: [] });
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearchState({ status: "loading", items: [] });
      const level =
        searchLevel === "" ? undefined : (Number(searchLevel) as RegionLevel);
      searchRegions(trimmed, level, 15, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return;
          setSearchState(
            result.items.length > 0
              ? {
                  status: "success",
                  items: result.items,
                  release: result.release,
                  attribution: result.attribution,
                  disclaimer: result.disclaimer,
                }
              : { status: "empty", items: [] },
          );
        })
        .catch((error: unknown) => {
          if (isAbortError(error)) return;
          setSearchState({
            status: "error",
            items: [],
            error: describeApiError(error),
          });
        });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, searchLevel, simMode]);

  async function selectRegion(region: Region) {
    boundaryAbortRef.current?.abort();
    childBoundaryAbortRef.current?.abort();
    setChildBoundaries({
      status: "idle",
      features: [],
      page: 1,
      limit: CHILD_PAGE_SIZE,
    });
    setSelectedRegion(region);

    // Wajib: jangan meminta polygon bila has_boundary=false.
    if (region.hasBoundary === false) {
      setBoundaryState({
        status: "empty",
        feature: null,
        note: `Wilayah "${region.name}" (${region.code}) tercatat has_boundary=false pada rilis ini, jadi /regions/${region.code}/boundary tidak dipanggil.`,
      });
      return;
    }

    const controller = new AbortController();
    boundaryAbortRef.current = controller;
    setBoundaryState({ status: "loading", feature: null });
    try {
      const result = await fetchBoundary(region.code, controller.signal);
      if (controller.signal.aborted) return;
      setBoundaryState({
        status: "success",
        feature: result.feature,
        release: result.release,
        attribution: result.attribution,
        disclaimer: result.disclaimer,
      });
    } catch (error: unknown) {
      if (isAbortError(error) || controller.signal.aborted) return;
      if (error instanceof ApiError && error.code === "boundary_unavailable") {
        setBoundaryState({
          status: "empty",
          feature: null,
          note: `Wilayah "${region.name}" tidak memiliki batas pada rilis dataset ini (boundary_unavailable).`,
        });
      } else {
        setBoundaryState({
          status: "error",
          feature: null,
          error: describeApiError(error),
        });
      }
    }
  }

  async function loadChildBoundaries(
    page: number,
    limit: number = childBoundaries.limit,
  ) {
    const parent = selectedRegion;
    if (!parent || parent.level >= 4) return;
    childBoundaryAbortRef.current?.abort();
    const controller = new AbortController();
    childBoundaryAbortRef.current = controller;
    setChildBoundaries((previous) => ({
      ...previous,
      status: "loading",
      error: undefined,
      page,
      limit,
      parentCode: parent.code,
    }));
    try {
      const result = await fetchBoundaries(
        {
          parent: parent.code,
          level: Math.min(parent.level + 1, 4) as RegionLevel,
          page,
          limit,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setChildBoundaries({
        status: result.features.length > 0 ? "success" : "empty",
        features: result.features,
        pagination: result.pagination,
        release: result.release,
        attribution: result.attribution,
        disclaimer: result.disclaimer,
        page: result.pagination?.page ?? page,
        limit: result.pagination?.limit ?? limit,
        parentCode: parent.code,
      });
    } catch (error: unknown) {
      if (isAbortError(error) || controller.signal.aborted) return;
      setChildBoundaries((previous) => ({
        ...previous,
        status: "error",
        features: [],
        error: describeApiError(error),
        page,
        limit,
        parentCode: parent.code,
      }));
    }
  }

  function handleProvinceChange(code: string) {
    setProvinceCode(code);
    setRegencyCode("");
    setDistrictCode("");
    setDistricts({ status: "idle", items: [] });
    if (!code) {
      boundaryAbortRef.current?.abort();
      setSelectedRegion(null);
      setBoundaryState({ status: "idle", feature: null });
      return;
    }
    const region = provinces.items.find((item) => item.code === code);
    if (region) void selectRegion(region);
  }

  function handleRegencyChange(code: string) {
    setRegencyCode(code);
    setDistrictCode("");
    const region = regencies.items.find((item) => item.code === code);
    if (region) void selectRegion(region);
  }

  function handleDistrictChange(code: string) {
    setDistrictCode(code);
    const region = districts.items.find((item) => item.code === code);
    if (region) void selectRegion(region);
  }

  function handlePick(lat: number, lng: number) {
    const point = { lat, lng };
    setPickedPoint(point);
    poiAbortRef.current?.abort();
    setPoiState({ status: "idle", items: [] });

    reverseAbortRef.current?.abort();
    const reverseController = new AbortController();
    reverseAbortRef.current = reverseController;
    setReverseState({ status: "loading" });
    fetchReverse(lat, lng, reverseController.signal)
      .then((result) => {
        if (reverseController.signal.aborted) return;
        setReverseState({
          status: result.outside ? "empty" : "success",
          result,
        });
      })
      .catch((error: unknown) => {
        if (isAbortError(error) || reverseController.signal.aborted) return;
        setReverseState({ status: "error", error: describeApiError(error) });
      });

    elevationAbortRef.current?.abort();
    const elevationController = new AbortController();
    elevationAbortRef.current = elevationController;
    setElevationState({ status: "loading" });
    fetchElevation(lat, lng, elevationController.signal)
      .then((result) => {
        if (elevationController.signal.aborted) return;
        setElevationState({ status: "success", result });
      })
      .catch((error: unknown) => {
        if (isAbortError(error) || elevationController.signal.aborted) return;
        setElevationState({ status: "error", error: describeApiError(error) });
      });
  }

  function pickOutsideSample() {
    setFlyTarget({ ...OUTSIDE_SAMPLE, zoom: 10, key: Date.now() });
    handlePick(OUTSIDE_SAMPLE.lat, OUTSIDE_SAMPLE.lng);
  }

  async function handlePoiSearch() {
    const center = pickedPoint ?? INITIAL_CENTER;
    poiAbortRef.current?.abort();
    const controller = new AbortController();
    poiAbortRef.current = controller;
    setPoiState({ status: "loading", items: [], center });
    try {
      const result = await fetchNearbyPois(
        center.lat,
        center.lng,
        poiRadius,
        poiKategori,
        20,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setPoiState({
        status: result.items.length > 0 ? "success" : "empty",
        items: result.items,
        source: result.source,
        note: result.note,
        center,
      });
    } catch (error: unknown) {
      if (isAbortError(error) || controller.signal.aborted) return;
      setPoiState({
        status: "error",
        items: [],
        error: describeApiError(error),
        center,
      });
    }
  }

  const rateLimitText =
    telemetry && (telemetry.limit || telemetry.remaining)
      ? `${telemetry.remaining ?? "?"} / ${telemetry.limit ?? "?"} tersisa${
          telemetry.reset ? ` (reset ${telemetry.reset})` : ""
        }`
      : "tidak tersedia — sandbox tidak mengirim header X-RateLimit-*";
  const dataVersion =
    telemetry?.release ??
    telemetry?.dataVersion ??
    datasetState.info?.current?.version ??
    "—";
  const fallbackAttribution =
    attribution.length > 0
      ? attribution
      : datasetState.info?.attribution &&
          datasetState.info.attribution.length > 0
        ? datasetState.info.attribution
        : [];
  const fallbackDisclaimer =
    reverseState.result?.disclaimer ??
    boundaryState.disclaimer ??
    telemetry?.disclaimer ??
    datasetState.info?.disclaimer;
  const reverseAttribution =
    reverseState.result?.attribution &&
    reverseState.result.attribution.length > 0
      ? reverseState.result.attribution
      : fallbackAttribution;
  const reverseHierarchy = reverseState.result?.hierarchy ?? [];
  const selectedQuality = boundaryQuality(boundaryState.feature);
  const childPagination = childBoundaries.pagination;
  const childTotalPages = childPagination
    ? Math.max(
        1,
        Math.ceil(childPagination.total / Math.max(1, childPagination.limit)),
      )
    : 1;
  const childPage = childBoundaries.page;

  return (
    <div className="app">
      <aside className="sidebar">
        <header className="app-header">
          <div>
            <h1>Demo Wilayah</h1>
            <p className="subtitle">
              React + Leaflet · proxy Vite ke sandbox Geo API
            </p>
          </div>
        </header>

        {globalAlert && (
          <div className="alert alert-error" role="alert">
            {globalAlert}
          </div>
        )}

        <section className="card card-compact">
          <label className="field">
            <span>Mode uji (mock error)</span>
            <select
              value={simMode}
              onChange={(event) =>
                setSimMode(event.target.value as "normal" | SimulatedFailure)
              }
            >
              <option value="normal">Normal (panggil sandbox)</option>
              <option value="401">Simulasi 401 — API key salah</option>
              <option value="429">Simulasi 429 — rate limit</option>
            </select>
          </label>
          <p className="hint">
            Mock hanya untuk memicu error 401/429 yang sulit diuji langsung di
            sandbox.
          </p>
        </section>

        <section className="card">
          <h2>Cari wilayah</h2>
          <div className="field-row">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Contoh: Barat (min. 3 huruf)"
              aria-label="Cari wilayah"
            />
          </div>
          <label className="field field-inline">
            <span>Level</span>
            <select
              value={searchLevel}
              onChange={(event) => setSearchLevel(event.target.value)}
            >
              <option value="">Semua level</option>
              <option value="1">Provinsi</option>
              <option value="2">Kabupaten/Kota</option>
              <option value="3">Kecamatan</option>
              <option value="4">Desa/Kelurahan</option>
            </select>
          </label>

          {query.trim().length > 0 && query.trim().length < 3 && (
            <p className="hint">
              Ketik minimal 3 huruf untuk mulai mencari (debounce 350 ms).
            </p>
          )}
          {query.trim().length === 0 && (
            <p className="hint">
              Cari nama wilayah (min. 3 huruf), misalnya “Jakarta”, “Bandung”,
              atau “Indonesia”. Hasil tanpa polygon ditandai dan tidak akan
              memanggil endpoint batas.
            </p>
          )}
          {searchState.status === "loading" && (
            <LoadingLine label="Mencari wilayah…" />
          )}
          {searchState.status === "empty" && (
            <p className="hint">
              Tidak ada wilayah yang cocok dengan “{query.trim()}”.
            </p>
          )}
          {searchState.status === "error" && (
            <p className="error-text">{searchState.error}</p>
          )}
          {searchState.status === "success" && (
            <ul className="result-list">
              {searchState.items.map((region) => (
                <li key={region.code}>
                  <button
                    type="button"
                    className={
                      selectedRegion?.code === region.code
                        ? "result-btn active"
                        : "result-btn"
                    }
                    onClick={() => void selectRegion(region)}
                  >
                    <span className="result-name">{region.name}</span>
                    <span className="result-meta">
                      {levelLabel(region.level)} · {region.code}
                      {region.hasBoundary ? "" : " · tanpa polygon"}
                      {region.quality?.boundary_status
                        ? ` · ${region.quality.boundary_status}`
                        : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {searchState.status === "success" && (
            <p className="hint">
              <strong>Rilis:</strong> {searchState.release ?? "—"}
              {searchState.attribution && searchState.attribution.length > 0
                ? ` · Atribusi: ${searchState.attribution.join(" · ")}`
                : ""}
            </p>
          )}
          {searchState.status === "success" && searchState.disclaimer && (
            <p className="hint">
              <strong>Disclaimer:</strong> {searchState.disclaimer}
            </p>
          )}
        </section>

        <section className="card">
          <h2>Dropdown wilayah</h2>
          <label className="field">
            <span>Provinsi</span>
            <select
              value={provinceCode}
              onChange={(event) => handleProvinceChange(event.target.value)}
              disabled={provinces.status === "loading"}
            >
              <option value="">
                {provinces.status === "loading"
                  ? "Memuat provinsi…"
                  : "Pilih provinsi"}
              </option>
              {provinces.items.map((region) => (
                <option key={region.code} value={region.code}>
                  {region.name} ({region.code})
                </option>
              ))}
            </select>
          </label>
          {provinces.status === "error" && (
            <p className="error-text">{provinces.error}</p>
          )}
          {provinces.status === "empty" && (
            <p className="hint">Tidak ada data provinsi.</p>
          )}

          <label className="field">
            <span>Kabupaten/Kota</span>
            <select
              value={regencyCode}
              onChange={(event) => handleRegencyChange(event.target.value)}
              disabled={!provinceCode || regencies.status === "loading"}
            >
              <option value="">
                {!provinceCode
                  ? "Pilih provinsi dulu"
                  : regencies.status === "loading"
                    ? "Memuat kabupaten/kota…"
                    : "Pilih kabupaten/kota"}
              </option>
              {regencies.items.map((region) => (
                <option key={region.code} value={region.code}>
                  {region.name} ({region.code})
                </option>
              ))}
            </select>
          </label>
          {regencies.status === "loading" && (
            <LoadingLine label="Memuat kabupaten/kota…" />
          )}
          {regencies.status === "error" && (
            <p className="error-text">{regencies.error}</p>
          )}
          {regencies.status === "empty" && (
            <p className="hint">Tidak ada kabupaten/kota untuk provinsi ini.</p>
          )}

          <label className="field">
            <span>Kecamatan</span>
            <select
              value={districtCode}
              onChange={(event) => handleDistrictChange(event.target.value)}
              disabled={!regencyCode || districts.status === "loading"}
            >
              <option value="">
                {!regencyCode
                  ? "Pilih kabupaten/kota dulu"
                  : districts.status === "loading"
                    ? "Memuat kecamatan…"
                    : "Pilih kecamatan"}
              </option>
              {districts.items.map((region) => (
                <option key={region.code} value={region.code}>
                  {region.name} ({region.code})
                </option>
              ))}
            </select>
          </label>
          {districts.status === "loading" && (
            <LoadingLine label="Memuat kecamatan…" />
          )}
          {districts.status === "error" && (
            <p className="error-text">{districts.error}</p>
          )}
          {districts.status === "empty" && (
            <p className="hint">
              Tidak ada kecamatan untuk kabupaten/kota ini.
            </p>
          )}
        </section>

        {selectedRegion && (
          <section className="card">
            <h2>Wilayah terpilih</h2>
            <dl className="kv-list">
              <div>
                <dt>Nama</dt>
                <dd>{selectedRegion.name}</dd>
              </div>
              <div>
                <dt>Kode</dt>
                <dd>
                  <code>{selectedRegion.code}</code>
                </dd>
              </div>
              <div>
                <dt>Level</dt>
                <dd>
                  {levelLabel(selectedRegion.level)} ({selectedRegion.type})
                </dd>
              </div>
            </dl>
            {boundaryState.status === "loading" && (
              <LoadingLine label="Memuat batas wilayah (GeoJSON)…" />
            )}
            {boundaryState.status === "success" && (
              <>
                <p className="ok-text">
                  Batas wilayah berhasil digambar dan peta di-zoom ke batas.
                </p>
                <dl className="kv-list">
                  <div>
                    <dt>Status batas</dt>
                    <dd>
                      {selectedQuality?.status ? (
                        <Badge
                          tone={
                            selectedQuality.status === "final" ? "api" : "info"
                          }
                        >
                          {selectedQuality.status}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Rilis</dt>
                    <dd>{boundaryState.release ?? "—"}</dd>
                  </div>
                  {selectedQuality?.source && (
                    <div>
                      <dt>Sumber</dt>
                      <dd>
                        {selectedQuality.source}
                        {selectedQuality.sourceDate
                          ? ` (${selectedQuality.sourceDate})`
                          : ""}
                      </dd>
                    </div>
                  )}
                </dl>
                {boundaryState.disclaimer && (
                  <p className="hint">
                    <strong>Disclaimer:</strong> {boundaryState.disclaimer}
                  </p>
                )}
                {boundaryState.attribution &&
                  boundaryState.attribution.length > 0 && (
                    <p className="hint">
                      <strong>Atribusi:</strong>{" "}
                      {boundaryState.attribution.join(" · ")}
                    </p>
                  )}
              </>
            )}
            {boundaryState.status === "empty" && (
              <p className="warn-text">{boundaryState.note}</p>
            )}
            {boundaryState.status === "error" && (
              <p className="error-text">{boundaryState.error}</p>
            )}
          </section>
        )}

        {selectedRegion && (
          <section className="card">
            <h2>Batas anak wilayah (/boundaries)</h2>
            <p className="hint">
              Nilai tambah:{" "}
              <code>
                /boundaries?parent=…&amp;level=…&amp;page=…&amp;limit=…&amp;detail=full
              </code>
              . Parent: <strong>{selectedRegion.name}</strong> (
              <code>{selectedRegion.code}</code>).
            </p>
            {selectedRegion.level >= 4 ? (
              <p className="hint">
                Level desa/kelurahan tidak memiliki anak wilayah.
              </p>
            ) : (
              <>
                <div className="field-grid">
                  <label className="field">
                    <span>Level anak</span>
                    <input
                      readOnly
                      value={`${levelLabel(
                        Math.min(selectedRegion.level + 1, 4) as RegionLevel,
                      )} (${Math.min(selectedRegion.level + 1, 4)})`}
                    />
                  </label>
                  <label className="field">
                    <span>Per halaman</span>
                    <select
                      value={childBoundaries.limit}
                      disabled={childBoundaries.status === "loading"}
                      onChange={(event) =>
                        void loadChildBoundaries(1, Number(event.target.value))
                      }
                    >
                      {[5, 10, 25, 50].map((size) => (
                        <option key={size} value={size}>
                          {size}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={childBoundaries.status === "loading"}
                  onClick={() => void loadChildBoundaries(childPage)}
                >
                  {childBoundaries.status === "loading"
                    ? "Memuat…"
                    : "Muat batas anak wilayah"}
                </button>
                {childBoundaries.status === "loading" && (
                  <LoadingLine label="Memuat /boundaries…" />
                )}
                {childBoundaries.status === "error" && (
                  <p className="error-text">{childBoundaries.error}</p>
                )}
                {childBoundaries.status === "empty" && (
                  <p className="hint">
                    Tidak ada polygon anak wilayah pada halaman ini.
                  </p>
                )}
                {(childBoundaries.status === "success" ||
                  childBoundaries.status === "empty") &&
                  childPagination && (
                    <>
                      <dl className="kv-list">
                        <div>
                          <dt>Halaman</dt>
                          <dd>
                            {childPage} dari {childTotalPages}
                          </dd>
                        </div>
                        <div>
                          <dt>Total anak</dt>
                          <dd>{childPagination.total}</dd>
                        </div>
                        <div>
                          <dt>Tanpa polygon</dt>
                          <dd>{childPagination.without_boundary ?? "—"}</dd>
                        </div>
                        <div>
                          <dt>Rilis</dt>
                          <dd>{childBoundaries.release ?? "—"}</dd>
                        </div>
                      </dl>
                      <div className="page-row">
                        <button
                          type="button"
                          className="btn btn-small"
                          disabled={childPage <= 1}
                          onClick={() =>
                            void loadChildBoundaries(childPage - 1)
                          }
                        >
                          ← Sebelumnya
                        </button>
                        <button
                          type="button"
                          className="btn btn-small"
                          disabled={childPage >= childTotalPages}
                          onClick={() =>
                            void loadChildBoundaries(childPage + 1)
                          }
                        >
                          Berikutnya →
                        </button>
                      </div>
                    </>
                  )}
                {childBoundaries.status === "success" && (
                  <ul className="result-list">
                    {childBoundaries.features.map((feature) => {
                      const props = (feature.properties ?? {}) as Record<
                        string,
                        unknown
                      >;
                      const quality = (props.quality ?? null) as Record<
                        string,
                        unknown
                      > | null;
                      const boundaryStatus =
                        quality && typeof quality.boundary_status === "string"
                          ? quality.boundary_status
                          : undefined;
                      return (
                        <li
                          key={`${String(props.code ?? "tanpa-kode")}-${String(props.name ?? "")}`}
                          className="poi-item"
                        >
                          <span className="result-name">
                            {String(props.name ?? "Tanpa nama")}
                          </span>
                          <span className="result-meta">
                            {String(props.code ?? "—")}
                            {boundaryStatus ? ` · ${boundaryStatus}` : ""}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {childBoundaries.disclaimer && (
                  <p className="hint">
                    <strong>Disclaimer:</strong> {childBoundaries.disclaimer}
                  </p>
                )}
                {childBoundaries.attribution &&
                  childBoundaries.attribution.length > 0 && (
                    <p className="hint">
                      <strong>Atribusi:</strong>{" "}
                      {childBoundaries.attribution.join(" · ")}
                    </p>
                  )}
              </>
            )}
          </section>
        )}

        <section className="card">
          <h2>Klik peta</h2>
          {!pickedPoint && (
            <p className="hint">
              Klik titik di peta untuk melihat hierarki wilayah dari
              <code> /locate</code>, status batas, rilis data, atribusi, dan
              disclaimer. Data sandbox saat ini memakai rilis nyata; klik titik
              di daratan Indonesia.
            </p>
          )}
          {pickedPoint && (
            <>
              <div className="coord">
                Lat {pickedPoint.lat.toFixed(6)}, Lng{" "}
                {pickedPoint.lng.toFixed(6)}
              </div>
              <button
                type="button"
                className="btn btn-small"
                onClick={pickOutsideSample}
              >
                Uji titik di luar cakupan / laut
              </button>

              <h3>Hierarki wilayah (/locate)</h3>
              {reverseState.status === "loading" && (
                <LoadingLine label="Mencari wilayah…" />
              )}
              {reverseState.status === "error" && (
                <p className="error-text">{reverseState.error}</p>
              )}
              {reverseState.status === "empty" &&
                reverseState.result?.outside && (
                  <div className="notice notice-warn">
                    <strong>Titik di luar cakupan data / laut.</strong>
                    <p>{reverseState.result.reason}</p>
                    <p className="muted">
                      Kode API: <code>outside_coverage</code>. Titik tidak
                      berada di dalam rilis data yang dipakai. Coba klik titik
                      lain di daratan.
                    </p>
                    {reverseState.result.release && (
                      <p className="muted">
                        Rilis: {reverseState.result.release}
                      </p>
                    )}
                  </div>
                )}
              {reverseState.status === "success" && reverseState.result && (
                <>
                  <dl className="kv-list">
                    <div>
                      <dt>Level tercapai</dt>
                      <dd>
                        {reverseState.result.matchedLevel !== undefined
                          ? `${reverseState.result.matchedLevel} (${levelLabel(reverseState.result.matchedLevel)})`
                          : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt>Status batas titik</dt>
                      <dd>
                        {reverseState.result.boundaryStatus ? (
                          <Badge
                            tone={
                              reverseState.result.boundaryStatus === "final"
                                ? "api"
                                : "info"
                            }
                          >
                            {reverseState.result.boundaryStatus}
                          </Badge>
                        ) : (
                          "—"
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Rilis data</dt>
                      <dd>
                        {reverseState.result.release ??
                          reverseState.result.versiData ??
                          "—"}
                      </dd>
                    </div>
                  </dl>

                  <ol className="hierarchy-list">
                    {reverseHierarchy.map((item) => {
                      const boundaryStatus = item.quality?.boundary_status;
                      return (
                        <li
                          key={`${item.level ?? "x"}-${item.kode}`}
                          className="hierarchy-item"
                        >
                          <div className="hierarchy-main">
                            <span className="hierarchy-level">
                              {levelLabel(item.level ?? 0)}
                            </span>
                            <strong>{item.nama}</strong>
                            <span className="hierarchy-code">{item.kode}</span>
                          </div>
                          <div className="hierarchy-badges">
                            {item.hasBoundary === true && (
                              <Badge tone="api">polygon tersedia</Badge>
                            )}
                            {item.hasBoundary === false && (
                              <Badge tone="warn">tanpa polygon</Badge>
                            )}
                            {boundaryStatus && (
                              <Badge
                                tone={
                                  boundaryStatus === "final" ? "api" : "info"
                                }
                              >
                                {boundaryStatus}
                              </Badge>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                  {reverseHierarchy.length === 0 && (
                    <p className="hint">
                      API tidak mengembalikan hierarki untuk titik ini.
                    </p>
                  )}
                  {fallbackDisclaimer && (
                    <p className="hint">
                      <strong>Disclaimer:</strong> {fallbackDisclaimer}
                    </p>
                  )}
                  {reverseAttribution.length > 0 && (
                    <p className="hint">
                      <strong>Atribusi:</strong>{" "}
                      {reverseAttribution.join(" · ")}
                    </p>
                  )}
                </>
              )}

              <h3>Elevasi</h3>
              {elevationState.status === "loading" && (
                <LoadingLine label="Mengambil elevasi…" />
              )}
              {elevationState.status === "error" && (
                <p className="error-text">{elevationState.error}</p>
              )}
              {elevationState.status === "success" && elevationState.result && (
                <div>
                  <div className="elev-value">
                    {elevationState.result.elevationM} <span>m</span>
                  </div>
                  <p>
                    <Badge
                      tone={
                        elevationState.result.source === "mock" ? "mock" : "api"
                      }
                    >
                      {elevationState.result.source === "mock"
                        ? "Mock lokal"
                        : "API"}
                    </Badge>
                  </p>
                  {elevationState.result.note && (
                    <p className="hint">{elevationState.result.note}</p>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        <section className="card">
          <h2>POI sekitar</h2>
          <div className="field-grid">
            <label className="field">
              <span>Radius</span>
              <select
                value={poiRadius}
                onChange={(event) => setPoiRadius(Number(event.target.value))}
              >
                <option value={500}>500 m</option>
                <option value={1000}>1.000 m</option>
                <option value={2000}>2.000 m</option>
                <option value={3000}>3.000 m</option>
                <option value={5000}>5.000 m (maks.)</option>
              </select>
            </label>
            <label className="field">
              <span>Kategori</span>
              <select
                value={poiKategori}
                onChange={(event) => setPoiKategori(event.target.value)}
              >
                {POI_CATEGORIES.map((category) => (
                  <option key={category.value} value={category.value}>
                    {category.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handlePoiSearch()}
            disabled={poiState.status === "loading"}
          >
            {poiState.status === "loading"
              ? "Mencari POI…"
              : "Cari POI sekitar"}
          </button>
          <p className="hint">
            Pusat:{" "}
            {pickedPoint
              ? `titik klik (${pickedPoint.lat.toFixed(4)}, ${pickedPoint.lng.toFixed(4)})`
              : `pusat awal peta (${INITIAL_CENTER.lat}, ${INITIAL_CENTER.lng})`}
            .
          </p>
          {poiState.status === "loading" && (
            <LoadingLine label="Mengambil POI…" />
          )}
          {poiState.status === "error" && (
            <p className="error-text">{poiState.error}</p>
          )}
          {poiState.status === "empty" && (
            <p className="hint">Tidak ada POI pada radius dan kategori ini.</p>
          )}
          {poiState.status === "success" && (
            <>
              <p>
                <Badge tone={poiState.source === "mock" ? "mock" : "api"}>
                  {poiState.source === "mock" ? "Mock lokal" : "API"}
                </Badge>{" "}
                <span className="hint">
                  {poiState.items.length} POI ditemukan
                </span>
              </p>
              {poiState.note && <p className="hint">{poiState.note}</p>}
              <ul className="result-list">
                {poiState.items.map((poi) => (
                  <li key={poi.id} className="poi-item">
                    <span className="result-name">{poi.nama}</span>
                    <span className="result-meta">
                      {poi.kategori} · {Math.round(poi.jarakM)} m ·{" "}
                      {poi.lat.toFixed(4)}, {poi.lng.toFixed(4)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="card">
          <h2>Dataset &amp; lisensi</h2>
          {datasetState.status === "loading" && (
            <LoadingLine label="Memuat info dataset…" />
          )}
          {datasetState.status === "error" && (
            <p className="error-text">{datasetState.error}</p>
          )}
          {datasetState.status === "success" && datasetState.info && (
            <>
              <dl className="kv-list">
                <div>
                  <dt>Versi</dt>
                  <dd>
                    <strong>{datasetState.info.current?.version ?? "—"}</strong>
                  </dd>
                </div>
                {datasetState.info.current?.releasedAt && (
                  <div>
                    <dt>Rilis</dt>
                    <dd>{datasetState.info.current.releasedAt}</dd>
                  </div>
                )}
                {datasetState.info.current?.citation && (
                  <div>
                    <dt>Lisensi / sitasi</dt>
                    <dd>{datasetState.info.current.citation}</dd>
                  </div>
                )}
                {datasetState.info.current?.changelog && (
                  <div>
                    <dt>Catatan</dt>
                    <dd>{datasetState.info.current.changelog}</dd>
                  </div>
                )}
              </dl>
              <p className="hint">
                Endpoint: <code>{datasetState.info.sourceEndpoint}</code>
              </p>
              {datasetState.info.disclaimer && (
                <p className="hint">{datasetState.info.disclaimer}</p>
              )}
            </>
          )}
          <p className="hint">
            Rate limit: {rateLimitText}. Versi data: {dataVersion}.
          </p>
          <p className="hint">
            API key hanya ada di <code>.env</code> server Vite; browser
            memanggil <code>/api/*</code> lewat proxy.
          </p>
        </section>
      </aside>

      <main className="map-wrap">
        <MapView
          boundary={boundaryState.feature}
          childBoundaries={childBoundaries.features}
          pickedPoint={pickedPoint}
          pois={poiState.items}
          attribution={fallbackAttribution}
          flyTarget={flyTarget}
          onPick={handlePick}
        />

        <div className="map-status" aria-live="polite">
          <div className="status-row">
            <span
              className={`status-dot ${simMode === "normal" ? "ok" : "sim"}`}
            />
            <span>
              {simMode === "normal"
                ? "Mode: sandbox API"
                : `Mode: simulasi ${simMode}`}
            </span>
          </div>
          <div>Rate limit: {rateLimitText}</div>
          <div>Versi data: {dataVersion}</div>
          {telemetry?.requestId && (
            <div className="mono">Request: {telemetry.requestId}</div>
          )}
        </div>

        {(fallbackAttribution.length > 0 || fallbackDisclaimer) && (
          <div className="map-attribution">
            {fallbackAttribution.length > 0 && (
              <div>
                <strong>Atribusi data:</strong>{" "}
                {fallbackAttribution.join(" · ")}
              </div>
            )}
            {fallbackDisclaimer && (
              <div>
                <strong>Disclaimer:</strong> {fallbackDisclaimer}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
