/**
 * Graphs view: opened by the "View Graphs" button after an analysis.
 * Everything shown is taken from the analysis result - nothing is invented.
 */
import { useEffect, useState } from 'react';
import { X, Printer, TrendingUp, TrendingDown, Leaf, Layers } from 'lucide-react';
import apiService from '../services/api';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import DataQualityBadge from './DataQualityBadge';
import YearlyTrendChart from './YearlyTrendChart';
import type { Pt } from './YearlyTrendChart';
import DroughtRiskCard, { computeRisk } from './DroughtRiskCard';
import TimeLapsePlayer from './TimeLapsePlayer';
import { buildFindings } from './summaryText';
import { useNavigate } from 'react-router-dom';

interface Props {
  locationName: string;
  earlierProduct: any;
  laterProduct: any;
  ndviComparison: any;
  landCoverClassifications: { earlier: any; later: any; loading?: boolean; error?: string | null };
  environmentalData: any;
  latitude: number;
  longitude: number;
  bbox?: { west: number; south: number; east: number; north: number };
  onClose: () => void;
}

const C = { earlier: '#60a5fa', later: '#34d399', loss: '#ef4444', gain: '#00e5ff', stable: '#6b7280' };

function Card({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <div className="bg-gradient-to-b from-[#1b2535] to-[#151d2a] border border-gray-700/70 rounded-xl p-5 shadow-lg break-inside-avoid">
      <h4 className="text-base font-semibold text-white mb-4">{title}</h4>
      {children}
      {note && <p className="text-xs text-gray-400 mt-3">{note}</p>}
    </div>
  );
}

const tooltipStyle = { backgroundColor: '#0f1419', border: '1px solid #374151', borderRadius: 8, color: '#fff', fontSize: 13 };
const cursorStyle = { fill: 'rgba(255,255,255,0.06)' };
const axis = { stroke: '#9ca3af', fontSize: 13 };

function Kpi({ icon, label, value, sub, tone }: { icon: React.ReactNode; label: string; value: string; sub?: string; tone: string }) {
  return (
    <div className="bg-gradient-to-br from-[#1b2535] to-[#131a26] border border-gray-700/70 rounded-xl p-4 shadow">
      <div className={`flex items-center gap-2 text-xs ${tone}`}>{icon}<span className="text-gray-400">{label}</span></div>
      <div className={`text-2xl font-bold mt-1 ${tone}`}>{value}</div>
      {sub && <div className="text-xs text-gray-500 mt-0.5">{sub}</div>}
    </div>
  );
}

export default function AnalysisGraphsModal({
  locationName, earlierProduct, laterProduct, ndviComparison, landCoverClassifications, environmentalData, latitude, longitude, bbox, onClose
}: Props) {
  // Weather: use what the analysis already has, otherwise fetch it here (the server caches it)
  const navigate = useNavigate();
  const [trendPts, setTrendPts] = useState<Pt[]>([]);
  const [weather, setWeather] = useState<any>(environmentalData?.success ? environmentalData : null);
  const [weatherErr, setWeatherErr] = useState(false);
  const [weatherTry, setWeatherTry] = useState(0);
  useEffect(() => {
    if (weather) return;
    let alive = true;
    setWeatherErr(false);
    const load = async () => {
      // try twice: the free server may still be waking up on the first attempt
      for (let i = 0; i < 2; i++) {
        try {
          const r: any = await apiService.getEnvironmentalData({ latitude, longitude, location_name: locationName });
          if (r?.success) { if (alive) setWeather(r); return; }
        } catch { /* try again */ }
        if (!alive) return;
      }
      if (alive) setWeatherErr(true);
    };
    load();
    return () => { alive = false; };
  }, [weather, latitude, longitude, locationName, weatherTry]);

  const a = ndviComparison?.analysis;
  const pxHa = a?.pixel_area_ha ?? 0.01;
  const eMean = ndviComparison?.earlier?.statistics?.mean;
  const lMean = ndviComparison?.later?.statistics?.mean;

  const ndviData = eMean !== undefined && lMean !== undefined ? [
    { name: new Date(earlierProduct.acquisitionDate).toLocaleDateString(), value: Number(eMean.toFixed(3)), fill: C.earlier },
    { name: new Date(laterProduct.acquisitionDate).toLocaleDateString(), value: Number(lMean.toFixed(3)), fill: C.later }
  ] : [];

  const lossHa = a ? a.vegetation_loss * pxHa : 0;
  const gainHa = a ? a.vegetation_gain * pxHa : 0;
  const stableHa = a ? a.stable_vegetation * pxHa : 0;
  const donut = a ? [
    { name: 'Loss', value: Number(lossHa.toFixed(1)), color: C.loss },
    { name: 'Gain', value: Number(gainHa.toFixed(1)), color: C.gain },
    { name: 'Stable', value: Number(stableHa.toFixed(1)), color: C.stable }
  ] : [];
  const totalHa = lossHa + gainHa + stableHa;

  // Land cover before / after
  const eStats = landCoverClassifications?.earlier?.statistics?.area_statistics;
  const lStats = landCoverClassifications?.later?.statistics?.area_statistics;
  let landData: any[] = [];
  if (eStats && lStats) {
    const eMap = new Map<number, any>((eStats.class_areas || []).map((c: any) => [c.class_id, c]));
    const lMap = new Map<number, any>((lStats.class_areas || []).map((c: any) => [c.class_id, c]));
    const ids = Array.from(new Set<number>([...eMap.keys(), ...lMap.keys()]));
    landData = ids.map(id => ({
      name: eMap.get(id)?.name || lMap.get(id)?.name || `Class ${id}`,
      Earlier: Number((eMap.get(id)?.area_hectares ?? 0).toFixed(1)),
      Later: Number((lMap.get(id)?.area_hectares ?? 0).toFixed(1)),
    })).filter(d => d.Earlier > 0 || d.Later > 0);
  }

  // Biggest change areas
  const lossRegions = (ndviComparison?.change_regions?.vegetation_loss?.regions || []).slice(0, 8);
  const gainRegions = (ndviComparison?.change_regions?.vegetation_gain?.regions || []).slice(0, 8);
  const regionData = [
    ...lossRegions.map((r: any, i: number) => ({ name: `Loss ${i + 1}`, ha: Number(r.statistics.area_hectares.toFixed(1)), fill: C.loss })),
    ...gainRegions.map((r: any, i: number) => ({ name: `Gain ${i + 1}`, ha: Number(r.statistics.area_hectares.toFixed(1)), fill: C.gain })),
  ];

  const w = weather?.success ? weather.data : null;
  const rainData = w ? [
    { name: 'Last 7 days', mm: Number((w.rainfall_7day ?? 0).toFixed(1)) },
    { name: 'Last 30 days', mm: Number((w.rainfall_30day ?? 0).toFixed(1)) },
  ] : [];

  const m1 = new Date(earlierProduct.acquisitionDate).getMonth();
  const m2 = new Date(laterProduct.acquisitionDate).getMonth();
  const monthGap = Math.min(Math.abs(m1 - m2), 12 - Math.abs(m1 - m2));
  const riskRes = computeRisk({ ndvi: lMean, ndviChange: eMean !== undefined && lMean !== undefined ? lMean - eMean : undefined,
    rain30: w?.rainfall_30day, soil: w?.soil_moisture, temp: w?.temperature });
  const findings = buildFindings('en', { eMean, lMean, gainHa, lossHa, totalHa, monthGap,
    rain7: w?.rainfall_7day, rain30: w?.rainfall_30day, risk: (riskRes?.level as any) ?? null });
  const trendBox = bbox ?? { west: longitude - 0.04, south: latitude - 0.04, east: longitude + 0.04, north: latitude + 0.04 };
  const trendMonth = new Date(laterProduct?.acquisitionDate || Date.now()).getUTCMonth() + 1;
  const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];

  return (
    <div className="fixed inset-0 z-[60] bg-[#0b0f14] overflow-y-auto">
      <div className="max-w-6xl mx-auto px-6 py-6">
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="text-2xl font-bold text-white">Analysis Graphs - {locationName}</h2>
            <div className="flex flex-wrap gap-2 mt-2">
              <DataQualityBadge label="Earlier" product={earlierProduct} />
              <DataQualityBadge label="Later" product={laterProduct} />
            </div>
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <button onClick={() => window.print()} className="flex items-center gap-1 px-3 py-1.5 text-sm bg-gray-700 hover:bg-gray-600 text-white rounded-lg">
              <Printer className="w-4 h-4" /> Print / Save PDF
            </button>
            <button onClick={onClose} className="flex items-center gap-1 px-3 py-1.5 text-sm bg-green-600 hover:bg-green-700 text-white rounded-lg">
              <X className="w-4 h-4" /> Close
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          <Kpi icon={<Leaf className="w-4 h-4" />} label="NDVI change"
               value={eMean !== undefined && lMean !== undefined ? `${lMean - eMean >= 0 ? '+' : ''}${(lMean - eMean).toFixed(3)}` : '--'}
               sub={eMean !== undefined && lMean !== undefined ? `${eMean.toFixed(3)} → ${lMean.toFixed(3)}` : undefined} tone="text-green-400" />
          <Kpi icon={<TrendingUp className="w-4 h-4" />} label="Greener area"
               value={`${gainHa.toLocaleString(undefined, { maximumFractionDigits: 0 })} ha`}
               sub={totalHa > 0 ? `${((gainHa / totalHa) * 100).toFixed(1)}% of the area` : undefined} tone="text-cyan-300" />
          <Kpi icon={<TrendingDown className="w-4 h-4" />} label="Less green area"
               value={`${lossHa.toLocaleString(undefined, { maximumFractionDigits: 0 })} ha`}
               sub={totalHa > 0 ? `${((lossHa / totalHa) * 100).toFixed(1)}% of the area` : undefined} tone="text-red-400" />
          <Kpi icon={<Layers className="w-4 h-4" />} label="Area analysed"
               value={`${totalHa.toLocaleString(undefined, { maximumFractionDigits: 0 })} ha`}
               sub={`${a?.resolution_m ?? 20} m pixels`} tone="text-blue-300" />
        </div>

        {findings.length > 0 && (
          <div className="bg-[#10261c] border border-green-800/50 rounded-lg p-4 mb-4">
            <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
              <h4 className="text-sm font-semibold text-green-300">Key findings</h4>
              <button onClick={() => navigate('/ai-assistant')} className="px-3 py-1 text-xs rounded-full border border-green-600 text-green-300 hover:bg-green-600/20 print:hidden">
                💬 Ask questions / ಕನ್ನಡ / हिन्दी → AI Assistant page
              </button>
            </div>
            <ul className="text-sm text-gray-200 space-y-1 list-disc pl-5">
              {findings.map((f, i) => <li key={i}>{f}</li>)}
            </ul>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card title="Average vegetation index (NDVI)" note="Higher = greener. Taken from the two satellite dates.">
            {ndviData.length ? (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={ndviData} barCategoryGap="30%">
                  <CartesianGrid strokeDasharray="3 3" stroke="#2d3748" vertical={false} />
                  <XAxis dataKey="name" {...axis} />
                  <YAxis {...axis} domain={[0, 1]} />
                  <Tooltip contentStyle={tooltipStyle} cursor={cursorStyle} />
                  <Bar dataKey="value" name="Mean NDVI" radius={[8, 8, 0, 0]} label={{ position: 'top', fill: '#fff', fontSize: 14, fontWeight: 600 }}>
                    {ndviData.map((d, i) => <Cell key={i} fill={d.fill} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : <p className="text-sm text-gray-400">Insufficient Data</p>}
          </Card>

          <Card title="How much of the area changed (hectares)" note={`Total analysed: ${totalHa.toLocaleString(undefined, { maximumFractionDigits: 0 })} ha. Change = NDVI moved by more than 0.1.`}>
            {donut.length ? (
              <ResponsiveContainer width="100%" height={280}>
                <PieChart>
                  <Pie data={donut} dataKey="value" nameKey="name" innerRadius={65} outerRadius={105} paddingAngle={3} stroke="none"
                       label={(e: any) => `${e.name} ${e.value.toLocaleString()} ha`}>
                    {donut.map((d, i) => <Cell key={i} fill={d.color} />)}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 13 }} />
                </PieChart>
              </ResponsiveContainer>
            ) : <p className="text-sm text-gray-400">Insufficient Data</p>}
          </Card>

          <div className="md:col-span-2">
            <Card title="Land cover before and after (hectares)" note="Spectral land-cover classification (rule-based, not a trained ML model).">
              {landData.length ? (
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={landData} barCategoryGap="22%">
                    <CartesianGrid strokeDasharray="3 3" stroke="#2d3748" vertical={false} />
                    <XAxis dataKey="name" {...axis} fontSize={12} interval={0} />
                    <YAxis {...axis} />
                    <Tooltip contentStyle={tooltipStyle} cursor={cursorStyle} />
                    <Legend wrapperStyle={{ fontSize: 13 }} />
                    <Bar dataKey="Earlier" fill={C.earlier} radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Later" fill={C.later} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : landCoverClassifications?.loading ? (
                <div className="flex items-center gap-3 text-sm text-gray-300 py-6">
                  <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-green-500"></div>
                  Calculating land cover... this chart appears by itself in about a minute.
                </div>
              ) : <p className="text-sm text-gray-400">Land cover is not available for this analysis. Open the Land Cover tab to start it.</p>}
            </Card>
          </div>

          <div className="md:col-span-2">
            <Card title={`Yearly vegetation trend - same month every year`} note="Each point is the average NDVI of cloud-free pixels from one satellite scene in that month. Years with no clear scene are left empty, not guessed.">
              <YearlyTrendChart latitude={latitude} longitude={longitude} bbox={trendBox} month={trendMonth} onPoints={setTrendPts} />
            </Card>
          </div>

          <div className="md:col-span-2">
            <Card title="Time-lapse - the same month, year by year" note="Real satellite pictures of the same month every year (only years with a clear scene).">
              <TimeLapsePlayer pts={trendPts} bbox={trendBox} monthName={MONTH_NAMES[trendMonth - 1]} />
            </Card>
          </div>


          <div className="md:col-span-2">
            <Card title="Drought and fire-risk indicator" note="Rule-based indicator made from measured values (NDVI, rain, soil moisture, temperature). It is not a prediction model.">
              <DroughtRiskCard ndvi={lMean} ndviChange={eMean !== undefined && lMean !== undefined ? lMean - eMean : undefined}
                rain30={w?.rainfall_30day} soil={w?.soil_moisture} temp={w?.temperature} />
            </Card>
          </div>

          <Card title="Biggest change areas (hectares)" note="Largest loss (red) and gain (cyan) areas found. Click them in the Change Detection tab to see them on the map.">
            {regionData.length ? (
              <ResponsiveContainer width="100%" height={Math.max(260, regionData.length * 28)}>
                <BarChart data={regionData} layout="vertical" margin={{ left: 10 }} barCategoryGap="18%">
                  <CartesianGrid strokeDasharray="3 3" stroke="#2d3748" horizontal={false} />
                  <XAxis type="number" {...axis} />
                  <YAxis type="category" dataKey="name" {...axis} fontSize={12} width={64} interval={0} />
                  <Tooltip contentStyle={tooltipStyle} cursor={cursorStyle} />
                  <Bar dataKey="ha" name="Area (ha)" radius={[0, 6, 6, 0]}>
                    {regionData.map((d, i) => <Cell key={i} fill={d.fill} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : <p className="text-sm text-gray-400">No large change areas were found.</p>}
          </Card>

          <Card title="Weather (Open-Meteo)" note="Rain is measured; zero means it truly did not rain in that period.">
            {w ? (
              <>
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div className="bg-[#0f1419] rounded p-3">
                    <div className="text-xs text-gray-400">Temperature</div>
                    <div className="text-xl font-bold text-white">{w.temperature !== null && w.temperature !== undefined ? `${w.temperature.toFixed(1)} °C` : '--'}</div>
                  </div>
                  <div className="bg-[#0f1419] rounded p-3">
                    <div className="text-xs text-gray-400">Soil moisture</div>
                    <div className="text-xl font-bold text-white">{w.soil_moisture !== null && w.soil_moisture !== undefined ? `${w.soil_moisture.toFixed(3)} m³/m³` : '--'}</div>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={180}>
                  <BarChart data={rainData} barCategoryGap="35%">
                    <CartesianGrid strokeDasharray="3 3" stroke="#2d3748" vertical={false} />
                    <XAxis dataKey="name" {...axis} />
                    <YAxis {...axis} />
                    <Tooltip contentStyle={tooltipStyle} cursor={cursorStyle} />
                    <Bar dataKey="mm" name="Rain (mm)" fill="#3b82f6" radius={[8, 8, 0, 0]} label={{ position: 'top', fill: '#fff', fontSize: 13, fontWeight: 600 }} />
                  </BarChart>
                </ResponsiveContainer>
              </>
            ) : weatherErr ? (
              <div className="py-6 text-sm text-gray-300">
                Weather data could not be loaded (the weather service may be waking up).
                <button onClick={() => setWeatherTry(t => t + 1)} className="ml-3 px-3 py-1 rounded bg-green-600 hover:bg-green-500 text-white">Retry</button>
              </div>
            ) : <div className="flex items-center gap-3 text-sm text-gray-300 py-6"><div className="animate-spin rounded-full h-5 w-5 border-b-2 border-green-500"></div>Loading weather...</div>}
          </Card>
        </div>
      </div>
    </div>
  );
}
