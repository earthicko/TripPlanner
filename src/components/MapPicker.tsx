"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useMemo } from "react";
import { Circle, CircleMarker, MapContainer, Marker, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { formatMoney } from "@/lib/cost";
import type { StayOffer } from "@/lib/types";

const targetIcon = L.divIcon({
  className: "",
  html: `<svg width="28" height="38" viewBox="0 0 28 38" style="transform:translate(-50%,-100%);filter:drop-shadow(0 1px 1px rgba(0,0,0,.4))" aria-hidden="true"><path d="M14 0C6.3 0 0 6.2 0 13.9 0 24.3 14 38 14 38s14-13.7 14-24.1C28 6.2 21.7 0 14 0z" fill="#0f172a"/><circle cx="14" cy="14" r="5.5" fill="#fff"/></svg>`,
  iconSize: [0, 0],
});

type Props = {
  center: [number, number];
  target: [number, number] | null;
  radiusKm: number;
  offers: StayOffer[];
  selectedId?: string;
  hoveredId?: string | null;
  onPick: (lat: number, lng: number) => void;
  onHover: (id: string | null) => void;
  onSelect: (o: StayOffer) => void;
};

function ClickToPick({ onPick }: { onPick: Props["onPick"] }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

function Recenter({ center, radiusKm, hasTarget }: { center: [number, number]; radiusKm: number; hasTarget: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (hasTarget) {
      const b = L.latLng(center).toBounds(radiusKm * 2000 * 1.15);
      map.fitBounds(b, { animate: true });
    } else {
      map.setView(center, 11);
    }
    // 반경이 바뀔 때마다 화면을 맞추면 조작이 불편하므로 center 변화에만 반응
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center[0], center[1], hasTarget, map]);
  return null;
}

export default function MapPicker({ center, target, radiusKm, offers, selectedId, hoveredId, onPick, onHover, onSelect }: Props) {
  const view = target ?? center;
  const markers = useMemo(() => offers.filter((o) => Number.isFinite(o.lat) && Number.isFinite(o.lng)), [offers]);

  return (
    <MapContainer center={view} zoom={13} scrollWheelZoom className="h-full w-full rounded-xl" attributionControl>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <ClickToPick onPick={onPick} />
      <Recenter center={view} radiusKm={radiusKm} hasTarget={!!target} />
      {target && (
        <>
          <Circle center={target} radius={radiusKm * 1000} pathOptions={{ color: "#2f6fed", weight: 1.5, fillOpacity: 0.06 }} />
          <Marker
            position={target}
            icon={targetIcon}
            draggable
            eventHandlers={{
              dragend: (e) => {
                const p = (e.target as L.Marker).getLatLng();
                onPick(p.lat, p.lng);
              },
            }}
          >
            <Tooltip direction="top" offset={[0, -30]}>
              목표 지점 (드래그해서 이동)
            </Tooltip>
          </Marker>
        </>
      )}
      {markers.map((o) => {
        const active = o.id === selectedId || o.id === hoveredId;
        const color = o.source === "airbnb" ? "#e11d48" : "#1d4ed8";
        return (
          <CircleMarker
            key={o.id}
            center={[o.lat, o.lng]}
            radius={active ? 10 : 6}
            pathOptions={{ color: o.id === selectedId ? "#059669" : color, weight: active ? 3 : 1.5, fillOpacity: active ? 0.9 : 0.6 }}
            eventHandlers={{
              mouseover: () => onHover(o.id),
              mouseout: () => onHover(null),
              click: () => onSelect(o),
            }}
          >
            <Tooltip direction="top">
              <strong>{o.name}</strong>
              <br />
              1인 1박 {formatMoney(o.perPersonPerNight, o.currency)} · {o.distanceKm.toFixed(1)}km
            </Tooltip>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
