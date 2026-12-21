/**
 * "Ask about this analysis": answers from the numbers of the current analysis only.
 * It is rule-based (keyword matching) - no AI model needed, nothing is invented.
 */
import { useState } from 'react';
import { MessageCircle, Send } from 'lucide-react';

export interface AskData {
  location: string;
  eDate: string; lDate: string;
  eMean?: number; lMean?: number;
  gainHa: number; lossHa: number; stableHa: number; totalHa: number;
  lossRegions: number[]; gainRegions: number[];       // hectares, biggest first
  land: { name: string; Earlier: number; Later: number }[];
  rain7?: number | null; rain30?: number | null; temp?: number | null; soil?: number | null;
  risk?: string | null; monthGap: number;
  eCloud?: number; lCloud?: number;
  lat?: number; lon?: number;
}

const n0 = (x: number) => x.toLocaleString(undefined, { maximumFractionDigits: 0 });
const pct = (x: number, t: number) => (t > 0 ? ((x / t) * 100).toFixed(1) : '0');

const FALLBACK = 'I can only answer from this analysis. Try: "overall summary", "how much vegetation was lost", "biggest change area", "land cover change", "is it seasonal", "how much rain" or "drought risk".';

export function answerOrNull(q: string, d: AskData): string | null {
  const r = answer(q, d);
  return r === FALLBACK ? null : r;
}

export function answer(q: string, d: AskData): string {
  const t = q.toLowerCase();
  const has = (...w: string[]) => w.some(x => t.includes(x));
  const noNdvi = d.eMean === undefined || d.lMean === undefined;

  if (has('land cover', 'landcover', 'built', 'urban', 'water', 'forest', 'soil', 'barren') && !has('soil moisture')) {
    if (!d.land.length) return 'Insufficient Data: land cover is not available for this analysis yet.';
    const rows = [...d.land].map(r => ({ ...r, diff: r.Later - r.Earlier })).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 3);
    return 'Biggest land-cover changes (spectral, rule-based classification): ' +
      rows.map(r => `${r.name} ${r.diff >= 0 ? 'increased' : 'decreased'} by ${n0(Math.abs(r.diff))} ha (${n0(r.Earlier)} → ${n0(r.Later)} ha)`).join('; ') + '.';
  }
  if (has('drought', 'fire', 'risk', 'dry')) {
    return d.risk ? `The drought / fire-risk indicator is ${d.risk}. It is a simple rule-based score from NDVI, rain (30 days: ${d.rain30 ?? '--'} mm), soil moisture (${d.soil ?? '--'} m³/m³) and temperature (${d.temp ?? '--'} °C), not a prediction.`
      : 'Insufficient Data: the risk indicator needs NDVI, rain, soil moisture and temperature.';
  }
  if (has('rain', 'weather', 'temperature', 'moisture', 'humid')) {
    if (d.rain30 == null) return 'Insufficient Data: weather has not loaded yet.';
    return `Rain: ${(d.rain7 ?? 0).toFixed(1)} mm in the last 7 days, ${d.rain30.toFixed(1)} mm in the last 30 days. Temperature now ${d.temp ?? '--'} °C, soil moisture ${d.soil ?? '--'} m³/m³ (Open-Meteo).`;
  }
  if (has('season', 'seasonal', 'reliable', 'trust', 'accurate', 'cloud', 'quality', 'sure')) {
    const s = d.monthGap >= 3 ? `The two dates are ${d.monthGap} months apart in the year, so part of the change may be the season, not real loss or gain.` : 'The two dates are in a similar season, so the comparison is fair.';
    const c = d.eCloud !== undefined && d.lCloud !== undefined ? ` Cloud inside your area: ${d.eCloud.toFixed(0)}% (earlier) and ${d.lCloud.toFixed(0)}% (later).` : '';
    return s + c + ' Changes are counted only where NDVI moved by more than 0.1.';
  }
  if (has('biggest', 'largest', 'region', 'where', 'box')) {
    const l = d.lossRegions[0], g = d.gainRegions[0];
    if (l === undefined && g === undefined) return 'No large change areas were found.';
    return `Largest less-green area: ${l !== undefined ? n0(l) + ' ha' : 'none'}. Largest greener area: ${g !== undefined ? n0(g) + ' ha' : 'none'}. ${d.lossRegions.length} loss and ${d.gainRegions.length} gain areas were detected; click them in the Change Detection tab to see them on the map.`;
  }
  if (has('loss', 'lost', 'less green', 'decrease', 'decline', 'deforest', 'removed', 'cut')) {
    return `${n0(d.lossHa)} ha (${pct(d.lossHa, d.totalHa)}% of the ${n0(d.totalHa)} ha analysed) became less green between ${d.eDate} and ${d.lDate}.${d.monthGap >= 3 ? ' Part of this may be the season.' : ''}`;
  }
  if (has('gain', 'greener', 'increase', 'grow', 'improve', 'afforest')) {
    return `${n0(d.gainHa)} ha (${pct(d.gainHa, d.totalHa)}%) became greener between ${d.eDate} and ${d.lDate}.`;
  }
  if (has('ndvi', 'vegetation', 'green', 'health', 'plant')) {
    if (noNdvi) return 'Insufficient Data: NDVI is not available.';
    const diff = (d.lMean as number) - (d.eMean as number);
    return `Average NDVI was ${(d.eMean as number).toFixed(3)} on ${d.eDate} and ${(d.lMean as number).toFixed(3)} on ${d.lDate} (${diff >= 0 ? '+' : ''}${diff.toFixed(3)}). Higher means greener.`;
  }
  if (has('total', 'size', 'hectare', 'how big', 'area analysed', 'analysed')) {
    return `${n0(d.totalHa)} ha were analysed: ${n0(d.gainHa)} ha greener, ${n0(d.lossHa)} ha less green, ${n0(d.stableHa)} ha stable.`;
  }
  if (has('summary', 'overall', 'what happened', 'explain my', 'my result')) {
    const nd = noNdvi ? '' : `NDVI ${(d.eMean as number).toFixed(3)} → ${(d.lMean as number).toFixed(3)}. `;
    return `${d.location}, ${d.eDate} vs ${d.lDate}: ${nd}${n0(d.gainHa)} ha greener (${pct(d.gainHa, d.totalHa)}%), ${n0(d.lossHa)} ha less green (${pct(d.lossHa, d.totalHa)}%).${d.monthGap >= 3 ? ' The dates are in different seasons, so be careful when reading the change.' : ''}`;
  }
  return FALLBACK;
}

const CHIPS = ['Overall summary', 'How much vegetation was lost?', 'Biggest change area?', 'Land cover change?', 'Is it just seasonal?', 'How much rain?', 'Drought risk?'];

export default function AskAnalysis({ data }: { data: AskData }) {
  const [q, setQ] = useState('');
  const [log, setLog] = useState<{ q: string; a: string }[]>([]);
  const ask = (text: string) => {
    const t = text.trim();
    if (!t) return;
    setLog(prev => [...prev, { q: t, a: answer(t, data) }]);
    setQ('');
  };
  return (
    <div>
      <div className="flex gap-2 mb-3">
        <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && ask(q)}
          placeholder="Type a question..." className="flex-1 min-w-0 bg-[#0f1419] border border-gray-600 rounded-lg px-3 py-2 text-sm text-white" />
        <button onClick={() => ask(q)} className="px-3 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg"><Send className="w-4 h-4" /></button>
      </div>
      <div className="flex flex-wrap gap-2 mb-4">
        {CHIPS.map(c => (
          <button key={c} onClick={() => ask(c)} className="px-3 py-1 text-xs bg-[#0f1419] border border-gray-600 hover:border-green-500 text-gray-200 rounded-full">{c}</button>
        ))}
      </div>
      <div className="space-y-3">
        {log.length === 0 && <p className="text-sm text-gray-400 flex items-center gap-2"><MessageCircle className="w-4 h-4" /> Tap a question or type your own.</p>}
        {[...log].reverse().map((m, i) => (
          <div key={log.length - i}>
            <div className="text-sm text-green-300">You: {m.q}</div>
            <div className="text-sm text-gray-100 bg-[#0f1419] rounded-lg p-3 mt-1 leading-relaxed">{m.a}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
