/**
 * Simple rule-based drought / fire-risk indicator.
 * NOT a prediction model: it adds up points from measured values (NDVI, rain, soil moisture, temperature).
 * If any measurement is missing it says "Insufficient Data" instead of guessing.
 */
interface Props {
  ndvi?: number;          // latest mean NDVI
  ndviChange?: number;    // later - earlier
  rain30?: number | null; // mm in last 30 days
  soil?: number | null;   // m3/m3
  temp?: number | null;   // deg C
}

export function computeRisk({ ndvi, ndviChange, rain30, soil, temp }: Props) {
  if (ndvi === undefined || rain30 == null || soil == null || temp == null) return null;
  const f: { name: string; value: string; points: number; max: number }[] = [];
  f.push({ name: 'Vegetation greenness (NDVI)', value: ndvi.toFixed(2), points: ndvi < 0.3 ? 2 : ndvi < 0.5 ? 1 : 0, max: 2 });
  if (ndviChange !== undefined) f.push({ name: 'Greenness trend between the two dates', value: `${ndviChange >= 0 ? '+' : ''}${ndviChange.toFixed(3)}`, points: ndviChange <= -0.05 ? 1 : 0, max: 1 });
  f.push({ name: 'Rain in last 30 days', value: `${rain30.toFixed(1)} mm`, points: rain30 < 10 ? 2 : rain30 < 40 ? 1 : 0, max: 2 });
  f.push({ name: 'Soil moisture', value: `${soil.toFixed(3)} m³/m³`, points: soil < 0.15 ? 2 : soil < 0.25 ? 1 : 0, max: 2 });
  f.push({ name: 'Temperature now', value: `${temp.toFixed(1)} °C`, points: temp >= 35 ? 2 : temp >= 30 ? 1 : 0, max: 2 });
  const got = f.reduce((a, x) => a + x.points, 0);
  const max = f.reduce((a, x) => a + x.max, 0);
  const ratio = got / max;
  const level = ratio >= 0.6 ? 'High' : ratio >= 0.3 ? 'Medium' : 'Low';
  return { f, got, max, level };
}

export default function DroughtRiskCard(props: Props) {
  const r = computeRisk(props);
  if (!r) return <p className="text-sm text-gray-400">Insufficient Data (needs NDVI, rain, soil moisture and temperature).</p>;
  const tone = r.level === 'High' ? 'text-red-400 border-red-500/60 bg-red-500/10'
    : r.level === 'Medium' ? 'text-yellow-300 border-yellow-500/60 bg-yellow-500/10'
    : 'text-green-400 border-green-500/60 bg-green-500/10';
  return (
    <div className="grid md:grid-cols-3 gap-4 items-stretch">
      <div className={`rounded-xl border p-5 flex flex-col items-center justify-center ${tone}`}>
        <div className="text-xs text-gray-300">Drought / fire risk</div>
        <div className="text-4xl font-bold my-1">{r.level}</div>
        <div className="text-xs text-gray-400">{r.got} of {r.max} risk points</div>
      </div>
      <div className="md:col-span-2 space-y-2">
        {r.f.map(x => (
          <div key={x.name} className="flex items-center gap-3 text-sm">
            <div className="w-56 text-gray-300">{x.name}</div>
            <div className="w-28 text-white font-medium">{x.value}</div>
            <div className="flex-1 h-2 bg-gray-800 rounded">
              <div className="h-2 rounded" style={{ width: `${(x.points / x.max) * 100}%`, background: x.points === 0 ? '#34d399' : x.points === x.max ? '#ef4444' : '#facc15', minWidth: x.points ? undefined : 4 }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
