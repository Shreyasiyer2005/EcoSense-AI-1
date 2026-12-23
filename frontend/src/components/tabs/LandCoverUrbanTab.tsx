/**
 * Tab 3: Land Cover & Urban Expansion
 * Land cover classification comparison, forest cover, built-up area changes
 * Uses validated Planetary Computer classification service
 */

import { useState, useEffect } from 'react';
import { Loader, Info, AlertCircle, Building2, TreeDeciduous } from 'lucide-react';

interface LandCoverUrbanTabProps {
  earlierProduct: any | null;
  laterProduct: any | null;
  landCoverClassifications: {
    earlier: any | null;
    later: any | null;
    loading: boolean;
    error: string | null;
  };
  onClassify: () => Promise<void>;
  bbox: { west: number; south: number; east: number; north: number };
  locationName: string;
}

interface ClassAreaChange {
  classId: number;
  name: string;
  color: string;
  earlierHa: number | null;
  laterHa: number | null;
  changeHa: number | null;
  earlierPct: number | null;
  laterPct: number | null;
  changePct: number | null;
}

export default function LandCoverUrbanTab({
  earlierProduct,
  laterProduct,
  landCoverClassifications,
  onClassify,
  locationName
}: LandCoverUrbanTabProps) {
  const [changeStats, setChangeStats] = useState<ClassAreaChange[]>([]);
  const [totalArea, setTotalArea] = useState<number | null>(null);
  const [resolution, setResolution] = useState<number | null>(null);

  const { loading, error, earlier, later } = landCoverClassifications;

  // Trigger classification when needed
  useEffect(() => {
    if (earlierProduct && laterProduct && !earlier && !later && !loading) {
      onClassify();
    }
  }, [earlierProduct, laterProduct, earlier, later, loading, onClassify]);

  // Calculate change statistics
  useEffect(() => {
    if (earlier?.statistics?.area_statistics && later?.statistics?.area_statistics) {
      const eStats = earlier.statistics.area_statistics;
      const lStats = later.statistics.area_statistics;

      setResolution(eStats.resolution_meters || 20);
      setTotalArea(lStats.total_area_hectares || null);

      const eMap = new Map(
        (eStats.class_areas || []).map((c: any) => [c.class_id, c])
      );
      const lMap = new Map(
        (lStats.class_areas || []).map((c: any) => [c.class_id, c])
      );

      const allIds = new Set([...eMap.keys(), ...lMap.keys()]);

      const stats: ClassAreaChange[] = Array.from(allIds).map(id => {
        const e = eMap.get(id as number) as any;
        const l = lMap.get(id as number) as any;

        const earlierHa = e?.area_hectares ?? null;
        const laterHa = l?.area_hectares ?? null;
        const earlierPct = e?.percentage ?? null;
        const laterPct = l?.percentage ?? null;

        const name = e?.name || l?.name || earlier.classes?.[id as number]?.name || later.classes?.[id as number]?.name || `Class ${id}`;
        const color = earlier.classes?.[id as number]?.color || later.classes?.[id as number]?.color || '#999999';

        return {
          classId: id as number,
          name,
          color,
          earlierHa,
          laterHa,
          changeHa: (earlierHa !== null && laterHa !== null) ? laterHa - earlierHa : null,
          earlierPct,
          laterPct,
          changePct: (earlierPct !== null && laterPct !== null) ? laterPct - earlierPct : null
        };
      });

      setChangeStats(stats.sort((a, b) => (b.earlierHa || 0) - (a.earlierHa || 0)));
    }
  }, [earlier, later]);

  // Calculate key metrics
  const getForestCoverChange = () => {
    // Dense + Moderate Vegetation (classes 2 & 3)
    const stats = changeStats.filter(s => s.classId === 2 || s.classId === 3);
    if (stats.every(s => s.changeHa !== null)) {
      const totalChange = stats.reduce((sum, s) => sum + (s.changeHa || 0), 0);
      return totalChange;
    }
    return null;
  };

  const getBuiltUpChange = () => {
    // Built-up / Urban (class 6)
    const stat = changeStats.find(s => s.classId === 6);
    return stat?.changeHa ?? null;
  };

  const getUrbanExpansionRate = () => {
    const stat = changeStats.find(s => s.classId === 6);
    if (!stat || stat.earlierHa === null || stat.laterHa === null) return null;
    if (stat.earlierHa <= 0) return stat.laterHa > 0 ? 100 : 0;
    // growth relative to the built-up area that existed before
    return ((stat.laterHa - stat.earlierHa) / stat.earlierHa) * 100;
  };

  const formatHa = (v: number | null) => v !== null ? v.toFixed(2) : 'N/A';
  const formatPct = (v: number | null) => v !== null ? v.toFixed(1) : 'N/A';

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 p-6">
        <div className="text-center">
          <Loader className="w-8 h-8 text-green-500 mx-auto mb-3 animate-spin" />
          <p className="text-sm text-white">Classifying land cover...</p>
          <p className="text-xs text-gray-400 mt-2">This may take 60-180 seconds</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-64 p-6">
        <div className="text-center max-w-md">
          <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-white mb-2">Classification Failed</h3>
          <p className="text-sm text-gray-400 mb-4">{error}</p>
          <button
            onClick={onClassify}
            className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm rounded"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!earlierProduct || !laterProduct) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center max-w-md">
          <Info className="w-12 h-12 text-gray-600 mx-auto mb-3" />
          <p className="text-base text-gray-400 mb-2">No data available</p>
          <p className="text-xs text-gray-500">Run analysis first</p>
        </div>
      </div>
    );
  }

  if (!earlier || !later) {
    return (
      <div className="flex items-center justify-center h-64 p-6">
        <div className="text-center">
          <button
            onClick={onClassify}
            className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm rounded"
          >
            Classify Land Cover
          </button>
        </div>
      </div>
    );
  }

  const earlierDate = new Date(earlierProduct.acquisitionDate).toLocaleDateString();
  const laterDate = new Date(laterProduct.acquisitionDate).toLocaleDateString();
  const forestChange = getForestCoverChange();
  const builtUpChange = getBuiltUpChange();
  const urbanExpansion = getUrbanExpansionRate();

  return (
    <div className="p-3 md:p-6 space-y-4 md:space-y-6">
      {/* Key Metrics Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
        <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <TreeDeciduous className="w-5 h-5 text-green-500" />
            <div className="text-xs text-gray-400">Forest Cover Change</div>
          </div>
          <div className={`text-2xl font-bold ${
            forestChange === null ? 'text-gray-500' :
            forestChange > 0.1 ? 'text-green-400' : forestChange < -0.1 ? 'text-red-400' : 'text-gray-400'
          }`}>
            {forestChange !== null ? `${forestChange > 0 ? '+' : ''}${forestChange.toFixed(2)} ha` : 'N/A'}
          </div>
        </div>

        <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <Building2 className="w-5 h-5 text-orange-500" />
            <div className="text-xs text-gray-400">Built-up Area Change</div>
          </div>
          <div className={`text-2xl font-bold ${
            builtUpChange === null ? 'text-gray-500' :
            builtUpChange > 0.1 ? 'text-orange-400' : builtUpChange < -0.1 ? 'text-green-400' : 'text-gray-400'
          }`}>
            {builtUpChange !== null ? `${builtUpChange > 0 ? '+' : ''}${builtUpChange.toFixed(2)} ha` : 'N/A'}
          </div>
        </div>

        <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <Building2 className="w-5 h-5 text-amber-500" />
            <div className="text-xs text-gray-400">Urban Expansion Rate</div>
          </div>
          <div className={`text-2xl font-bold ${
            urbanExpansion === null ? 'text-gray-500' :
            urbanExpansion > 0.5 ? 'text-orange-400' : 'text-gray-400'
          }`}>
            {urbanExpansion !== null ? `${urbanExpansion > 0 ? '+' : ''}${urbanExpansion.toFixed(1)}%` : 'N/A'}
          </div>
        </div>
      </div>

      {/* Comparative Table */}
      <div className="bg-[#1a2332] border border-gray-700 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-gray-700">
          <h4 className="text-sm font-semibold text-white">Land Cover Change Analysis - {locationName}</h4>
          <p className="text-xs text-gray-400 mt-1">Resolution: {resolution}m | Total Area: {totalArea?.toFixed(1) || 'N/A'} ha</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-white">
            <thead>
              <tr className="bg-gray-900 text-gray-400">
                <th className="p-3 text-left">Land Cover Class</th>
                <th className="p-3 text-right">Earlier ({earlierDate})</th>
                <th className="p-3 text-right">Later ({laterDate})</th>
                <th className="p-3 text-right">Change (ha)</th>
                <th className="p-3 text-right">Change (%)</th>
              </tr>
            </thead>
            <tbody>
              {changeStats.map(stat => (
                <tr key={stat.classId} className="border-t border-gray-800">
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded" style={{ backgroundColor: stat.color }}></div>
                      <span>{stat.name}</span>
                    </div>
                  </td>
                  <td className="p-3 text-right font-mono">
                    {formatHa(stat.earlierHa)} / {formatPct(stat.earlierPct)}%
                  </td>
                  <td className="p-3 text-right font-mono">
                    {formatHa(stat.laterHa)} / {formatPct(stat.laterPct)}%
                  </td>
                  <td className={`p-3 text-right font-mono ${
                    stat.changeHa !== null && Math.abs(stat.changeHa) > 0.1 ?
                      (stat.changeHa > 0 ? 'text-orange-400' : 'text-green-400') :
                      'text-gray-400'
                  }`}>
                    {stat.changeHa !== null ?
                      (Math.abs(stat.changeHa) > 0.1 ? `${stat.changeHa > 0 ? '+' : ''}${formatHa(stat.changeHa)}` : 'Stable') :
                      'N/A'}
                  </td>
                  <td className={`p-3 text-right font-mono ${
                    stat.changePct !== null && Math.abs(stat.changePct) > 0.5 ?
                      (stat.changePct > 0 ? 'text-orange-400' : 'text-green-400') :
                      'text-gray-400'
                  }`}>
                    {stat.changePct !== null ? `${stat.changePct > 0 ? '+' : ''}${formatPct(stat.changePct)}%` : 'N/A'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Land Cover Classes Legend */}
      <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4">
        <h4 className="text-sm font-semibold text-white mb-3">Land Cover Classes</h4>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {Object.entries(earlier.classes || {}).map(([id, info]: [string, any]) => (
            <div key={id} className="flex items-center gap-2">
              <div className="w-4 h-4 rounded flex-shrink-0" style={{ backgroundColor: info.color }}></div>
              <span className="text-xs text-gray-300">{info.name}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Methodology Note */}
      <div className="p-4 bg-blue-900/20 border border-blue-800/50 rounded-xl flex items-start gap-3">
        <Info className="w-5 h-5 text-blue-400 flex-shrink-0 mt-0.5" />
        <div className="text-xs text-blue-400 leading-relaxed">
          <strong>Methodology:</strong> Rule-based spectral classification using NDVI, NDWI, and NDBI indices
          on Sentinel-2 multispectral bands. Classification performed using Microsoft Planetary Computer.
          Resolution: {resolution}m. This is NOT a trained machine learning model - results are based on spectral thresholds.
          Field validation recommended for land use planning decisions.
          {builtUpChange !== null && builtUpChange > 1 && (
            <div className="mt-2 text-amber-300">
              <strong>⚠️ Urban Expansion Detected:</strong> Built-up area increased by {builtUpChange.toFixed(1)} ha ({urbanExpansion?.toFixed(1)}%).
              This may indicate urbanization, infrastructure development, or land conversion.
            </div>
          )}
          {forestChange !== null && forestChange < -1 && (
            <div className="mt-2 text-red-300">
              <strong>⚠️ Forest Loss Detected:</strong> Forest cover decreased by {Math.abs(forestChange).toFixed(1)} ha.
              Consider ground verification and assess potential causes (logging, land clearing, natural disturbances).
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
