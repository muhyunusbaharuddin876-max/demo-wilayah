import type { GeoJsonObject } from "geojson";
import L from "leaflet";
import { useEffect } from "react";
import {
  CircleMarker,
  GeoJSON,
  MapContainer,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import type { BoundaryFeature, Poi } from "../lib/types";

const INITIAL_CENTER: [number, number] = [-2.5489, 118.0149];
const INITIAL_ZOOM = 5;
const POI_COLORS: Record<string, string> = {
  pendidikan: "#2563eb",
  kesehatan: "#dc2626",
  kuliner: "#d97706",
  transportasi: "#059669",
};

export interface FlyTarget {
  lat: number;
  lng: number;
  zoom?: number;
  key: number;
}

interface MapViewProps {
  boundary: BoundaryFeature | null;
  childBoundaries?: BoundaryFeature[];
  pickedPoint: { lat: number; lng: number } | null;
  pois: Poi[];
  attribution: string[];
  flyTarget: FlyTarget | null;
  onPick: (lat: number, lng: number) => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function MapClickHandler({
  onPick,
}: {
  onPick: (lat: number, lng: number) => void;
}) {
  useMapEvents({
    click(event) {
      onPick(event.latlng.lat, event.latlng.lng);
    },
  });
  return null;
}

function FitBounds({ feature }: { feature: BoundaryFeature | null }) {
  const map = useMap();

  useEffect(() => {
    if (!feature?.geometry) return;
    try {
      const bounds = L.geoJSON(feature as unknown as GeoJsonObject).getBounds();
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [24, 24], maxZoom: 12 });
      }
    } catch {
      // Geometri tidak valid dari API: abaikan saja, status error ditangani panel.
    }
  }, [feature, map]);

  return null;
}

function FitChildBounds({ features }: { features: BoundaryFeature[] }) {
  const map = useMap();

  useEffect(() => {
    if (features.length === 0) return;
    try {
      const collection = {
        type: "FeatureCollection",
        features,
      } as unknown as GeoJsonObject;
      const bounds = L.geoJSON(collection).getBounds();
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [24, 24], maxZoom: 10 });
      }
    } catch {
      // Koleksi batas tidak valid: biarkan peta di posisi terakhir.
    }
  }, [features, map]);

  return null;
}

function FlyTo({ target }: { target: FlyTarget | null }) {
  const map = useMap();

  useEffect(() => {
    if (!target) return;
    map.flyTo([target.lat, target.lng], target.zoom ?? map.getZoom(), {
      duration: 0.6,
    });
  }, [target, map]);

  return null;
}

function MapAttribution({ attribution }: { attribution: string[] }) {
  const map = useMap();

  useEffect(() => {
    const items = attribution
      .filter((item) => item.trim() !== "")
      .map(escapeHtml);
    for (const item of items) map.attributionControl.addAttribution(item);
    return () => {
      for (const item of items) map.attributionControl.removeAttribution(item);
    };
  }, [attribution, map]);

  return null;
}

function BoundaryLayer({ feature }: { feature: BoundaryFeature | null }) {
  if (!feature) return null;
  return (
    <GeoJSON
      key={
        JSON.stringify(feature.properties ?? {}) +
        String(feature.geometry?.type)
      }
      data={feature as unknown as GeoJsonObject}
      pathOptions={{
        color: "#1d4ed8",
        weight: 2.5,
        fillColor: "#3b82f6",
        fillOpacity: 0.14,
      }}
    />
  );
}

function ChildBoundaryLayer({ features }: { features: BoundaryFeature[] }) {
  if (features.length === 0) return null;
  return (
    <>
      {features.map((feature) => {
        const props = (feature.properties ?? {}) as Record<string, unknown>;
        const quality = (props.quality ?? null) as Record<
          string,
          unknown
        > | null;
        const status =
          quality && typeof quality.boundary_status === "string"
            ? quality.boundary_status
            : undefined;
        return (
          <GeoJSON
            key={`${String(props.code ?? "tanpa-kode")}-${String(props.name ?? "")}`}
            data={feature as unknown as GeoJsonObject}
            pathOptions={{
              color: "#c2410c",
              weight: 2,
              fillColor: "#fb923c",
              fillOpacity: 0.12,
            }}
          >
            <Tooltip sticky>
              {String(props.name ?? "Wilayah anak")}
              {status ? ` · ${status}` : ""}
            </Tooltip>
          </GeoJSON>
        );
      })}
    </>
  );
}

export function MapView({
  boundary,
  childBoundaries = [],
  pickedPoint,
  pois,
  attribution,
  flyTarget,
  onPick,
}: MapViewProps) {
  return (
    <MapContainer
      center={INITIAL_CENTER}
      zoom={INITIAL_ZOOM}
      minZoom={2}
      maxZoom={18}
      className="map"
      scrollWheelZoom
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <MapClickHandler onPick={onPick} />
      <FitBounds feature={boundary} />
      <FitChildBounds features={childBoundaries} />
      <FlyTo target={flyTarget} />
      <MapAttribution attribution={attribution} />
      <BoundaryLayer feature={boundary} />
      <ChildBoundaryLayer features={childBoundaries} />

      {pickedPoint && (
        <CircleMarker
          center={[pickedPoint.lat, pickedPoint.lng]}
          radius={8}
          pathOptions={{
            color: "#ffffff",
            weight: 2,
            fillColor: "#dc2626",
            fillOpacity: 1,
          }}
        >
          <Tooltip direction="top" offset={[0, -8]}>
            Titik dipilih: {pickedPoint.lat.toFixed(5)},{" "}
            {pickedPoint.lng.toFixed(5)}
          </Tooltip>
        </CircleMarker>
      )}

      {pois.map((poi) => (
        <CircleMarker
          key={poi.id}
          center={[poi.lat, poi.lng]}
          radius={7}
          pathOptions={{
            color: "#ffffff",
            weight: 2,
            fillColor: POI_COLORS[poi.kategori] ?? "#7c3aed",
            fillOpacity: 0.95,
          }}
        >
          <Tooltip direction="top" offset={[0, -6]}>
            {poi.nama} · {poi.kategori} · {Math.round(poi.jarakM)} m
          </Tooltip>
        </CircleMarker>
      ))}
    </MapContainer>
  );
}
