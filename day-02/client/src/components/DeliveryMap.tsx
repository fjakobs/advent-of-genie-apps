import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { int } from '../lib/format';

export interface MapPoint {
  zip: number;
  name: string;
  borough: string;
  lat: number;
  lng: number;
  deliveries: number;
  avg_distance: number;
  avg_minutes: number;
  total_cost: number;
}

// Borough → design-token chart color (CSS vars) for DOM legends/bars elsewhere.
export const BOROUGH_COLOR: Record<string, string> = {
  Manhattan: 'var(--chart-1)',
  Brooklyn: 'var(--chart-3)',
  Queens: 'var(--chart-4)',
  Bronx: 'var(--chart-5)',
  Other: 'var(--chart-6)',
};

// Leaflet draws to canvas/SVG and can't read CSS variables, so markers use the
// resolved hex of the same design tokens (kept in sync with BOROUGH_COLOR).
export const BOROUGH_HEX: Record<string, string> = {
  Manhattan: '#176b53',
  Brooklyn: '#245d80',
  Queens: '#a63c50',
  Bronx: '#8b5d14',
  Other: '#526269',
};

export function DeliveryMap({
  points,
  selectedZip,
  onSelect,
}: {
  points: MapPoint[];
  selectedZip: number | null;
  onSelect: (zip: number | null) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  // Initialise the Leaflet map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [40.735, -73.96],
      zoom: 11,
      scrollWheelZoom: false,
    });
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 16,
        attribution: 'Tiles &copy; Esri',
      },
    ).addTo(map);
    // Enable wheel zoom only after a click, so the page can still scroll past the map.
    map.on('click', () => map.scrollWheelZoom.enable());
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    const t = setTimeout(() => map.invalidateSize(), 120);

    return () => {
      clearTimeout(t);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  // Render / refresh markers whenever the data or selection changes.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();

    const maxDeliveries = points.reduce((m, p) => Math.max(m, p.deliveries), 1);

    for (const p of points) {
      const isSel = selectedZip === p.zip;
      const radius = 6 + Math.sqrt(p.deliveries / maxDeliveries) * 26;
      const color = BOROUGH_HEX[p.borough] ?? BOROUGH_HEX.Other;
      const marker = L.circleMarker([p.lat, p.lng], {
        radius,
        color: isSel ? '#0b2026' : '#ffffff',
        weight: isSel ? 3 : 1,
        fillColor: color,
        fillOpacity: selectedZip !== null && !isSel ? 0.35 : 0.82,
      });
      marker.bindTooltip(`${p.name} · ${int(p.deliveries)} gifts`, { direction: 'top', offset: [0, -2] });
      marker.on('click', () => onSelectRef.current(isSel ? null : p.zip));
      marker.addTo(layer);
      if (isSel) marker.bringToFront();
    }
  }, [points, selectedZip]);

  return (
    <div
      ref={containerRef}
      className="w-full rounded-[16px] border border-border"
      style={{ height: 460, zIndex: 0 }}
      role="group"
      aria-label="Map of gift delivery destinations across New York City"
    />
  );
}
