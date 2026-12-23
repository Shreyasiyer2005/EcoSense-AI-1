/**
 * Tab 1: Change Detection
 * Combines RGB imagery comparison + NDVI change visualization
 * Side-by-side, swipe, and difference views
 */

import { mlBase } from '../../services/baseUrls';
import { useState, useEffect } from 'react';
import React from 'react';
import { Loader, AlertCircle, Info, Eye, EyeOff, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { ReactCompareSlider, ReactCompareSliderImage } from 'react-compare-slider';
import ChangeMapLegend from '../ChangeMapLegend';
import ChangeRegionOverlay from '../ChangeRegionOverlay';

interface ChangeRegion {
  id: string;
  category: string;
  bbox: { west: number; south: number; east: number; north: number };
  statistics: {
    area_hectares: number;
    pixel_count: number;
    mean_ndvi_change: number;
    std_ndvi_change: number;
  };
  visualization: {
    color: string;
    label: string;
  };
}

interface ChangeDetectionTabProps {
  earlierProduct: any | null;
  laterProduct: any | null;
  ndviComparison: any | null;
  comparisonId: string | null;
  bbox: { west: number; south: number; east: number; north: number };
  locationName: string;
  loading: boolean;
  requestedEarlierDate?: string;  // User's requested date (YYYY-MM-DD)
  requestedLaterDate?: string;     // User's requested date (YYYY-MM-DD)
}

type ViewMode = 'side-by-side' | 'swipe' | 'change-overlay';

export default function ChangeDetectionTab({
  earlierProduct,
  laterProduct,
  ndviComparison,
  comparisonId,
  bbox,
  locationName,
  loading,
  requestedEarlierDate,
  requestedLaterDate
}: ChangeDetectionTabProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('side-by-side');
  const [earlierImageUrl, setEarlierImageUrl] = useState<string>('');
  const [laterImageUrl, setLaterImageUrl] = useState<string>('');
  const [changeOverlayUrl, setChangeOverlayUrl] = useState<string>('');
  const [overlayVisible, setOverlayVisible] = useState(true);
  const [overlayOpacity, setOverlayOpacity] = useState(70);
  const [boundingBoxesVisible, setBoundingBoxesVisible] = useState(true);
  const [activeRegionId, setActiveRegionId] = useState<string | null>(null);
  const mapRef = React.useRef<HTMLDivElement>(null);
  const selectRegion = (id: string | null) => {
    setActiveRegionId(id);
    if (id) {
      setBoundingBoxesVisible(true);
      setViewMode('side-by-side');
      setTimeout(() => mapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
    }
  };
  
  const overlayImageRef = React.useRef<HTMLImageElement>(null);

  const [imageLoadingStates, setImageLoadingStates] = useState({
    earlier: true,
    later: true,
    overlay: true
  });

  const [imageErrors, setImageErrors] = useState({
    earlier: false,
    later: false,
    overlay: false
  });

  // Remember which URL each image is showing, so we only reset a spinner
  // when the URL really changes (re-renders with a new-but-equal bbox object
  // must NOT restart loading, or the spinner would never go away).
  const urlsRef = React.useRef<{ earlier: string; later: string; overlay: string }>({ earlier: '', later: '', overlay: '' });

  useEffect(() => {
    const ML_SERVICE_URL = mlBase();

    if (earlierProduct && laterProduct) {
      const params = `west=${bbox.west}&south=${bbox.south}&east=${bbox.east}&north=${bbox.north}&width=1000&height=1000`;
      const eUrl = `${ML_SERVICE_URL}/satellite/image/${earlierProduct.id}?${params}`;
      const lUrl = `${ML_SERVICE_URL}/satellite/image/${laterProduct.id}?${params}`;

      if (urlsRef.current.earlier !== eUrl) {
        urlsRef.current.earlier = eUrl;
        setEarlierImageUrl(eUrl);
        setImageLoadingStates(prev => ({ ...prev, earlier: true }));
        setImageErrors(prev => ({ ...prev, earlier: false }));
      }
      if (urlsRef.current.later !== lUrl) {
        urlsRef.current.later = lUrl;
        setLaterImageUrl(lUrl);
        setImageLoadingStates(prev => ({ ...prev, later: true }));
        setImageErrors(prev => ({ ...prev, later: false }));
      }
    }

    if (comparisonId) {
      const overlayUrl = `${ML_SERVICE_URL}/ndvi/overlay/${comparisonId}/change`;
      if (urlsRef.current.overlay !== overlayUrl) {
        urlsRef.current.overlay = overlayUrl;
        setChangeOverlayUrl(overlayUrl);
        setImageLoadingStates(prev => ({ ...prev, overlay: true }));
        setImageErrors(prev => ({ ...prev, overlay: false }));
      }
    }
  }, [earlierProduct?.id, laterProduct?.id, comparisonId, bbox.west, bbox.south, bbox.east, bbox.north]);

  // If an image is still "loading" after 2.5 minutes, stop the spinner and show an error with Retry
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    (['earlier', 'later', 'overlay'] as const).forEach((key) => {
      if (imageLoadingStates[key] && !imageErrors[key]) {
        timers.push(setTimeout(() => {
          setImageLoadingStates(prev => ({ ...prev, [key]: false }));
          setImageErrors(prev => ({ ...prev, [key]: true }));
        }, 150000));
      }
    });
    return () => timers.forEach(clearTimeout);
  }, [imageLoadingStates.earlier, imageLoadingStates.later, imageLoadingStates.overlay,
      imageErrors.earlier, imageErrors.later, imageErrors.overlay, earlierImageUrl, laterImageUrl, changeOverlayUrl]);

  const retryImage = (key: 'earlier' | 'later') => {
    const stamp = Date.now();
    if (key === 'earlier') setEarlierImageUrl(u => u.replace(/&retry=\d+/, '') + `&retry=${stamp}`);
    else setLaterImageUrl(u => u.replace(/&retry=\d+/, '') + `&retry=${stamp}`);
    setImageLoadingStates(prev => ({ ...prev, [key]: true }));
    setImageErrors(prev => ({ ...prev, [key]: false }));
  };

  const handleImageLoad = (key: 'earlier' | 'later' | 'overlay') => {
    console.log(`[ChangeDetectionTab] ===== ${key.toUpperCase()} IMAGE LOADED =====`);
    setImageLoadingStates(prev => ({ ...prev, [key]: false }));
    setImageErrors(prev => ({ ...prev, [key]: false }));
  };

  const handleImageError = (key: 'earlier' | 'later' | 'overlay', url: string) => {
    console.error(`[ChangeDetectionTab] ===== ${key.toUpperCase()} IMAGE ERROR =====`);
    console.error(`[ChangeDetectionTab] Failed URL:`, url);
    setImageLoadingStates(prev => ({ ...prev, [key]: false }));
    setImageErrors(prev => ({ ...prev, [key]: true }));
  };

  // Calculate change statistics
  const getChangeStats = () => {
    if (!ndviComparison || !ndviComparison.earlier || !ndviComparison.later) return null;

    const earlierMean = ndviComparison.earlier.statistics?.mean;
    const laterMean = ndviComparison.later.statistics?.mean;

    if (earlierMean === undefined || laterMean === undefined) return null;

    const change = laterMean - earlierMean;
    const percentChange = earlierMean !== 0 ? ((change / earlierMean) * 100) : 0;

    return {
      earlierMean,
      laterMean,
      change,
      percentChange,
      trend: change > 0.02 ? 'Improvement' : change < -0.02 ? 'Decline' : 'Stable'
    };
  };

  // Get change regions from NDVI comparison
  const getChangeRegions = (): { loss: ChangeRegion[]; gain: ChangeRegion[] } => {
    if (!ndviComparison || !ndviComparison.change_regions) {
      return { loss: [], gain: [] };
    }

    const changeRegions = ndviComparison.change_regions;
    return {
      loss: changeRegions.vegetation_loss?.regions || [],
      gain: changeRegions.vegetation_gain?.regions || []
    };
  };

  const changeStats = getChangeStats();
  const changeRegions = getChangeRegions();

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 p-6">
        <div className="text-center">
          <Loader className="w-8 h-8 text-green-500 mx-auto mb-3 animate-spin" />
          <p className="text-sm text-white font-medium">Running analysis...</p>
        </div>
      </div>
    );
  }

  if (!earlierProduct || !laterProduct) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center max-w-md">
          <AlertCircle className="w-12 h-12 text-gray-600 mx-auto mb-3" />
          <p className="text-base text-gray-400 mb-2">No data available</p>
          <p className="text-xs text-gray-500">
            Click "Run Analysis" to load satellite imagery and detect changes
          </p>
        </div>
      </div>
    );
  }

  const earlierDate = new Date(earlierProduct.acquisitionDate).toLocaleDateString();
  const laterDate = new Date(laterProduct.acquisitionDate).toLocaleDateString();

  // Calculate date accuracy (days difference between requested and actual)
  const getDateAccuracy = (requested: string | undefined, actual: string) => {
    if (!requested) return null;
    const reqDate = new Date(requested);
    const actDate = new Date(actual);
    const diffDays = Math.abs((actDate.getTime() - reqDate.getTime()) / (1000 * 60 * 60 * 24));
    return Math.round(diffDays);
  };

  const earlierDaysDiff = getDateAccuracy(requestedEarlierDate, earlierProduct.acquisitionDate);
  const laterDaysDiff = getDateAccuracy(requestedLaterDate, laterProduct.acquisitionDate);

  return (
    <div className="p-3 md:p-6 space-y-4">
      {/* Change Statistics Cards */}
      {changeStats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
          <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-3">
            <div className="text-xs text-gray-400 mb-1">Earlier NDVI</div>
            <div className="text-xl font-bold text-blue-400">{changeStats.earlierMean.toFixed(3)}</div>
            <div className="text-xs text-gray-500 mb-1">{earlierDate}</div>
            <div className="text-[10px] text-gray-400">
              Cloud: {earlierProduct.cloudCover?.toFixed(1)}%
            </div>
            {earlierDaysDiff !== null && earlierDaysDiff > 3 && (
              <div className="text-[10px] text-amber-400 mt-1">
                ±{earlierDaysDiff} days from requested
              </div>
            )}
          </div>
          <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-3">
            <div className="text-xs text-gray-400 mb-1">Later NDVI</div>
            <div className="text-xl font-bold text-green-400">{changeStats.laterMean.toFixed(3)}</div>
            <div className="text-xs text-gray-500 mb-1">{laterDate}</div>
            <div className="text-[10px] text-gray-400">
              Cloud: {laterProduct.cloudCover?.toFixed(1)}%
            </div>
            {laterDaysDiff !== null && laterDaysDiff > 3 && (
              <div className="text-[10px] text-amber-400 mt-1">
                ±{laterDaysDiff} days from requested
              </div>
            )}
          </div>
          <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-3">
            <div className="text-xs text-gray-400 mb-1">Change</div>
            <div className={`text-xl font-bold flex items-center gap-2 ${
              changeStats.change > 0 ? 'text-green-400' : changeStats.change < 0 ? 'text-red-400' : 'text-gray-400'
            }`}>
              {changeStats.change > 0 ? <TrendingUp className="w-5 h-5" /> : 
               changeStats.change < 0 ? <TrendingDown className="w-5 h-5" /> : 
               <Minus className="w-5 h-5" />}
              {changeStats.change > 0 ? '+' : ''}{changeStats.change.toFixed(3)}
            </div>
          </div>
          <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-3">
            <div className="text-xs text-gray-400 mb-1">Trend</div>
            <div className={`text-lg font-bold ${
              changeStats.trend === 'Improvement' ? 'text-green-400' :
              changeStats.trend === 'Decline' ? 'text-red-400' : 'text-gray-400'
            }`}>
              {changeStats.trend}
            </div>
            <div className="text-xs text-gray-500">
              {changeStats.percentChange > 0 ? '+' : ''}{changeStats.percentChange.toFixed(1)}%
            </div>
          </div>
        </div>
      )}

      {/* Detected Change Regions */}
      {(changeRegions.loss.length > 0 || changeRegions.gain.length > 0) && (
        <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-4">
          <h3 className="text-white font-semibold text-sm mb-3 flex items-center gap-2">
            <Info className="w-4 h-4" />
            Detected Change Regions ({changeRegions.loss.length + changeRegions.gain.length} total) — click one to see it on the map
          </h3>
          {(() => {
            const sum = (rs: ChangeRegion[]) => rs.reduce((a, r) => a + (r.statistics?.area_hectares || 0), 0);
            const lossHa = sum(changeRegions.loss), gainHa = sum(changeRegions.gain);
            return (
              <div className="mb-3 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-red-900/40 bg-red-950/20 px-3 py-2 text-red-300">
                  Total vegetation <b>loss</b>: <b>{lossHa.toLocaleString(undefined, { maximumFractionDigits: 1 })} ha</b> in {changeRegions.loss.length} areas
                </div>
                <div className="rounded-lg border border-cyan-900/40 bg-cyan-950/20 px-3 py-2 text-cyan-300">
                  Total vegetation <b>gain</b>: <b>{gainHa.toLocaleString(undefined, { maximumFractionDigits: 1 })} ha</b> in {changeRegions.gain.length} areas
                </div>
                <div className="col-span-2 text-gray-400">
                  The number of boxes is not the size of the change: one big gain area can be much larger than many small loss spots. The trend (Improvement / Decline) uses the mean NDVI of the whole area. Dates from different seasons also affect it, so compare the same month in different years for the fairest result.
                </div>
              </div>
            );
          })()}
          
          <div className="grid grid-cols-2 gap-4">
            {/* Vegetation Loss Regions */}
            {changeRegions.loss.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-red-400 mb-2 flex items-center gap-1">
                  <TrendingDown className="w-3 h-3" />
                  Vegetation Loss ({changeRegions.loss.length})
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {changeRegions.loss.map((region) => (
                    <div 
                      key={region.id} 
                      onClick={() => selectRegion(activeRegionId === region.id ? null : region.id)}
                      className={`bg-[#0a0e14] border rounded p-2 cursor-pointer hover:bg-[#121a26] ${activeRegionId === region.id ? 'border-yellow-400 ring-1 ring-yellow-400' : 'border-red-900/30'}`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-medium text-white">{region.visualization.label}</span>
                        <span 
                          className="w-3 h-3 rounded-sm" 
                          style={{ backgroundColor: region.visualization.color }}
                        ></span>
                      </div>
                      <div className="text-[10px] text-gray-400 space-y-0.5">
                        <div>Area: {region.statistics.area_hectares.toFixed(2)} ha</div>
                        <div>Change: {region.statistics.mean_ndvi_change.toFixed(4)}</div>
                        <div className="text-[9px] text-gray-500 font-mono">
                          [{region.bbox.west.toFixed(4)}, {region.bbox.south.toFixed(4)}]
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Vegetation Gain Regions */}
            {changeRegions.gain.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-green-400 mb-2 flex items-center gap-1">
                  <TrendingUp className="w-3 h-3" />
                  Vegetation Gain ({changeRegions.gain.length})
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {changeRegions.gain.map((region) => (
                    <div 
                      key={region.id} 
                      onClick={() => selectRegion(activeRegionId === region.id ? null : region.id)}
                      className={`bg-[#0a0e14] border rounded p-2 cursor-pointer hover:bg-[#121a26] ${activeRegionId === region.id ? 'border-yellow-400 ring-1 ring-yellow-400' : 'border-cyan-900/60'}`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-medium text-white">{region.visualization.label}</span>
                        <span 
                          className="w-3 h-3 rounded-sm" 
                          style={{ backgroundColor: region.visualization.color }}
                        ></span>
                      </div>
                      <div className="text-[10px] text-gray-400 space-y-0.5">
                        <div>Area: {region.statistics.area_hectares.toFixed(2)} ha</div>
                        <div>Change: +{region.statistics.mean_ndvi_change.toFixed(4)}</div>
                        <div className="text-[9px] text-gray-500 font-mono">
                          [{region.bbox.west.toFixed(4)}, {region.bbox.south.toFixed(4)}]
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* View Mode Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 bg-[#0a0e14] p-3 rounded-lg border border-gray-700">
        <h3 className="text-white font-semibold text-sm">{locationName} - Change Detection</h3>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setViewMode('side-by-side')}
            className={`px-3 py-1 rounded text-xs capitalize ${
              viewMode === 'side-by-side' ? 'bg-green-600 text-white' : 'bg-gray-700 text-gray-300'
            }`}
          >
            Side-by-Side
          </button>
          <button
            onClick={() => setViewMode('swipe')}
            className={`px-3 py-1 rounded text-xs capitalize ${
              viewMode === 'swipe' ? 'bg-green-600 text-white' : 'bg-gray-700 text-gray-300'
            }`}
          >
            Swipe
          </button>
          <button
            onClick={() => setViewMode('change-overlay')}
            className={`px-3 py-1 rounded text-xs capitalize ${
              viewMode === 'change-overlay' ? 'bg-green-600 text-white' : 'bg-gray-700 text-gray-300'
            }`}
          >
            Change Overlay
          </button>
          
          {/* Bounding Box Toggle (available in all modes) */}
          {(changeRegions.loss.length > 0 || changeRegions.gain.length > 0) && (
            <>
              <div className="w-px h-6 bg-gray-600 mx-2"></div>
              <button
                onClick={() => setBoundingBoxesVisible(!boundingBoxesVisible)}
                className={`flex items-center gap-1 px-2 py-1 rounded text-xs ${
                  boundingBoxesVisible ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-300'
                }`}
              >
                {boundingBoxesVisible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                Boxes
              </button>
            </>
          )}
          
          {viewMode === 'change-overlay' && (
            <>
              <div className="w-px h-6 bg-gray-600 mx-2"></div>
              <button
                onClick={() => setOverlayVisible(!overlayVisible)}
                className="flex items-center gap-1 px-2 py-1 rounded text-xs bg-gray-700 text-gray-300"
              >
                {overlayVisible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                {overlayVisible ? 'Hide' : 'Show'}
              </button>
              {overlayVisible && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-400">Opacity:</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={overlayOpacity}
                    onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                    className="w-24"
                  />
                  <span className="text-xs text-white w-8">{overlayOpacity}%</span>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Comparison View */}
      <div ref={mapRef} className="relative aspect-video bg-[#0a0e14] rounded-lg overflow-hidden border border-gray-700">
        {viewMode === 'side-by-side' && (
          <div className="grid grid-cols-2 h-full gap-1">
            <div className="relative h-full">
              <img 
                src={earlierImageUrl} 
                className="w-full h-full object-cover" 
                onLoad={() => handleImageLoad('earlier')}
                onError={() => handleImageError('earlier', earlierImageUrl)}
                alt={`Earlier - ${earlierDate}`}
              />
              {imageLoadingStates.earlier && !imageErrors.earlier && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                  <Loader className="animate-spin text-white" />
                </div>
              )}
              {imageErrors.earlier && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 text-red-400">
                  <AlertCircle className="w-8 h-8 mb-2" />
                  <div className="text-xs">Failed to load earlier image</div>
                  <button
                    onClick={() => retryImage('earlier')}
                    className="mt-2 px-3 py-1 bg-red-600 hover:bg-red-700 text-white text-xs rounded"
                  >
                    Retry
                  </button>
                </div>
              )}
              {/* Bounding boxes for earlier image - show loss regions */}
              {!imageLoadingStates.earlier && !imageErrors.earlier && (
                <ChangeRegionOverlay
                  regions={changeRegions.loss}
                  activeId={activeRegionId}
                  onSelect={selectRegion}
                  type="loss"
                  imageBbox={bbox}
                  imageWidth={1000}
                  imageHeight={1000}
                  visible={boundingBoxesVisible}
                />
              )}
              <div className="absolute bottom-2 left-2 bg-black/70 px-2 py-1 rounded text-xs text-white">
                Earlier: {earlierDate}
              </div>
            </div>
            <div className="relative h-full">
              <img 
                src={laterImageUrl} 
                className="w-full h-full object-cover" 
                onLoad={() => handleImageLoad('later')}
                onError={() => handleImageError('later', laterImageUrl)}
                alt={`Later - ${laterDate}`}
              />
              {imageLoadingStates.later && !imageErrors.later && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                  <Loader className="animate-spin text-white" />
                </div>
              )}
              {imageErrors.later && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 text-red-400">
                  <AlertCircle className="w-8 h-8 mb-2" />
                  <div className="text-xs">Failed to load later image</div>
                  <button
                    onClick={() => retryImage('later')}
                    className="mt-2 px-3 py-1 bg-red-600 hover:bg-red-700 text-white text-xs rounded"
                  >
                    Retry
                  </button>
                </div>
              )}
              {/* Bounding boxes for later image - show gain regions */}
              {!imageLoadingStates.later && !imageErrors.later && (
                <ChangeRegionOverlay
                  regions={changeRegions.gain}
                  activeId={activeRegionId}
                  onSelect={selectRegion}
                  type="gain"
                  imageBbox={bbox}
                  imageWidth={1000}
                  imageHeight={1000}
                  visible={boundingBoxesVisible}
                />
              )}
              <div className="absolute bottom-2 left-2 bg-black/70 px-2 py-1 rounded text-xs text-white">
                Later: {laterDate}
              </div>
            </div>
          </div>
        )}

        {viewMode === 'swipe' && (
          <div className="relative h-full">
            <ReactCompareSlider
              itemOne={
                <div className="relative w-full h-full">
                  <ReactCompareSliderImage 
                    src={earlierImageUrl} 
                    alt={`Earlier - ${earlierDate}`}
                    onLoad={() => handleImageLoad('earlier')}
                    onError={() => handleImageError('earlier', earlierImageUrl)}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                  {imageLoadingStates.earlier && !imageErrors.earlier && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                      <Loader className="animate-spin text-white" />
                    </div>
                  )}
                  <div className="absolute bottom-2 left-2 bg-black/70 px-2 py-1 rounded text-xs text-white">
                    Earlier: {earlierDate}
                  </div>
                </div>
              }
              itemTwo={
                <div className="relative w-full h-full">
                  <ReactCompareSliderImage 
                    src={laterImageUrl} 
                    alt={`Later - ${laterDate}`}
                    onLoad={() => handleImageLoad('later')}
                    onError={() => handleImageError('later', laterImageUrl)}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                  {imageLoadingStates.later && !imageErrors.later && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                      <Loader className="animate-spin text-white" />
                    </div>
                  )}
                  <div className="absolute bottom-2 left-2 bg-black/70 px-2 py-1 rounded text-xs text-white">
                    Later: {laterDate}
                  </div>
                </div>
              }
              onPositionChange={() => {
                // Mark images as loaded when slider is used
                if (imageLoadingStates.earlier || imageLoadingStates.later) {
                  setImageLoadingStates(prev => ({ ...prev, earlier: false, later: false }));
                }
              }}
              style={{ width: '100%', height: '100%' }}
            />
          </div>
        )}

        {viewMode === 'change-overlay' && (
          <div className="relative h-full">
            <img 
              src={laterImageUrl} 
              className="w-full h-full object-cover" 
              alt={`Later - ${laterDate}`}
            />
            {overlayVisible && changeOverlayUrl && (
              <div 
                className="absolute inset-0 pointer-events-none"
                style={{ opacity: overlayOpacity / 100 }}
              >
                <img 
                  ref={overlayImageRef}
                  src={changeOverlayUrl}
                  crossOrigin="anonymous"
                  className="w-full h-full object-cover" 
                  onLoad={() => {
                    console.log('[ChangeDetectionTab] ===== OVERLAY ONLOAD FIRED =====');
                    handleImageLoad('overlay');
                  }}
                  onError={(e) => {
                    console.error('[ChangeDetectionTab] ===== OVERLAY ONERROR FIRED =====');
                    console.error('[ChangeDetectionTab] Error event:', e);
                    console.error('[ChangeDetectionTab] Image src:', e.currentTarget.src);
                    console.error('[ChangeDetectionTab] Natural width:', e.currentTarget.naturalWidth);
                    handleImageError('overlay', changeOverlayUrl);
                  }}
                  alt="NDVI Change Overlay"
                  style={{ 
                    display: imageLoadingStates.overlay ? 'none' : 'block',
                    mixBlendMode: 'normal'
                  }}
                />
              </div>
            )}
            {imageLoadingStates.overlay && overlayVisible && !imageErrors.overlay && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/30 pointer-events-none">
                <Loader className="animate-spin text-white w-8 h-8" />
                <div className="text-xs text-white mt-2">Loading change overlay...</div>
                <div className="text-[10px] text-gray-300 mt-1 font-mono px-4 text-center break-all max-w-md">
                  {changeOverlayUrl}
                </div>
              </div>
            )}
            {imageErrors.overlay && overlayVisible && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 text-red-400 pointer-events-none">
                <AlertCircle className="w-8 h-8 mb-2" />
                <div className="text-xs mb-2">Failed to load change overlay</div>
                <div className="text-[10px] text-gray-400 mt-1 font-mono break-all px-4 max-w-md text-center">{changeOverlayUrl}</div>
                <button 
                  onClick={() => {
                    console.log('[ChangeDetectionTab] Retrying overlay load...');
                    setImageLoadingStates(prev => ({ ...prev, overlay: true }));
                    setImageErrors(prev => ({ ...prev, overlay: false }));
                    // Force reload by setting a new URL with cache buster
                    const newUrl = changeOverlayUrl.split('?')[0] + '?t=' + Date.now();
                    setChangeOverlayUrl(newUrl);
                  }}
                  className="mt-3 px-3 py-1 bg-red-600 hover:bg-red-700 text-white text-xs rounded pointer-events-auto"
                >
                  Retry
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Information Panel */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Legend for change overlay */}
        {viewMode === 'change-overlay' && changeStats && (
          <ChangeMapLegend 
            visible={true}
            changeStats={{
              gainPercent: changeStats.change > 0 ? changeStats.change * 100 : 0,
              lossPercent: changeStats.change < 0 ? Math.abs(changeStats.change * 100) : 0,
              stablePercent: Math.abs(changeStats.change) < 0.02 ? 100 : (100 - Math.abs(changeStats.change * 100))
            }}
          />
        )}
        
        {/* Information Panel */}
        <div className={`p-4 bg-blue-900/20 border border-blue-800/50 rounded-lg flex items-start gap-3 ${viewMode === 'change-overlay' ? '' : 'col-span-2'}`}>
          <Info className="w-5 h-5 text-blue-400 flex-shrink-0 mt-0.5" />
          <div className="text-xs text-blue-400 leading-relaxed">
            <strong>Change Detection:</strong> Compares earlier ({earlierDate}) and later ({laterDate}) satellite imagery.
            Side-by-side shows raw RGB images. Swipe allows interactive comparison. Change overlay displays NDVI difference
            highlighting vegetation changes (red boxes = decrease, cyan boxes = increase).
            {(() => {
              const m1 = new Date(earlierProduct.acquisitionDate).getMonth();
              const m2 = new Date(laterProduct.acquisitionDate).getMonth();
              const d = Math.min(Math.abs(m1 - m2), 12 - Math.abs(m1 - m2));
              return d >= 3 ? (
                <div className="mt-2 text-yellow-300">
                  ⚠ These two dates are in different seasons ({d} months apart in the year). Part of the vegetation
                  change can be seasonal (wet vs dry season). For the fairest result compare the same month in different years.
                </div>
              ) : null;
            })()}
            {changeStats && (
              <div className="mt-2">
                Mean NDVI shifted from <strong>{changeStats.earlierMean.toFixed(3)}</strong> to <strong>{changeStats.laterMean.toFixed(3)}</strong>
                {changeStats.change > 0.02 && ' indicating increased vegetation density.'}
                {changeStats.change < -0.02 && ' indicating decreased vegetation density.'}
                {Math.abs(changeStats.change) <= 0.02 && ' showing stable vegetation levels.'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
