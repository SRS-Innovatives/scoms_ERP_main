import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * A small OpenStreetMap map (Leaflet) — free, no API key. Everything is drawn as coloured dots / labels
 * (no image icons, which break in bundled apps).
 *   center [lat, lng], zoom          starting view (used until `fit` points exist)
 *   markers  [{ id, lat, lng, color, label, title, draggable, size }]
 *   line     [[lat, lng], …]          a path (route or trail)
 *   circle   { lat, lng, radius }     e.g. the campus area
 *   fit      [[lat, lng], …]          zoom to show these (once, or whenever fitKey changes)
 *   onClick(lat, lng)                 click on the map
 *   onDrag(id, lat, lng)              a draggable marker was moved
 */
export const LeafletMap = ({ center = [20.59, 78.96], zoom = 5, markers = [], line = null, circle = null, fit = null, fitKey = '', onClick, onDrag, height = 420 }) => {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const fitted = useRef('');
  const handlers = useRef({ onClick, onDrag });
  useEffect(() => { handlers.current = { onClick, onDrag }; });

  useEffect(() => {
    fitted.current = ''; // a new map (remount / StrictMode) has not been zoomed yet
    map.current = L.map(box.current, { zoomControl: true, attributionControl: true }).setView(center, zoom);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    map.current.on('click', (e) => handlers.current.onClick && handlers.current.onClick(e.latlng.lat, e.latlng.lng));
    const ro = new ResizeObserver(() => map.current && map.current.invalidateSize());
    ro.observe(box.current);
    return () => { ro.disconnect(); map.current.remove(); map.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!layer.current) return;
    layer.current.clearLayers();
    if (circle && Number.isFinite(circle.lat)) {
      L.circle([circle.lat, circle.lng], { radius: circle.radius || 200, color: '#4f46e5', weight: 1, fillOpacity: 0.08 }).addTo(layer.current);
    }
    if (line && line.length > 1) L.polyline(line, { color: '#6366f1', weight: 4, opacity: 0.7 }).addTo(layer.current);
    markers.filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lng)).forEach((m) => {
      const size = m.size || 14;
      const icon = L.divIcon({
        className: '',
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${m.color || '#4f46e5'};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45)"></div>${m.label ? `<div style="position:absolute;left:${size + 2}px;top:-3px;white-space:nowrap;font:600 11px system-ui;color:#0f172a;background:rgba(255,255,255,.9);padding:1px 4px;border-radius:4px">${String(m.label).replace(/</g, '&lt;')}</div>` : ''}`,
      });
      const mk = L.marker([m.lat, m.lng], { icon, draggable: Boolean(m.draggable), title: m.title || m.label || '' }).addTo(layer.current);
      if (m.title) mk.bindTooltip(String(m.title));
      if (m.draggable) mk.on('dragend', (e) => { const p = e.target.getLatLng(); handlers.current.onDrag && handlers.current.onDrag(m.id, p.lat, p.lng); });
    });
    const pts = (fit || []).filter((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (pts.length && fitted.current !== String(fitKey)) {
      fitted.current = String(fitKey);
      if (pts.length === 1) map.current.setView(pts[0], 15);
      else map.current.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 16 });
    }
  }, [markers, line, circle, fit, fitKey]);

  return <div ref={box} style={{ height }} className="z-0 w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800" />;
};

export default LeafletMap;
