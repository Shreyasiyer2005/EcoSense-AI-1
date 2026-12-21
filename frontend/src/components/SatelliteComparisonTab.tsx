/**
 * Satellite Image Comparison Component
 * Displays earlier and later satellite images with Side-by-Side, Swipe, and Difference views
 */

import { useState, useEffect } from 'react';
import { Loader, AlertCircle } from 'lucide-react';
import { ReactCompareSlider, ReactCompareSliderImage } from 'react-compare-slider';

interface SatelliteComparisonProps {
  earlierDate: string;
  laterDate: string;
  earlierProduct: {
    id: string;
    acquisitionDate: string;
    cloudCoverage: number;
  } | null;
  laterProduct: {
    id: string;
    acquisitionDate: string;
    cloudCoverage: number;
  } | null;
  satelliteProducts: any[];
  loading: boolean;
  bbox: { west: number; south: number; east: number; north: number };
  locationName: string;
  comparisonResult?: any;
  comparisonId?: string | null;
}

type ComparisonMode = 'side-by-side' | 'swipe' | 'difference';

export default function SatelliteComparison({
  earlierProduct,
  laterProduct,
  loading: externalLoading,
  bbox,
  locationName,
  comparisonId
}: SatelliteComparisonProps) {
  const [earlierImageUrl, setEarlierImageUrl] = useState<string>('');
  const [laterImageUrl, setLaterImageUrl] = useState<string>('');
  const [diffImageUrl, setDiffImageUrl] = useState<string>('');

  const [loadingStates, setLoadingStates] = useState({ earlier: true, later: true, diff: true });
  const [errors, setErrors] = useState<{ earlier: string | null; later: string | null; diff: string | null }>({ earlier: null, later: null, diff: null });

  const [mode, setMode] = useState<ComparisonMode>('side-by-side');

  // Reset states and reload images when products or comparisonId change
  useEffect(() => {
    setLoadingStates({ earlier: true, later: true, diff: true });
    setErrors({ earlier: null, later: null, diff: null });

    if (earlierProduct && laterProduct) {
      setEarlierImageUrl(`/satellite/image/${earlierProduct.id}?west=${bbox.west}&south=${bbox.south}&east=${bbox.east}&north=${bbox.north}`);
      setLaterImageUrl(`/satellite/image/${laterProduct.id}?west=${bbox.west}&south=${bbox.south}&east=${bbox.east}&north=${bbox.north}`);

      if (comparisonId) {
        // Backend provides change overlay at /ndvi/overlay/{id}/change
        setDiffImageUrl(`/ndvi/overlay/${comparisonId}/change`);
      } else {
        setLoadingStates(prev => ({ ...prev, diff: false }));
      }
    }
  }, [earlierProduct?.id, laterProduct?.id, comparisonId, bbox]);

  const handleLoad = (key: 'earlier' | 'later' | 'diff') => {
    setLoadingStates(prev => ({ ...prev, [key]: false }));
  };

  const handleError = (key: 'earlier' | 'later' | 'diff', msg: string) => {
    setErrors(prev => ({ ...prev, [key]: msg }));
    setLoadingStates(prev => ({ ...prev, [key]: false }));
  };

  if (externalLoading) {
    return <div className="flex justify-center p-12"><Loader className="w-8 h-8 animate-spin text-blue-500" /></div>;
  }

  if (!earlierProduct || !laterProduct) {
    return (
      <div className="p-4 bg-yellow-900/20 border border-yellow-800 rounded-lg text-yellow-300 text-sm">
        <AlertCircle className="w-5 h-5 inline mr-2 text-yellow-500" />
        Missing earlier or later satellite products for comparison. Please run an analysis first.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="flex items-center justify-between bg-[#0a0e14] p-3 rounded-lg border border-gray-700">
        <h3 className="text-white font-semibold">{locationName}</h3>
        <div className="flex gap-2">
          {(['side-by-side', 'swipe', 'difference'] as ComparisonMode[]).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`px-3 py-1 rounded text-xs capitalize ${mode === m ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-300'}`}
            >
              {m.replace(/-/g, ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Comparison View */}
      <div className="relative aspect-video bg-[#0a0e14] rounded-lg overflow-hidden border border-gray-700">
        {mode === 'side-by-side' && (
          <div className="grid grid-cols-2 h-full gap-1">
            <div className="relative h-full">
              <img src={earlierImageUrl} className="w-full h-full object-cover" onLoad={() => handleLoad('earlier')} onError={() => handleError('earlier', 'Failed to load earlier image')} alt="Earlier" />
              {loadingStates.earlier && <div className="absolute inset-0 flex items-center justify-center bg-black/50"><Loader className="animate-spin text-white" /></div>}
            </div>
            <div className="relative h-full">
              <img src={laterImageUrl} className="w-full h-full object-cover" onLoad={() => handleLoad('later')} onError={() => handleError('later', 'Failed to load later image')} alt="Later" />
              {loadingStates.later && <div className="absolute inset-0 flex items-center justify-center bg-black/50"><Loader className="animate-spin text-white" /></div>}
            </div>
          </div>
        )}

        {mode === 'swipe' && (
          <ReactCompareSlider
            itemOne={<ReactCompareSliderImage src={earlierImageUrl} alt="Earlier" onLoad={() => handleLoad('earlier')} onError={() => handleError('earlier', 'Failed to load earlier image')} />}
            itemTwo={<ReactCompareSliderImage src={laterImageUrl} alt="Later" onLoad={() => handleLoad('later')} onError={() => handleError('later', 'Failed to load later image')} />}
          />
        )}

        {mode === 'difference' && (
          <div className="grid grid-cols-2 h-full gap-1">
            {/* Displaying NDVI overlay independently next to the later image to guarantee 100% spatial integrity & pixel alignment safety */}
            <div className="relative h-full bg-black/40 flex flex-col items-center justify-center">
              {diffImageUrl ? (
                <>
                  <img
                    src={diffImageUrl}
                    className="w-full h-full object-contain"
                    alt="NDVI Change Overlay"
                    onLoad={() => handleLoad('diff')}
                    onError={() => handleError('diff', 'Failed to load NDVI difference map')}
                  />
                  <div className="absolute bottom-2 left-2 bg-black/70 px-2 py-1 rounded text-xs text-white">NDVI Difference Overlay</div>
                </>
              ) : (
                <span className="text-xs text-gray-400">No difference overlay available</span>
              )}
              {loadingStates.diff && <div className="absolute inset-0 flex items-center justify-center bg-black/50"><Loader className="animate-spin text-white" /></div>}
            </div>
            <div className="relative h-full">
              <img src={laterImageUrl} className="w-full h-full object-cover" onLoad={() => handleLoad('later')} onError={() => handleError('later', 'Failed to load later image')} alt="Later Observation" />
              <div className="absolute bottom-2 left-2 bg-black/70 px-2 py-1 rounded text-xs text-white">Later Satellite Image</div>
              {loadingStates.later && <div className="absolute inset-0 flex items-center justify-center bg-black/50"><Loader className="animate-spin text-white" /></div>}
            </div>
          </div>
        )}
      </div>

      {/* Error Notifications */}
      {(errors.earlier || errors.later || errors.diff) && (
        <div className="p-3 bg-red-900/20 border border-red-800 rounded-lg text-red-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{errors.earlier || errors.later || errors.diff}</span>
        </div>
      )}
    </div>
  );
}
