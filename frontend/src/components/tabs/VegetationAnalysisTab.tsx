/**
 * Tab 2: Vegetation & Tree Cover Analysis
 * NDVI trends, vegetation health, tree cover metrics
 * NOTE: Individual tree counting NOT supported (requires high-res imagery + validated model)
 */

import { TrendingUp, TrendingDown, Minus, Loader, AlertCircle, Info } from 'lucide-react';

interface VegetationAnalysisTabProps {
  earlierProduct: any | null;
  laterProduct: any | null;
  ndviComparison: any | null;
  landCoverClassifications: {
    earlier: any | null;
    later: any | null;
    loading: boolean;
    error: string | null;
  };
  loading: boolean;
}

export default function VegetationAnalysisTab({
  earlierProduct,
  laterProduct,
  ndviComparison,
  landCoverClassifications,
  loading
}: VegetationAnalysisTabProps) {
  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 p-6">
        <div className="text-center">
          <Loader className="w-8 h-8 text-green-500 mx-auto mb-3 animate-spin" />
          <p className="text-sm text-white font-medium">Analyzing vegetation...</p>
        </div>
      </div>
    );
  }

  if (!ndviComparison) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center max-w-md">
          <AlertCircle className="w-12 h-12 text-gray-600 mx-auto mb-3" />
          <p className="text-base text-gray-400 mb-2">No NDVI data available</p>
          <p className="text-xs text-gray-500">
            Run analysis first to calculate vegetation indices
          </p>
        </div>
      </div>
    );
  }

  const earlierStats = ndviComparison.earlier?.statistics;
  const laterStats = ndviComparison.later?.statistics;

  if (!earlierStats || !laterStats) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center max-w-md">
          <AlertCircle className="w-12 h-12 text-red-600 mx-auto mb-3" />
          <p className="text-base text-red-400 mb-2">Analysis data incomplete</p>
        </div>
      </div>
    );
  }

  const earlierMean = earlierStats.mean;
  const laterMean = laterStats.mean;
  const ndviChange = laterMean - earlierMean;
  const percentChange = earlierMean !== 0 ? ((ndviChange / earlierMean) * 100) : 0;

  const earlierDate = earlierProduct?.acquisitionDate
    ? new Date(earlierProduct.acquisitionDate).toLocaleDateString()
    : 'N/A';
  const laterDate = laterProduct?.acquisitionDate
    ? new Date(laterProduct.acquisitionDate).toLocaleDateString()
    : 'N/A';

  // Vegetation health classification
  const getHealthLabel = (val: number) => {
    if (val < 0) return { label: 'Water / Non-Vegetated', color: 'text-blue-400', bg: 'bg-blue-900/20' };
    if (val < 0.2) return { label: 'Bare Soil / Built-up', color: 'text-amber-400', bg: 'bg-amber-900/20' };
    if (val < 0.4) return { label: 'Sparse Vegetation', color: 'text-yellow-400', bg: 'bg-yellow-900/20' };
    if (val < 0.7) return { label: 'Moderate Vegetation', color: 'text-lime-400', bg: 'bg-lime-900/20' };
    return { label: 'Dense Canopy / Forest', color: 'text-green-400', bg: 'bg-green-900/20' };
  };

  const earlierHealth = getHealthLabel(earlierMean);
  const laterHealth = getHealthLabel(laterMean);

  // Tree cover metrics from land cover data
  const getTreeCoverMetrics = () => {
    if (!landCoverClassifications.earlier || !landCoverClassifications.later) return null;

    const eArea = landCoverClassifications.earlier.statistics?.area_statistics;
    const lArea = landCoverClassifications.later.statistics?.area_statistics;

    if (!eArea?.class_areas || !lArea?.class_areas) return null;

    // Dense + Moderate vegetation (classes 3 & 4)
    const eTree = eArea.class_areas
      .filter((c: any) => c.class_id === 2 || c.class_id === 3)
      .reduce((sum: number, c: any) => sum + (c.area_hectares || 0), 0);
    const lTree = lArea.class_areas
      .filter((c: any) => c.class_id === 2 || c.class_id === 3)
      .reduce((sum: number, c: any) => sum + (c.area_hectares || 0), 0);

    const change = lTree - eTree;
    const percentChange = eTree !== 0 ? ((change / eTree) * 100) : 0;

    return { eTree, lTree, change, percentChange };
  };

  const treeCover = getTreeCoverMetrics();

  // Render radial gauge
  const renderRadialGauge = (value: number, label: string, colorClass: string) => {
    const radius = 38;
    const circ = 2 * Math.PI * radius;
    const progress = ((Math.max(-1, Math.min(1, value)) + 1) / 2) * 100;
    const strokeDashoffset = circ - (progress / 100) * circ;

    return (
      <div className="flex flex-col items-center justify-center p-4 bg-[#1a2332] border border-gray-700/80 rounded-xl">
        <div className="relative w-28 h-28 flex items-center justify-center mb-2">
          <svg className="w-full h-full transform -rotate-90">
            <circle cx="56" cy="56" r={radius} stroke="currentColor" strokeWidth="8" className="text-gray-800 fill-none" />
            <circle cx="56" cy="56" r={radius} stroke="currentColor" strokeWidth="8" strokeDasharray={circ}
              strokeDashoffset={strokeDashoffset} strokeLinecap="round"
              className={`fill-none transition-all duration-1000 ${colorClass}`} />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-xl font-extrabold text-white">{value.toFixed(3)}</span>
            <span className="text-[10px] text-gray-400 uppercase">Mean NDVI</span>
          </div>
        </div>
        <span className="text-xs font-semibold text-gray-300">{label}</span>
      </div>
    );
  };

  return (
    <div className="p-3 md:p-6 space-y-4 md:space-y-6">
      {/* NDVI Gauges & Change */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {renderRadialGauge(earlierMean, `Earlier (${earlierDate})`, 'text-blue-500')}
        {renderRadialGauge(laterMean, `Later (${laterDate})`, 'text-green-500')}

        {/* Delta Card */}
        <div className="bg-[#1a2332] border border-gray-700/80 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs text-gray-400 mb-1">Net NDVI Delta</div>
            <div className={`text-2xl md:text-3xl font-extrabold flex items-center gap-2 ${
              ndviChange > 0 ? 'text-green-400' : ndviChange < 0 ? 'text-red-400' : 'text-gray-300'
            }`}>
              {ndviChange > 0 ? <TrendingUp className="w-6 h-6" /> : 
               ndviChange < 0 ? <TrendingDown className="w-6 h-6" /> : 
               <Minus className="w-6 h-6" />}
              {ndviChange > 0 ? '+' : ''}{ndviChange.toFixed(3)}
            </div>
          </div>
          <div className={`text-xs font-semibold mt-2 ${
            percentChange > 0 ? 'text-green-400' : percentChange < 0 ? 'text-red-400' : 'text-gray-400'
          }`}>
            {percentChange > 0 ? '+' : ''}{percentChange.toFixed(1)}% Change
          </div>
        </div>
      </div>

      {/* Vegetation Health Status */}
      <div className="grid grid-cols-2 gap-4">
        <div className={`p-4 border border-gray-700 rounded-lg ${earlierHealth.bg}`}>
          <div className="text-xs text-gray-400 mb-1">Earlier Classification</div>
          <div className={`text-sm font-semibold ${earlierHealth.color}`}>{earlierHealth.label}</div>
          <div className="text-xs text-gray-500 mt-1">{earlierDate}</div>
        </div>
        <div className={`p-4 border border-gray-700 rounded-lg ${laterHealth.bg}`}>
          <div className="text-xs text-gray-400 mb-1">Later Classification</div>
          <div className={`text-sm font-semibold ${laterHealth.color}`}>{laterHealth.label}</div>
          <div className="text-xs text-gray-500 mt-1">{laterDate}</div>
        </div>
      </div>

      {/* Tree Cover Metrics */}
      {treeCover && (
        <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4">
          <h4 className="text-sm font-semibold text-white mb-3">Tree Cover Statistics</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <div className="text-xs text-gray-400">Earlier Tree Cover</div>
              <div className="text-2xl font-bold text-white">{treeCover.eTree.toFixed(1)} ha</div>
            </div>
            <div>
              <div className="text-xs text-gray-400">Later Tree Cover</div>
              <div className="text-2xl font-bold text-white">{treeCover.lTree.toFixed(1)} ha</div>
            </div>
            <div>
              <div className="text-xs text-gray-400">Change</div>
              <div className={`text-2xl font-bold ${
                treeCover.change > 0 ? 'text-green-400' : treeCover.change < 0 ? 'text-red-400' : 'text-gray-400'
              }`}>
                {treeCover.change > 0 ? '+' : ''}{treeCover.change.toFixed(1)} ha
              </div>
              <div className="text-xs text-gray-500 mt-1">
                {treeCover.percentChange > 0 ? '+' : ''}{treeCover.percentChange.toFixed(1)}%
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Vegetation Gain/Loss from NDVI */}
      {ndviComparison.analysis && (
        <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4">
          <h4 className="text-sm font-semibold text-white mb-3">Vegetation Change Analysis</h4>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <div className="text-xs text-gray-400">Vegetation Loss</div>
              <div className="text-lg font-bold text-red-400">
                {((ndviComparison.analysis.vegetation_loss || 0) * (ndviComparison.analysis.pixel_area_ha ?? 0.01)).toLocaleString(undefined,{maximumFractionDigits:1})} ha ({(((ndviComparison.analysis.vegetation_loss || 0) / Math.max(ndviComparison.analysis.total_pixels || 1, 1)) * 100).toFixed(1)}%)
              </div>
            </div>
            <div>
              <div className="text-xs text-gray-400">Vegetation Gain</div>
              <div className="text-lg font-bold text-green-400">
                {((ndviComparison.analysis.vegetation_gain || 0) * (ndviComparison.analysis.pixel_area_ha ?? 0.01)).toLocaleString(undefined,{maximumFractionDigits:1})} ha ({(((ndviComparison.analysis.vegetation_gain || 0) / Math.max(ndviComparison.analysis.total_pixels || 1, 1)) * 100).toFixed(1)}%)
              </div>
            </div>
            <div>
              <div className="text-xs text-gray-400">Stable Vegetation</div>
              <div className="text-lg font-bold text-gray-400">
                {((ndviComparison.analysis.stable_vegetation || 0) * (ndviComparison.analysis.pixel_area_ha ?? 0.01)).toLocaleString(undefined,{maximumFractionDigits:1})} ha ({(((ndviComparison.analysis.stable_vegetation || 0) / Math.max(ndviComparison.analysis.total_pixels || 1, 1)) * 100).toFixed(1)}%)
              </div>
            </div>
            <div>
              <div className="text-xs text-gray-400">Total Analyzed</div>
              <div className="text-lg font-bold text-white">
                {((ndviComparison.analysis.total_pixels || 0) * (ndviComparison.analysis.pixel_area_ha ?? 0.01)).toLocaleString(undefined,{maximumFractionDigits:1})} ha ({(((ndviComparison.analysis.total_pixels || 0) / Math.max(ndviComparison.analysis.total_pixels || 1, 1)) * 100).toFixed(1)}%)
              </div>
            </div>
          </div>
        </div>
      )}

      {/* NDVI Interpretation Legend */}
      <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4">
        <h4 className="text-xs font-semibold text-gray-300 uppercase tracking-wider mb-2">NDVI Range Guide</h4>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          <div className="p-2 rounded bg-gray-900/60">
            <div className="flex items-center gap-1 mb-1">
              <div className="w-3 h-3 rounded-full bg-blue-500"></div>
              <span className="text-[10px] font-medium text-white">&lt; 0.0</span>
            </div>
            <p className="text-[9px] text-gray-400">Water, Snow</p>
          </div>
          <div className="p-2 rounded bg-gray-900/60">
            <div className="flex items-center gap-1 mb-1">
              <div className="w-3 h-3 rounded-full bg-amber-500"></div>
              <span className="text-[10px] font-medium text-white">0.0 - 0.2</span>
            </div>
            <p className="text-[9px] text-gray-400">Bare Soil</p>
          </div>
          <div className="p-2 rounded bg-gray-900/60">
            <div className="flex items-center gap-1 mb-1">
              <div className="w-3 h-3 rounded-full bg-yellow-500"></div>
              <span className="text-[10px] font-medium text-white">0.2 - 0.4</span>
            </div>
            <p className="text-[9px] text-gray-400">Sparse Vegetation</p>
          </div>
          <div className="p-2 rounded bg-gray-900/60">
            <div className="flex items-center gap-1 mb-1">
              <div className="w-3 h-3 rounded-full bg-lime-500"></div>
              <span className="text-[10px] font-medium text-white">0.4 - 0.7</span>
            </div>
            <p className="text-[9px] text-gray-400">Moderate Canopy</p>
          </div>
          <div className="p-2 rounded bg-gray-900/60">
            <div className="flex items-center gap-1 mb-1">
              <div className="w-3 h-3 rounded-full bg-green-600"></div>
              <span className="text-[10px] font-medium text-white">&gt; 0.7</span>
            </div>
            <p className="text-[9px] text-gray-400">Dense Forest</p>
          </div>
        </div>
      </div>

      {/* Important Note */}
      <div className="p-4 bg-amber-900/20 border border-amber-800/60 rounded-xl flex items-start gap-3">
        <Info className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
        <div className="text-xs text-amber-300 leading-relaxed">
          <strong>Important:</strong> This analysis uses Sentinel-2 10m resolution imagery.
          Tree cover area is estimated from vegetation classes. Individual tree counting is NOT supported
          as it requires high-resolution imagery (&lt;1m) and a validated detection model.
          NDVI changes indicate photosynthetic activity shifts - field validation recommended for land use interpretation.
        </div>
      </div>
    </div>
  );
}
