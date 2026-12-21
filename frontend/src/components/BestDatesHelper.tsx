/**
 * "Suggest clear dates": lists the clearest scenes (last 12 months) that fully cover the area,
 * one click puts a date into the Earlier / Later box.
 */
import { useState } from 'react';
import { Sparkles, Loader } from 'lucide-react';
import apiService from '../services/api';

interface Props {
  latitude: number;
  longitude: number;
  bbox?: { west: number; south: number; east: number; north: number };
  onPick: (which: 'earlier' | 'later', date: string) => void;
  disabled?: boolean;
}

export default function BestDatesHelper({ latitude, longitude, bbox, onPick, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState('');

  const thisYear = new Date().getFullYear();
  const yearOptions: number[] = [];
  for (let y = thisYear; y >= 2022; y--) yearOptions.push(y);
  const [range, setRange] = useState<string>('12m');   // '12m' | 'all' | '2026' ...

  const searchWindow = async (start: Date, end: Date) => {
    const res = await apiService.searchSatelliteProducts(latitude, longitude, {
      startDate: start.toISOString(), endDate: end.toISOString(), maxCloudCover: 25, limit: 40,
      aoi: bbox ? [bbox.west, bbox.south, bbox.east, bbox.north] : undefined
    });
    if (!res?.success) throw new Error(res?.error || 'Search failed');
    return (res.products || [])
      .filter((p: any) => (p.validCoverage ?? 100) >= 97)
      .sort((a: any, b: any) => a.cloudCover - b.cloudCover);
  };

  const load = async (r: string = range) => {
    setOpen(true); setBusy(true); setErr(''); setRows(null);
    try {
      const now = new Date();
      let list: any[] = [];
      if (r === '12m') {
        const start = new Date(); start.setFullYear(start.getFullYear() - 1);
        list = (await searchWindow(start, now)).slice(0, 6);
      } else if (r === 'all') {
        // best 2 clear scenes of every year since 2022 (two years at a time)
        const ys: number[] = []; for (let y = 2022; y <= thisYear; y++) ys.push(y);
        const out: any[] = [];
        const queue = [...ys];
        const worker = async () => {
          while (queue.length) {
            const y = queue.shift() as number;
            try {
              const end = y === thisYear ? now : new Date(Date.UTC(y, 11, 31));
              out.push(...(await searchWindow(new Date(Date.UTC(y, 0, 1)), end)).slice(0, 2));
            } catch { /* that year is simply skipped */ }
          }
        };
        await Promise.all([worker(), worker()]);
        list = out;
      } else {
        const y = Number(r);
        const end = y === thisYear ? now : new Date(Date.UTC(y, 11, 31));
        list = (await searchWindow(new Date(Date.UTC(y, 0, 1)), end)).slice(0, 6);
      }
      list.sort((a: any, b: any) => (a.acquisitionDate < b.acquisitionDate ? 1 : -1));
      setRows(list);
    } catch (e: any) {
      setErr('Could not search right now. Please try again.');
    } finally { setBusy(false); }
  };

  return (
    <div className="mt-2">
      <button onClick={open && !busy ? () => setOpen(false) : () => load()} disabled={disabled || busy}
        className="flex items-center gap-2 px-3 py-1.5 text-xs bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/50 text-purple-200 rounded-lg disabled:opacity-50">
        {busy ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
        {open && !busy ? 'Hide suggestions' : 'Suggest clear dates'}
      </button>
      {open && (
        <div className="mt-2 bg-[#0f1419] border border-gray-700 rounded-lg p-3 text-xs">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-gray-400">Show dates from:</span>
            <select value={range} disabled={busy}
              onChange={(e) => { setRange(e.target.value); load(e.target.value); }}
              className="bg-[#1a2332] border border-gray-600 text-white rounded px-2 py-1">
              <option value="12m">Last 12 months</option>
              <option value="all">All years (2 best per year)</option>
              {yearOptions.map(y => <option key={y} value={String(y)}>Year {y}</option>)}
            </select>
          </div>
          {busy && <div className="text-gray-300">Looking for the clearest scenes... {range === 'all' ? '(all years can take about a minute)' : ''}</div>}
          {err && <div className="text-red-400">{err}</div>}
          {rows && rows.length === 0 && <div className="text-gray-400">No clear scene that fully covers this area in that period. Try another year or choose the dates by hand.</div>}
          {rows && rows.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-gray-400 mb-1">Clearest dates that fully cover the area (cloud % inside the area). Newest first:</div>
              {rows.map(p => {
                const d = String(p.acquisitionDate).slice(0, 10);
                return (
                  <div key={p.id} className="flex items-center gap-3">
                    <span className="text-white w-24">{d.split('-').reverse().join('/')}</span>
                    <span className="text-green-400 w-20">{Number(p.cloudCover).toFixed(0)}% cloud</span>
                    <button onClick={() => onPick('earlier', d)} className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white rounded">Use as Earlier</button>
                    <button onClick={() => onPick('later', d)} className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded">Use as Later</button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
