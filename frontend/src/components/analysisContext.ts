/**
 * Keeps the numbers of the latest analysis so the AI Assistant page can answer questions about it.
 * Saved in the browser (localStorage) so it survives page changes; if storage is blocked it still works in memory.
 */
import { useEffect, useState } from 'react';
import type { AskData } from './AskAnalysis';
import { computeRisk } from './DroughtRiskCard';

export type StoredAnalysis = AskData & { savedAt: number };
const KEY = 'ecosense_latest_analysis';
let current: StoredAnalysis | null = null;
const listeners = new Set<() => void>();

try { const raw = localStorage.getItem(KEY); if (raw) current = JSON.parse(raw); } catch { /* storage unavailable */ }

export function setAnalysisContext(d: AskData) {
  current = { ...d, savedAt: Date.now() };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* ignore */ }
  listeners.forEach(l => l());
}
export function useAnalysisContext(): StoredAnalysis | null {
  const [v, setV] = useState<StoredAnalysis | null>(current);
  useEffect(() => { const l = () => setV(current); listeners.add(l); l(); return () => { listeners.delete(l); }; }, []);
  return v;
}

/** Turns the raw analysis result into the plain numbers used by the assistant. */
export function buildAskData(p: {
  locationName: string; lat?: number; lon?: number; earlierProduct: any; laterProduct: any; ndviComparison: any;
  landCover?: { earlier: any; later: any } | null; environmentalData?: any;
}): AskData | null {
  const { ndviComparison: nc, earlierProduct: ep, laterProduct: lp } = p;
  const a = nc?.analysis;
  if (!a || !ep || !lp) return null;
  const px = a.pixel_area_ha ?? 0.01;
  const lossHa = a.vegetation_loss * px, gainHa = a.vegetation_gain * px, stableHa = a.stable_vegetation * px;
  const eMean = nc?.earlier?.statistics?.mean, lMean = nc?.later?.statistics?.mean;
  const w = p.environmentalData?.success ? p.environmentalData.data : null;

  const eS = p.landCover?.earlier?.statistics?.area_statistics, lS = p.landCover?.later?.statistics?.area_statistics;
  let land: AskData['land'] = [];
  if (eS && lS) {
    const em = new Map<number, any>((eS.class_areas || []).map((c: any) => [c.class_id, c]));
    const lm = new Map<number, any>((lS.class_areas || []).map((c: any) => [c.class_id, c]));
    land = Array.from(new Set<number>([...em.keys(), ...lm.keys()])).map(id => ({
      name: em.get(id)?.name || lm.get(id)?.name || `Class ${id}`,
      Earlier: Number((em.get(id)?.area_hectares ?? 0).toFixed(1)),
      Later: Number((lm.get(id)?.area_hectares ?? 0).toFixed(1)),
    })).filter(d => d.Earlier > 0 || d.Later > 0);
  }
  const m1 = new Date(ep.acquisitionDate).getMonth(), m2 = new Date(lp.acquisitionDate).getMonth();
  const monthGap = Math.min(Math.abs(m1 - m2), 12 - Math.abs(m1 - m2));
  const risk = computeRisk({ ndvi: lMean, ndviChange: eMean !== undefined && lMean !== undefined ? lMean - eMean : undefined,
    rain30: w?.rainfall_30day, soil: w?.soil_moisture, temp: w?.temperature });
  const regs = (k: string) => (nc?.change_regions?.[k]?.regions || []).map((r: any) => r.statistics.area_hectares as number);
  return {
    location: p.locationName, lat: p.lat, lon: p.lon,
    eDate: new Date(ep.acquisitionDate).toLocaleDateString(), lDate: new Date(lp.acquisitionDate).toLocaleDateString(),
    eMean, lMean, gainHa, lossHa, stableHa, totalHa: lossHa + gainHa + stableHa,
    lossRegions: regs('vegetation_loss'), gainRegions: regs('vegetation_gain'), land,
    rain7: w?.rainfall_7day, rain30: w?.rainfall_30day, temp: w?.temperature, soil: w?.soil_moisture,
    risk: risk?.level ?? null, monthGap, eCloud: ep.cloudCover, lCloud: lp.cloudCover,
  };
}
