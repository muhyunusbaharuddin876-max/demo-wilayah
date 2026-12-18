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

const FIXTURE_CENTER: [number, number] = [0.5, 1];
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

export function MapView({
  boundary,
  pickedPoint,
  pois,
  attribution,
  flyTarget,
  onPick,
}: MapViewProps) {
  return (
    <MapContainer
      center={FIXTURE_CENTER}
      zoom={7}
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
      <FlyTo target={flyTarget} />
      <MapAttribution attribution={attribution} />
      <BoundaryLayer feature={boundary} />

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
