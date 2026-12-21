/**
 * NDVI Analysis Tab - Shows NDVI comparison results
 * Receives results from the analysis workflow rather than running independently
 */

import { TrendingUp, TrendingDown, Minus, Loader, AlertCircle, Info } from 'lucide-react';

interface NDVIAnalysisTabProps {
  earlierDate: string;
  laterDate: string;
  earlierProduct: any | null;
  laterProduct: any | null;
  comparisonResult: any | null;
  loading: boolean;
}

export default function NDVIAnalysisTab({
  earlierDate,
  laterDate,
  earlierProduct,
  laterProduct,
  comparisonResult,
  loading
}: NDVIAnalysisTabProps) {
  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 p-6">
        <div className="text-center max-w-md">
          <Loader className="w-8 h-8 text-green-500 mx-auto mb-3 animate-spin" />
          <p className="text-sm text-white font-medium mb-2">Computing NDVI Analysis</p>
          <p className="text-xs text-gray-400">Processing satellite imagery and calculating vegetation indices...</p>
        </div>
      </div>
    );
  }

  if (!comparisonResult) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center max-w-md">
          <AlertCircle className="w-12 h-12 text-gray-600 mx-auto mb-3" />
          <p className="text-base text-gray-400 mb-2">No NDVI analysis available</p>
          <p className="text-xs text-gray-500">
            Click "Run Analysis" to compute NDVI values and vegetation changes
          </p>
        </div>
      </div>
    );
  }

  // Backend returns data at top level, not nested under .result
  const earlierStats = comparisonResult.earlier?.statistics;
  const laterStats = comparisonResult.later?.statistics;

  if (!earlierStats || !laterStats) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center max-w-md">
          <AlertCircle className="w-12 h-12 text-red-600 mx-auto mb-3" />
          <p className="text-base text-red-400 mb-2">Analysis data incomplete</p>
          <p className="text-xs text-gray-500">
            The comparison result is missing required NDVI statistics
          </p>
        </div>
      </div>
    );
  }

  const earlierNDVI = earlierStats?.mean;
  const laterNDVI = laterStats?.mean;

  const hasValidEarlier = earlierNDVI !== undefined && earlierNDVI !== null && !isNaN(earlierNDVI);
  const hasValidLater = laterNDVI !== undefined && laterNDVI !== null && !isNaN(laterNDVI);

  const ndviChange = (hasValidEarlier && hasValidLater) ? laterNDVI - earlierNDVI : null;
  const percentChange = (hasValidEarlier && hasValidLater && earlierNDVI !== 0) ? ((ndviChange! / earlierNDVI) * 100) : null;

  const earlierAcqDate = earlierProduct?.acquisitionDate
    ? new Date(earlierProduct.acquisitionDate).toLocaleDateString()
    : earlierDate;
  const laterAcqDate = laterProduct?.acquisitionDate
    ? new Date(laterProduct.acquisitionDate).toLocaleDateString()
    : laterDate;

  // Helper for health label with water & non-veg distinction
  const getHealthLabel = (val: number | null) => {
    if (val === null || val === undefined) return { label: 'Data Unavailable', color: 'text-gray-500' };
    if (val < 0) return { label: 'Water Body / Non-Vegetated Surface', color: 'text-blue-400' };
    if (val < 0.2) return { label: 'Bare Soil / Rock / Built-up', color: 'text-amber-400' };
    if (val < 0.4) return { label: 'Sparse Vegetation / Grassland', color: 'text-yellow-400' };
    if (val < 0.7) return { label: 'Moderate Canopy / Agriculture', color: 'text-lime-400' };
    return { label: 'Dense Canopy / Forest', color: 'text-green-400' };
  };

  const earlierHealth = getHealthLabel(earlierNDVI);
  const laterHealth = getHealthLabel(laterNDVI);

  // SVG Radial Gauge renderer mapped across [-1.0, 1.0] scale (0 as midpoint)
  const renderRadialGauge = (value: number | null, label: string, colorClass: string) => {
    const radius = 38;
    const circ = 2 * Math.PI * radius;
    const hasValue = value !== null && !isNaN(value);

    // If no value, we show an empty gauge base without progress
    const progress = hasValue ? ((Math.max(-1, Math.min(1, value)) + 1) / 2) * 100 : 0;
    const strokeDashoffset = hasValue ? circ - (progress / 100) * circ : circ;

    return (
      <div className="flex flex-col items-center justify-center p-4 bg-[#1a2332] border border-gray-700/80 rounded-xl shadow-lg">
        <div className="relative w-28 h-28 flex items-center justify-center mb-2">
          <svg className="w-full h-full transform -rotate-90">
            <circle
              cx="56"
              cy="56"
              r={radius}
              stroke="currentColor"
              strokeWidth="8"
              className="text-gray-800 fill-none"
            />
            {hasValue && (
              <circle
                cx="56"
                cy="56"
                r={radius}
                stroke="currentColor"
                strokeWidth="8"
                strokeDasharray={circ}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                className={`fill-none transition-all duration-1000 ${colorClass}`}
              />
            )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-xl font-extrabold text-white tracking-tight">
              {hasValue ? value.toFixed(3) : 'N/A'}
            </span>
            <span className="text-[10px] text-gray-400 uppercase tracking-wide">Mean NDVI</span>
          </div>
        </div>
        <span className="text-xs font-semibold text-gray-300 mb-1">{label}</span>
        <span className="text-[10px] text-gray-500 font-mono">Scale: -1.0 to +1.0</span>
      </div>
    );
  };

  return (
    <div className="p-6 space-y-6">
      {/* Radial Gauges & Delta Metrics */}
      <div className="grid grid-cols-3 gap-4">
        {renderRadialGauge(earlierNDVI, `Earlier (${earlierAcqDate})`, 'text-blue-500')}
        {renderRadialGauge(laterNDVI, `Later (${laterAcqDate})`, 'text-green-500')}

        {/* Delta Card */}
        <div className="bg-[#1a2332] border border-gray-700/80 rounded-xl p-4 shadow-lg flex flex-col justify-between">
          <div>
            <div className="text-xs text-gray-400 mb-1">Net NDVI Delta</div>
            <div className={`text-3xl font-extrabold flex items-center gap-2 ${
              ndviChange !== null && ndviChange > 0 ? 'text-green-400' : ndviChange !== null && ndviChange < 0 ? 'text-red-400' : 'text-gray-300'
            }`}>
              {ndviChange !== null && ndviChange > 0 ? <TrendingUp className="w-6 h-6" /> : ndviChange !== null && ndviChange < 0 ? <TrendingDown className="w-6 h-6" /> : <Minus className="w-6 h-6" />}
              {ndviChange !== null ? `${ndviChange > 0 ? '+' : ''}${ndviChange.toFixed(3)}` : 'N/A'}
            </div>
          </div>
          <div className={`text-xs font-semibold mt-2 ${percentChange !== null && percentChange > 0 ? 'text-green-400' : percentChange !== null && percentChange < 0 ? 'text-red-400' : 'text-gray-400'}`}>
            {percentChange !== null ? `${percentChange > 0 ? '+' : ''}${percentChange.toFixed(1)}% Relative Change` : 'Data Unavailable'}
          </div>
        </div>
      </div>

      {/* Status Details */}
      <div className="grid grid-cols-2 gap-4">
        <div className="p-3 bg-gray-900/40 border border-gray-800 rounded-lg text-xs">
          <span className="text-gray-400">Earlier Observation Classification: </span>
          <span className={`font-semibold ${earlierHealth.color}`}>{earlierHealth.label}</span>
        </div>
        <div className="p-3 bg-gray-900/40 border border-gray-800 rounded-lg text-xs">
          <span className="text-gray-400">Later Observation Classification: </span>
          <span className={`font-semibold ${laterHealth.color}`}>{laterHealth.label}</span>
        </div>
      </div>

      {/* Scientific Legend & Range Details */}
      <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4">
        <h4 className="text-xs font-semibold text-gray-300 uppercase tracking-wider mb-1">NDVI Interpretation Guide</h4>
        <p className="text-[11px] text-gray-400 mb-3">
          Note: Ranges are indicative and may vary significantly with vegetation type, seasonality, regional climate, and soil background characteristics.
        </p>
        <div className="grid grid-cols-5 gap-2 mb-3">
          <div className="p-2 rounded-lg bg-gray-900/60 border border-gray-800">
            <div className="flex items-center gap-1.5 mb-1">
              <div className="w-3 h-3 rounded-full bg-blue-500"></div>
              <span className="text-[11px] font-medium text-white">&lt; 0.0</span>
            </div>
            <p className="text-[10px] text-gray-400">Water bodies, snow, or clouds</p>
          </div>
          <div className="p-2 rounded-lg bg-gray-900/60 border border-gray-800">
            <div className="flex items-center gap-1.5 mb-1">
              <div className="w-3 h-3 rounded-full bg-amber-500"></div>
              <span className="text-[11px] font-medium text-white">0.0 to 0.2</span>
            </div>
            <p className="text-[10px] text-gray-400">Bare soil, rock, urban built-up</p>
          </div>
          <div className="p-2 rounded-lg bg-gray-900/60 border border-gray-800">
            <div className="flex items-center gap-1.5 mb-1">
              <div className="w-3 h-3 rounded-full bg-yellow-500"></div>
              <span className="text-[11px] font-medium text-white">0.2 to 0.4</span>
            </div>
            <p className="text-[10px] text-gray-400">Sparse vegetation, grassland, shrubs</p>
          </div>
          <div className="p-2 rounded-lg bg-gray-900/60 border border-gray-800">
            <div className="flex items-center gap-1.5 mb-1">
              <div className="w-3 h-3 rounded-full bg-lime-500"></div>
              <span className="text-[11px] font-medium text-white">0.4 to 0.7</span>
            </div>
            <p className="text-[10px] text-gray-400">Moderate canopy, crops, shrubs</p>
          </div>
          <div className="p-2 rounded-lg bg-gray-900/60 border border-gray-800">
            <div className="flex items-center gap-1.5 mb-1">
              <div className="w-3 h-3 rounded-full bg-green-600"></div>
              <span className="text-[11px] font-medium text-white">&gt; 0.7</span>
            </div>
            <p className="text-[10px] text-gray-400">Dense tropical forest or peak canopy</p>
          </div>
        </div>
        <div className="h-3 w-full rounded-full overflow-hidden relative">
          <div className="h-full bg-gradient-to-r from-blue-500 via-amber-500 via-yellow-500 via-lime-500 to-green-600"></div>
        </div>
      </div>

      {/* Cautious Environmental Interpretation Banner */}
      <div className="p-4 bg-green-900/20 border border-green-800/60 rounded-xl flex items-start gap-3">
        <Info className="w-5 h-5 text-green-400 flex-shrink-0 mt-0.5" />
        <div className="text-xs text-green-300 leading-relaxed">
          <strong>Cautious Environmental Context:</strong> Mean NDVI shifted from <span className="font-semibold text-white">{hasValidEarlier ? earlierNDVI.toFixed(3) : 'N/A'}</span> to <span className="font-semibold text-white">{hasValidLater ? laterNDVI.toFixed(3) : 'N/A'}</span>.
          {ndviChange !== null
            ? ndviChange > 0.02
              ? ' This positive shift suggests an increase in photosynthetic activity or vegetation density, though field validation is recommended to rule out seasonal agricultural cycles.'
              : ndviChange < -0.02
              ? ' This negative shift indicates a reduction in greenness. Note that NDVI variation alone cannot definitively confirm deforestation, canopy clearing, or permanent land conversion without auxiliary data.'
              : ' Vegetation index levels remained stable within normal observation thresholds.'
            : ' Insufficient data for comparative environmental interpretation.'}
        </div>
      </div>
    </div>
  );
}
