/**
 * Same-month NDVI for every year since 2022 (same month = fair comparison, no wet/dry season mix-up).
 * Each year is fetched separately so the chart fills in as results arrive.
 * Years without a clear satellite scene are shown as "no data" - never estimated.
 */
import { useEffect, useState } from 'react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import apiService from '../services/api';

interface Props {
  latitude: number;
  longitude: number;
  month: number; // 1-12
  bbox?: { west: number; south: number; east: number; north: number };
  onPoints?: (pts: Pt[]) => void;
}

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
export type Pt = { productId?: string; year: number; ndvi: number | null; date?: string; cloud?: number; reason?: string; pending?: boolean };

export default function YearlyTrendChart({ latitude, longitude, month, bbox, onPoints }: Props) {
  const thisYear = new Date().getFullYear();
  const years: number[] = [];
  for (let y = 2022; y <= thisYear; y++) years.push(y);
  const [pts, setPts] = useState<Pt[]>(years.map(y => ({ year: y, ndvi: null, pending: true })));

  useEffect(() => {
    let alive = true;
    setPts(years.map(y => ({ year: y, ndvi: null, pending: true })));
    const queue = [...years];
    const worker = async () => {
      while (alive && queue.length) {
        const y = queue.shift() as number;
        let r: Pt;
        try {
          const res = await apiService.getTrendPoint({ latitude, longitude, year: y, month, bbox });
          r = { year: y, ndvi: res.ndvi ?? null, productId: res.product_id, date: res.date, cloud: res.cloud, reason: res.reason };
        } catch {
          r = { year: y, ndvi: null, reason: 'Could not be loaded' };
        }
        if (alive) setPts(prev => prev.map(p => (p.year === y ? r : p)));
      }
    };
    worker(); worker();   // two years at a time
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latitude, longitude, month]);

  useEffect(() => { onPoints?.(pts); }, [pts]);   // eslint-disable-line react-hooks/exhaustive-deps

  const done = pts.filter(p => !p.pending).length;
  const have = pts.filter(p => p.ndvi !== null);
  const missing = pts.filter(p => !p.pending && p.ndvi === null);
  let note = '';
  if (have.length >= 2) {
    const d = (have[have.length - 1].ndvi as number) - (have[0].ndvi as number);
    note = `${have[0].year} to ${have[have.length - 1].year}: NDVI ${d >= 0 ? 'rose' : 'fell'} by ${Math.abs(d).toFixed(3)} (${MONTHS[month - 1]} each year).`;
  }

  return (
    <div>
      {done < pts.length && (
        <div className="flex items-center gap-3 text-sm text-gray-300 mb-2">
          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-green-500"></div>
          Reading satellite scenes... {done} of {pts.length} years done
        </div>
      )}
      <ResponsiveContainer width="100%" height={280}>
        <LineChart data={pts} margin={{ top: 16, right: 24, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#2d3748" vertical={false} />
          <XAxis dataKey="year" stroke="#9ca3af" fontSize={13} />
          <YAxis stroke="#9ca3af" fontSize={13} domain={[0, 1]} />
          <Tooltip
            contentStyle={{ backgroundColor: '#0f1419', border: '1px solid #374151', borderRadius: 8, color: '#fff', fontSize: 13 }}
            formatter={(v: any) => [v === null || v === undefined ? 'Insufficient Data' : Number(v).toFixed(3), 'NDVI']}
            labelFormatter={(y: any) => { const p = pts.find(q => q.year === y); return p?.date ? `${y} (scene ${p.date})` : `${y}`; }}
          />
          <Line type="monotone" dataKey="ndvi" stroke="#34d399" strokeWidth={3} connectNulls
                dot={{ r: 6, fill: '#34d399', stroke: '#0f1419', strokeWidth: 2 }} activeDot={{ r: 8 }}
                label={{ position: 'top', fill: '#fff', fontSize: 12 }} />
        </LineChart>
      </ResponsiveContainer>
      {note && <p className="text-sm text-green-300 mt-2">{note}</p>}
      {missing.length > 0 && (
        <p className="text-xs text-gray-400 mt-1">
          Insufficient Data (no clear scene in {MONTHS[month - 1]}): {missing.map(m => m.year).join(', ')}
        </p>
      )}
    </div>
  );
}
