"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";

const DEFAULT_CENTER: [number, number] = [14.5995, 120.9842]; // Metro Manila default

const PIN_ICON = L.divIcon({
  className: "enrow-map-pin",
  html: `<svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M14 0C6.268 0 0 6.268 0 14C0 24.5 14 36 14 36C14 36 28 24.5 28 14C28 6.268 21.732 0 14 0Z" fill="#1D4ED8"/>
    <circle cx="14" cy="14" r="5" fill="#FFFFFF"/>
  </svg>`,
  iconSize: [28, 36],
  iconAnchor: [14, 36],
});

function RecenterMap({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], Math.max(map.getZoom(), 15));
  }, [lat, lng, map]);
  return null;
}

function ClickHandler({
  readOnly,
  onChange,
}: {
  readOnly: boolean;
  onChange?: (coords: { lat: number; lng: number }) => void;
}) {
  useMapEvents({
    click(e) {
      if (!readOnly && onChange) {
        onChange({ lat: Number(e.latlng.lat.toFixed(6)), lng: Number(e.latlng.lng.toFixed(6)) });
      }
    },
  });
  return null;
}

export interface VenueMapProps {
  lat: number | null;
  lng: number | null;
  readOnly?: boolean;
  onChange?: (coords: { lat: number; lng: number }) => void;
}

export function VenueMapInner({ lat, lng, readOnly = true, onChange }: VenueMapProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState<
    Array<{ displayName: string; lat: number; lng: number }>
  >([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const center = useMemo<[number, number]>(() => {
    if (lat !== null && lng !== null) return [lat, lng];
    return DEFAULT_CENTER;
  }, [lat, lng]);

  function handleSearchInput(value: string) {
    setSearchQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (value.trim().length < 3) {
      setSuggestions([]);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(value.trim())}`);
        if (!res.ok) return;
        const json = (await res.json()) as {
          results: Array<{ displayName: string; lat: number; lng: number }>;
        };
        setSuggestions(json.results ?? []);
      } catch {
        setSuggestions([]);
      }
    }, 500);
  }

  return (
    <div className="space-y-2">
      {!readOnly && (
        <div className="relative">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => handleSearchInput(e.target.value)}
            placeholder="Search Philippine venue or street (OpenStreetMap)..."
            aria-label="Search venue location"
            className="w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-sm text-ink outline-none focus:border-accent"
          />
          {suggestions.length > 0 && (
            <ul className="absolute z-[1000] mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-border bg-surface shadow-lg">
              {suggestions.map((s, idx) => (
                <li key={`${s.lat}-${s.lng}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange?.({ lat: s.lat, lng: s.lng });
                      setSuggestions([]);
                      setSearchQuery(s.displayName);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-ink hover:bg-subtle"
                  >
                    {s.displayName}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="h-64 w-full overflow-hidden rounded-xl border border-border">
        <MapContainer
          center={center}
          zoom={lat !== null ? 16 : 12}
          className="h-full w-full"
          scrollWheelZoom={!readOnly}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <ClickHandler readOnly={readOnly} onChange={onChange} />
          {lat !== null && lng !== null && (
            <>
              <RecenterMap lat={lat} lng={lng} />
              <Marker
                position={[lat, lng]}
                icon={PIN_ICON}
                draggable={!readOnly}
                eventHandlers={
                  !readOnly && onChange
                    ? {
                        dragend: (e) => {
                          const marker = e.target as L.Marker;
                          const pos = marker.getLatLng();
                          onChange({
                            lat: Number(pos.lat.toFixed(6)),
                            lng: Number(pos.lng.toFixed(6)),
                          });
                        },
                      }
                    : undefined
                }
              />
            </>
          )}
        </MapContainer>
      </div>
    </div>
  );
}
