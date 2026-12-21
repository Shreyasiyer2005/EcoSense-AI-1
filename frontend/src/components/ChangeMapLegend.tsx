/**
 * Change Map Legend Component
 * Displays legend and statistics for NDVI change detection
 */

interface ChangeMapLegendProps {
  visible: boolean;
  changeStats?: {
    gainArea?: number;
    lossArea?: number;
    stableArea?: number;
    totalArea?: number;
    gainPercent?: number;
    lossPercent?: number;
    stablePercent?: number;
  };
}

export default function ChangeMapLegend({ visible, changeStats }: ChangeMapLegendProps) {
  if (!visible) return null;

  return (
    <div className="bg-[#0a0e14] border border-gray-700 rounded-lg p-4 space-y-3">
      <h4 className="text-sm font-semibold text-white">Change Detection Legend</h4>
      
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 bg-green-500 border border-green-600"></div>
          <span className="text-xs text-gray-300">Vegetation Gain (NDVI increase &gt; 0.1)</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 bg-red-500 border border-red-600"></div>
          <span className="text-xs text-gray-300">Vegetation Loss (NDVI decrease &gt; 0.1)</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 bg-gray-500 border border-gray-600"></div>
          <span className="text-xs text-gray-300">Stable / Minor Change</span>
        </div>
      </div>

      {changeStats && (
        <div className="pt-3 border-t border-gray-700 space-y-1">
          <div className="text-xs text-gray-400">Area Statistics</div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-green-400">Gain:</span>
              <span className="text-white ml-1">{changeStats.gainPercent?.toFixed(1) ?? 'N/A'}%</span>
            </div>
            <div>
              <span className="text-red-400">Loss:</span>
              <span className="text-white ml-1">{changeStats.lossPercent?.toFixed(1) ?? 'N/A'}%</span>
            </div>
            <div className="col-span-2">
              <span className="text-gray-400">Stable:</span>
              <span className="text-white ml-1">{changeStats.stablePercent?.toFixed(1) ?? 'N/A'}%</span>
            </div>
          </div>
        </div>
      )}

      <div className="pt-2 text-[10px] text-gray-500 leading-relaxed">
        Method: Pixel-wise NDVI difference between earlier and later acquisitions. 
        Threshold ±0.1 identifies significant vegetation change.
      </div>
    </div>
  );
}
