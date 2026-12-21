/**
 * Time-lapse: plays the real satellite picture of the SAME month for every year (from the yearly trend).
 * Only years with a clear scene are shown.
 */
import { mlBase } from '../services/baseUrls';
import { useEffect, useRef, useState } from 'react';
import { Play, Pause, Loader } from 'lucide-react';
import type { Pt } from './YearlyTrendChart';

interface Props {
  pts: Pt[];
  bbox: { west: number; south: number; east: number; north: number };
  monthName: string;
}

export default function TimeLapsePlayer({ pts, bbox, monthName }: Props) {
  const frames = pts.filter(p => p.ndvi !== null && p.productId);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const mlUrl = mlBase();
  const q = `west=${bbox.west}&south=${bbox.south}&east=${bbox.east}&north=${bbox.north}&width=800&height=800`;
  const url = (pid: string) => `${mlUrl}/satellite/image/${pid}?${q}`;
  const timer = useRef<any>(null);

  // load every frame in the background (two at a time is handled by the browser)
  useEffect(() => {
    frames.forEach(f => {
      const id = f.productId as string;
      if (loaded[id] !== undefined) return;
      setLoaded(prev => ({ ...prev, [id]: false }));
      const im = new Image();
      im.onload = () => setLoaded(prev => ({ ...prev, [id]: true }));
      im.src = url(id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames.map(f => f.productId).join(',')]);

  useEffect(() => {
    if (!playing || frames.length < 2) return;
    timer.current = setInterval(() => setIdx(i => (i + 1) % frames.length), 1600);
    return () => clearInterval(timer.current);
  }, [playing, frames.length]);

  if (frames.length < 2) {
    return <p className="text-sm text-gray-400">Waiting for at least two years with a clear scene... (Insufficient Data until then)</p>;
  }
  const cur = frames[Math.min(idx, frames.length - 1)];
  const ready = loaded[cur.productId as string];
  const nReady = frames.filter(f => loaded[f.productId as string]).length;

  return (
    <div className="grid md:grid-cols-3 gap-4">
      <div className="md:col-span-2 relative aspect-square max-h-[520px] bg-black rounded-lg overflow-hidden border border-gray-700">
        <img src={url(cur.productId as string)} alt={`${monthName} ${cur.year}`} className="w-full h-full object-cover" />
        {!ready && <div className="absolute inset-0 flex items-center justify-center bg-black/60"><Loader className="animate-spin text-white" /></div>}
        <div className="absolute left-3 bottom-3 bg-black/70 text-white text-sm px-3 py-1 rounded">{monthName} {cur.year} · scene {cur.date}</div>
      </div>
      <div className="flex flex-col justify-center gap-4">
        <div>
          <div className="text-xs text-gray-400">Average NDVI in {cur.year}</div>
          <div className="text-4xl font-bold text-green-400">{(cur.ndvi as number).toFixed(3)}</div>
        </div>
        <div className="flex items-center gap-3">
          <button onClick={() => setPlaying(p => !p)} disabled={nReady < 2}
            className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 disabled:bg-gray-700 text-white rounded-lg text-sm">
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}{playing ? 'Pause' : 'Play'}
          </button>
          <span className="text-xs text-gray-400">{nReady < frames.length ? `Loading pictures ${nReady}/${frames.length}...` : `${frames.length} years`}</span>
        </div>
        <input type="range" min={0} max={frames.length - 1} value={Math.min(idx, frames.length - 1)}
          onChange={e => { setPlaying(false); setIdx(Number(e.target.value)); }} className="w-full" />
        <div className="flex justify-between text-xs text-gray-400">{frames.map(f => <span key={f.year}>{f.year}</span>)}</div>
      </div>
    </div>
  );
}
