/**
 * Environmental Change Statistics Tab
 * Compares land-cover area (hectares and percentages) between earlier and later dates
 */

import { useState, useEffect, useRef } from 'react';
import { Loader, AlertCircle } from 'lucide-react';

interface EnvironmentalChangeTabProps {
  earlierProduct: { acquisitionDate: string; [key: string]: any } | null;
  laterProduct: { acquisitionDate: string; [key: string]: any } | null;
  locationName: string;
  bbox: { west: number; south: number; east: number; north: number };
  sharedClassifications: {
    earlier: {
      classes?: Record<number, { name: string; color: string }>;
      statistics?: {
        area_statistics?: {
          resolution_meters?: number;
          total_area_hectares?: number;
          class_areas?: Array<{
            class_id: number;
            name?: string;
            area_hectares?: number;
            percentage?: number;
          }>;
        };
      };
    } | null;
    later: {
      classes?: Record<number, { name: string; color: string }>;
      statistics?: {
        area_statistics?: {
          resolution_meters?: number;
          total_area_hectares?: number;
          class_areas?: Array<{
            class_id: number;
            name?: string;
            area_hectares?: number;
            percentage?: number;
          }>;
        };
      };
    } | null;
    loading: boolean;
    error: string | null;
  };
  onClassify: () => Promise<void>;
}

interface ClassAreaChange {
  classId: number;
  name: string;
  color: string;
  eHa: number | null;
  lHa: number | null;
  changeHa: number | null;
  ePct: number | null;
  lPct: number | null;
  changePct: number | null;
}

export default function EnvironmentalChangeTab({
  earlierProduct, laterProduct, locationName, bbox: _bbox, sharedClassifications, onClassify
}: EnvironmentalChangeTabProps) {
  const { loading, error, earlier: eC, later: lC } = sharedClassifications;
  const [changeStats, setChangeStats] = useState<ClassAreaChange[]>([]);
  const [totalAreaHa, setTotalAreaHa] = useState<number | null>(null);
  const [res, setRes] = useState<number | null>(null);
  const isClassifying = useRef(false);

  useEffect(() => {
    if (earlierProduct && laterProduct && !eC && !lC && !loading && !isClassifying.current) {
      isClassifying.current = true;
      try {
        onClassify()
          .catch((err: unknown) => console.error('[EnvChange] Analysis error:', err))
          .finally(() => { isClassifying.current = false; });
      } catch (err: unknown) {
        console.error('[EnvChange] Sync classification error:', err);
        isClassifying.current = false;
      }
    }
  }, [earlierProduct, laterProduct, eC, lC, loading, onClassify]);

  useEffect(() => {
    if (eC?.statistics?.area_statistics && lC?.statistics?.area_statistics) {
      const eS = eC.statistics.area_statistics;
      const lS = lC.statistics.area_statistics;
      setRes(typeof eS.resolution_meters === 'number' && Number.isFinite(eS.resolution_meters) ? eS.resolution_meters : null);
      setTotalAreaHa(typeof lS.total_area_hectares === 'number' && Number.isFinite(lS.total_area_hectares) ? lS.total_area_hectares : null);

      const eMap = new Map<number, { area_hectares?: number; percentage?: number; name?: string }>(
        (eS.class_areas || []).map((c) => [c.class_id, c])
      );
      const lMap = new Map<number, { area_hectares?: number; percentage?: number; name?: string }>(
        (lS.class_areas || []).map((c) => [c.class_id, c])
      );

      const ids = new Set<number>();
      [...eMap.keys(), ...lMap.keys()].forEach(id => ids.add(id));

      const stats: ClassAreaChange[] = Array.from(ids).map(id => {
        const e = eMap.get(id);
        const l = lMap.get(id);
        const eHa = (e?.area_hectares != null && Number.isFinite(e.area_hectares)) ? e.area_hectares : null;
        const lHa = (l?.area_hectares != null && Number.isFinite(l.area_hectares)) ? l.area_hectares : null;
        const ePct = (e?.percentage != null && Number.isFinite(e.percentage)) ? e.percentage : null;
        const lPct = (l?.percentage != null && Number.isFinite(l.percentage)) ? l.percentage : null;

        const className = e?.name || l?.name || eC.classes?.[id]?.name || lC.classes?.[id]?.name || `Class ${id}`;
        const classColor = eC.classes?.[id]?.color || lC.classes?.[id]?.color || '#999999';

        return {
          classId: id,
          name: className,
          color: classColor,
          eHa, lHa,
          changeHa: (eHa != null && lHa != null) ? lHa - eHa : null,
          ePct, lPct,
          changePct: (ePct != null && lPct != null) ? lPct - ePct : null
        };
      });

      setChangeStats(stats.sort((a, b) => (b.eHa ?? 0) - (a.eHa ?? 0)));
    }
  }, [eC, lC]);

  const fmtHa = (v: number | null) => (v != null ? v.toFixed(2) : 'N/A');
  const fmtPct = (v: number | null) => (v != null ? v.toFixed(1) : 'N/A');

  const getVegChange = () => {
    const ids = [2, 3, 4];
    let eT = 0, lT = 0;
    const stats = ids.map(id => changeStats.find(s => s.classId === id));
    if (stats.every(s => s != null && s.eHa != null && s.lHa != null)) {
      stats.forEach(s => { eT += s!.eHa!; lT += s!.lHa!; });
      return { change: lT - eT };
    }
    return null;
  };

  const getBuiltUpChange = () => {
    const s = changeStats.find(x => x.classId === 6);
    return (s && s.eHa != null && s.lHa != null) ? { change: s.lHa - s.eHa } : null;
  };

  if (loading) return <div className="p-6 text-center text-gray-400"><Loader className="w-8 h-8 mx-auto animate-spin" /></div>;
  if (error) return <div className="p-6 text-center text-red-400"><AlertCircle className="w-8 h-8 mx-auto" /> {error}</div>;
  if (!earlierProduct || !laterProduct) return <div className="p-6 text-center text-gray-500">Select observations to analyze.</div>;
  if (!eC || !lC) return <div className="p-6 text-center"><button onClick={onClassify} className="px-4 py-2 bg-green-600 text-white rounded">Compute Stats</button></div>;

  const v = getVegChange(), b = getBuiltUpChange();
  const eDate = earlierProduct.acquisitionDate ? new Date(earlierProduct.acquisitionDate).toLocaleDateString() : 'N/A';
  const lDate = laterProduct.acquisitionDate ? new Date(laterProduct.acquisitionDate).toLocaleDateString() : 'N/A';

  return (
    <div className="p-6 space-y-6">
      <div className="grid grid-cols-3 gap-4">
        <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4 text-white">
          <div className="text-[10px] uppercase text-gray-400">Net Veg. Change</div>
          <div className="text-xl font-bold">{v ? `${v.change > 0.05 ? '+' : ''}${v.change.toFixed(2)} ha` : 'N/A'}</div>
        </div>
        <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4 text-white">
          <div className="text-[10px] uppercase text-gray-400">Built-up Change</div>
          <div className="text-xl font-bold">{b ? `${b.change > 0.05 ? '+' : ''}${b.change.toFixed(2)} ha` : 'N/A'}</div>
        </div>
        <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4 text-white">
          <div className="text-[10px] uppercase text-gray-400">Total Area</div>
          <div className="text-xl font-bold">{totalAreaHa != null ? `${totalAreaHa.toFixed(1)} ha` : 'N/A'}</div>
        </div>
      </div>
      <div className="bg-[#1a2332] border border-gray-700 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-gray-700 text-sm font-semibold text-white">Comparative Table: {locationName}</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-white">
            <thead>
              <tr className="bg-gray-900 text-gray-400"><th className="p-3 text-left">Class</th><th className="p-3 text-right">{eDate}</th><th className="p-3 text-right">{lDate}</th><th className="p-3 text-right">Change (ha/%)</th></tr>
            </thead>
            <tbody>
              {changeStats.map(s => (
                <tr key={s.classId} className="border-t border-gray-800">
                  <td className="p-3 flex items-center gap-2"><div className="w-3 h-3 rounded" style={{ backgroundColor: s.color }} /> {s.name}</td>
                  <td className="p-3 text-right font-mono">{fmtHa(s.eHa)} / {fmtPct(s.ePct)}%</td>
                  <td className="p-3 text-right font-mono">{fmtHa(s.lHa)} / {fmtPct(s.lPct)}%</td>
                  <td className={`p-3 text-right font-mono ${s.changeHa != null && Math.abs(s.changeHa) > 0.05 ? (s.changeHa > 0 ? 'text-green-400' : 'text-red-400') : 'text-gray-400'}`}>
                    {s.changeHa != null ? (Math.abs(s.changeHa) > 0.05 ? `${(s.changeHa) > 0 ? '+' : ''}${(s.changeHa).toFixed(2)}` : 'Stable') : 'N/A'} /
                    {s.changePct != null ? `${(s.changePct) > 0.1 ? '+' : ''}${(s.changePct).toFixed(1)}%` : 'N/A'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="p-4 bg-blue-900/10 border border-blue-800/40 rounded-xl text-xs text-blue-300">
        <strong>Methodology:</strong> {res != null ? `${res}m` : 'N/A'} resolution spectral classification. Results are estimates.
      </div>
    </div>
  );
}
