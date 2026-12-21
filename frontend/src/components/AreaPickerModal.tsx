/**
 * Draw your own analysis area: drag a square on the map (or click once to place one),
 * then fine-tune its size with the slider. The area is a SQUARE so the satellite pictures are never stretched.
 */
import { useEffect, useRef, useState } from 'react';
import { MapContainer, TileLayer, Rectangle, LayersControl, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { X, Square, MousePointerClick, RotateCcw } from 'lucide-react';

export interface Bbox { west: number; south: number; east: number; north: number }
export interface Area { lat: number; lon: number; sideKm: number }

export const MIN_KM = 1;
export const MAX_KM = 16;
const KM_PER_DEG = 111.32;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function areaToBbox(a: Area): Bbox {
  const dLat = a.sideKm / 2 / KM_PER_DEG;
  const dLon = a.sideKm / 2 / (KM_PER_DEG * Math.cos((a.lat * Math.PI) / 180));
  const r = (x: number) => Number(x.toFixed(5));
  return { west: r(a.lon - dLon), south: r(a.lat - dLat), east: r(a.lon + dLon), north: r(a.lat + dLat) };
}

function DrawLayer({ drawing, onShape, onPlace }: {
  drawing: boolean;
  onShape: (a: Area) => void;
  onPlace: (lat: number, lon: number) => void;
}) {
  const map = useMap();
  const anchor = useRef<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    if (drawing) map.dragging.disable(); else map.dragging.enable();
    map.getContainer().style.cursor = drawing ? 'crosshair' : '';
    return () => { map.dragging.enable(); map.getContainer().style.cursor = ''; };
  }, [drawing, map]);

  useMapEvents({
    mousedown(e) { if (drawing) anchor.current = { lat: e.latlng.lat, lng: e.latlng.lng }; },
    mousemove(e) {
      const a = anchor.current;
      if (!drawing || !a) return;
      const cos = Math.cos((a.lat * Math.PI) / 180);
      const dx = (e.latlng.lng - a.lng) * KM_PER_DEG * cos;   // km east
      const dy = (e.latlng.lat - a.lat) * KM_PER_DEG;         // km north
      const side = clamp(Math.max(Math.abs(dx), Math.abs(dy)), 0.2, MAX_KM);
      const sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1;
      onShape({
        lat: a.lat + (sy * side) / 2 / KM_PER_DEG,
        lon: a.lng + (sx * side) / 2 / (KM_PER_DEG * cos),
        sideKm: side,
      });
    },
    mouseup() {
      if (anchor.current) anchor.current = null;
    },
    click(e) { if (!drawing) onPlace(e.latlng.lat, e.latlng.lng); },
  });
  return null;
}

interface Props {
  center: { latitude: number; longitude: number };
  initial?: Area | null;
  onApply: (area: Area | null) => void;   // null = go back to the default square
  onClose: () => void;
}

export default function AreaPickerModal({ center, initial, onApply, onClose }: Props) {
  const [area, setArea] = useState<Area | null>(initial ?? null);
  const [drawing, setDrawing] = useState(true);
  const side = area?.sideKm ?? 0;
  const ha = Math.round(side * side * 100);

  const bounds = area ? (() => { const b = areaToBbox(area); return [[b.south, b.west], [b.north, b.east]] as [[number, number], [number, number]]; })() : null;
  const finishDrawing = () => setDrawing(false);

  return (
    <div className="fixed inset-0 z-[70] bg-black/70 flex items-center justify-center p-4">
      <div className="bg-[#111827] border border-gray-700 rounded-xl w-full max-w-5xl max-h-[95vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-700">
          <div>
            <h3 className="text-white font-semibold text-lg">Choose your own area</h3>
            <p className="text-xs text-gray-400">Drag on the map to draw a square, or switch to "Click to place" and tap the centre. Size: {MIN_KM} to {MAX_KM} km.</p>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-white"><X className="w-5 h-5" /></button>
        </div>

        <div className="px-5 py-2 flex flex-wrap items-center gap-2 border-b border-gray-800">
          <button onClick={() => setDrawing(true)}
            className={`flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg border ${drawing ? 'bg-green-600 border-green-500 text-white' : 'border-gray-600 text-gray-300'}`}>
            <Square className="w-3.5 h-3.5" /> Draw square (drag)
          </button>
          <button onClick={() => setDrawing(false)}
            className={`flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg border ${!drawing ? 'bg-green-600 border-green-500 text-white' : 'border-gray-600 text-gray-300'}`}>
            <MousePointerClick className="w-3.5 h-3.5" /> Click to place / move around
          </button>
          {area && (
            <div className="flex items-center gap-3 ml-auto text-sm text-gray-200">
              <span>Side</span>
              <input type="range" min={MIN_KM} max={MAX_KM} step={0.5} value={side}
                onChange={e => setArea({ ...area, sideKm: Number(e.target.value) })} />
              <span className="font-semibold text-white w-40">{side.toFixed(1)} km · {ha.toLocaleString()} ha</span>
            </div>
          )}
        </div>
        {area && side > 12 && (
          <div className="px-5 py-1.5 text-xs text-yellow-300 bg-yellow-500/10 border-b border-yellow-700/40">
            Large area: the analysis takes longer and satellite pictures are read at 30 m detail.
          </div>
        )}

        <div className="relative h-[56vh] min-h-[380px] shrink-0">
          <MapContainer center={[center.latitude, center.longitude]} zoom={12} className="absolute inset-0" scrollWheelZoom>
            <LayersControl position="topright">
              <LayersControl.BaseLayer checked name="Satellite">
                <TileLayer attribution="Tiles &copy; Esri" url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" />
              </LayersControl.BaseLayer>
              <LayersControl.BaseLayer name="Street map">
                <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              </LayersControl.BaseLayer>
            </LayersControl>
            {bounds && <Rectangle bounds={bounds} pathOptions={{ color: '#22c55e', weight: 3, fillOpacity: 0.15 }} />}
            <DrawLayer drawing={drawing}
              onShape={a => { setArea(a); }}
              onPlace={(lat, lon) => setArea({ lat, lon, sideKm: area?.sideKm ?? 8 })} />
            <MouseUpStopper active={drawing} onStop={finishDrawing} />
          </MapContainer>
        </div>

        <div className="px-5 py-3 border-t border-gray-700 flex items-center justify-between gap-3 flex-wrap">
          <button onClick={() => onApply(null)} className="flex items-center gap-1 px-3 py-2 text-sm text-gray-300 hover:text-white">
            <RotateCcw className="w-4 h-4" /> Use the default square (about 11 km)
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 text-sm bg-gray-700 hover:bg-gray-600 text-white rounded-lg">Cancel</button>
            <button disabled={!area} onClick={() => area && onApply(area)}
              className="px-4 py-2 text-sm bg-green-600 hover:bg-green-700 disabled:bg-gray-700 disabled:cursor-not-allowed text-white rounded-lg">
              Analyse this area
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// After a square is drawn, switch to "move around" mode so the map can be panned again.
function MouseUpStopper({ active, onStop }: { active: boolean; onStop: () => void }) {
  const drawn = useRef(false);
  useMapEvents({
    mousemove() { if (active) drawn.current = true; },
    mouseup() { if (active && drawn.current) { drawn.current = false; onStop(); } },
  });
  return null;
}
