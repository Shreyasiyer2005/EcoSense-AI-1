/**
 * Satellite Analysis Panel V2 - Four-Tab Integrated Design
 * Phase 3 Implementation with Overview Cards
 * 
 * Tabs:
 * 1. Change Detection (RGB + NDVI Change)
 * 2. Vegetation & Tree Cover Analysis
 * 3. Land Cover & Urban Expansion
 * 4. Environmental Impact
 */

import { mlBase } from '../services/baseUrls';
import { useState, useEffect } from 'react';
import { Play, TrendingUp, TreeDeciduous, Building2, AlertTriangle } from 'lucide-react';
import ChangeDetectionTab from './tabs/ChangeDetectionTab';
import VegetationAnalysisTab from './tabs/VegetationAnalysisTab';
import LandCoverUrbanTab from './tabs/LandCoverUrbanTab';
import EnvironmentalImpactTab from './tabs/EnvironmentalImpactTab';
import DateRangePicker from './DateRangePicker';
import AnalysisProgressModal from './AnalysisProgressModal';
import apiService from '../services/api';
import { storageService } from '../services/storage';
import DataQualityBadge from './DataQualityBadge';
import BestDatesHelper from './BestDatesHelper';
import { buildAskData, setAnalysisContext } from './analysisContext';
import AnalysisGraphsModal from './AnalysisGraphsModal';

interface SatelliteProduct {
  id: string;
  acquisitionDate: string;
  cloudCover: number;
  [key: string]: any;
}

interface SatelliteAnalysisPanelV2Props {
  selectedLocation: {
    name: string;
    latitude: number;
    longitude: number;
  };
  satelliteProducts: any[];
  loading: boolean;
  onComparisonComplete: (comparisonId: string | null) => void;
  bbox: {
    west: number;
    south: number;
    east: number;
    north: number;
  };
}

interface AnalysisState {
  earlierProduct: SatelliteProduct | null;
  laterProduct: SatelliteProduct | null;
  ndviComparison: any | null;
  comparisonId: string | null;
  landCoverClassifications: {
    earlier: any | null;
    later: any | null;
    loading: boolean;
    error: string | null;
  };
  environmentalData: any | null;
  isAnalyzing: boolean;
  analysisError: string | null;
}

export default function SatelliteAnalysisPanelV2({
  selectedLocation,
  loading,
  onComparisonComplete,
  bbox
}: SatelliteAnalysisPanelV2Props) {
  const [activeTab, setActiveTab] = useState<'change' | 'vegetation' | 'landcover' | 'environmental'>('change');
  const [showGraphs, setShowGraphs] = useState(false);

  // Date range state - default: one year before today -> today
  const getDefaultDates = () => {
    const today = new Date();
    // Same season one year apart gives a fair vegetation comparison (and avoids the monsoon-cloud default)
    const startDate = new Date(today);
    startDate.setFullYear(startDate.getFullYear() - 1);
    return {
      earlier: startDate.toISOString().split('T')[0],
      later: today.toISOString().split('T')[0]
    };
  };

  const defaultDates = getDefaultDates();
  const [earlierDate, setEarlierDate] = useState<string>(defaultDates.earlier);
  const [laterDate, setLaterDate] = useState<string>(defaultDates.later);

  // Centralized analysis state
  const [analysisState, setAnalysisState] = useState<AnalysisState>({
    earlierProduct: null,
    laterProduct: null,
    ndviComparison: null,
    comparisonId: null,
    landCoverClassifications: {
      earlier: null,
      later: null,
      loading: false,
      error: null
    },
    environmentalData: null,
    isAnalyzing: false,
    analysisError: null
  });

  const [showAnalysisModal, setShowAnalysisModal] = useState(false);

  // Weather for the AI Assistant page (the server caches it, so this is quick)
  const [ctxWeather, setCtxWeather] = useState<any>(null);
  useEffect(() => {
    setCtxWeather(null);
    if (!analysisState.ndviComparison || analysisState.environmentalData) return;
    let alive = true;
    apiService.getEnvironmentalData({ latitude: selectedLocation.latitude, longitude: selectedLocation.longitude, location_name: selectedLocation.name })
      .then((r: any) => { if (alive && r?.success) setCtxWeather(r); }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisState.ndviComparison]);

  // Share the latest numbers with the AI Assistant page
  useEffect(() => {
    const d = buildAskData({
      locationName: selectedLocation.name, lat: selectedLocation.latitude, lon: selectedLocation.longitude,
      earlierProduct: analysisState.earlierProduct, laterProduct: analysisState.laterProduct,
      ndviComparison: analysisState.ndviComparison,
      landCover: analysisState.landCoverClassifications, environmentalData: analysisState.environmentalData ?? ctxWeather
    });
    if (d) setAnalysisContext(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisState.ndviComparison, analysisState.landCoverClassifications.earlier, analysisState.landCoverClassifications.later, analysisState.environmentalData, ctxWeather]);

  // Reset analysis state when location or dates change
  useEffect(() => {
    console.log('[SatelliteAnalysisPanelV2] Location or dates changed, resetting analysis');
    setAnalysisState(prev => ({
      ...prev,
      earlierProduct: null,
      laterProduct: null,
      ndviComparison: null,
      comparisonId: null,
      landCoverClassifications: {
        earlier: null,
        later: null,
        loading: false,
        error: null
      },
      environmentalData: null,
      analysisError: null
    }));
  }, [selectedLocation.latitude, selectedLocation.longitude, earlierDate, laterDate]);

  // Find satellite products closest to selected dates (PARALLEL search)
  const findProductsForDates = async (): Promise<{ earlier: SatelliteProduct; later: SatelliteProduct } | null> => {
    console.log('[SatelliteAnalysisPanelV2] Starting parallel product search');
    console.log('[SatelliteAnalysisPanelV2] Target dates:', { earlierDate, laterDate });

    const searchStartTime = Date.now();

    try {
      const runSearch = async (windowDays: number, maxCloud: number) => {
        const win = (center: string) => {
          const start = new Date(center);
          start.setDate(start.getDate() - windowDays);
          const end = new Date(center);
          end.setDate(end.getDate() + windowDays);
          return { startDate: start.toISOString(), endDate: end.toISOString(), maxCloudCover: maxCloud, limit: 10, aoi: [bbox.west, bbox.south, bbox.east, bbox.north] };
        };
        return Promise.all([
          apiService.searchSatelliteProducts(selectedLocation.latitude, selectedLocation.longitude, win(earlierDate)),
          apiService.searchSatelliteProducts(selectedLocation.latitude, selectedLocation.longitude, win(laterDate))
        ]);
      };

      // Try the clearest scenes first, then widen step by step (works for any date from 2017 on)
      const steps: Array<[number, number]> = [[30, 10], [45, 25], [90, 45], [180, 80]];
      let earlierResult: any, laterResult: any;
      const isFull = (p: any) => (p.validCoverage ?? 100) >= 97;   // scene fully covers the area
      const mergeProducts = (prev: any[], next: any[]) => {
        const m = new Map<string, any>();
        [...prev, ...next].forEach(p => { if (!m.has(p.id)) m.set(p.id, p); });
        return Array.from(m.values());
      };
      let earlierAll: any[] = [];
      let laterAll: any[] = [];
      for (const [w, c] of steps) {
        [earlierResult, laterResult] = await runSearch(w, c);
        if (!earlierResult?.success || !laterResult?.success) break;
        earlierAll = mergeProducts(earlierAll, earlierResult.products || []);
        laterAll = mergeProducts(laterAll, laterResult.products || []);
        // stop once BOTH dates have a scene that fully covers the area
        if (earlierAll.some(isFull) && laterAll.some(isFull)) break;
        console.log('[SatelliteAnalysisPanelV2] No fully-covering scene yet, widening window to', w, c);
      }
      if (earlierResult?.success && laterResult?.success) {
        earlierResult = { ...earlierResult, products: earlierAll };
        laterResult = { ...laterResult, products: laterAll };
      }

      const searchTime = Date.now() - searchStartTime;
      console.log(`[SatelliteAnalysisPanelV2] Parallel search completed in ${searchTime}ms`);

      console.log('[SatelliteAnalysisPanelV2] Search results received:', {
        earlierSuccess: earlierResult?.success,
        earlierProducts: earlierResult?.products?.length,
        laterSuccess: laterResult?.success,
        laterProducts: laterResult?.products?.length
      });

      if (!earlierResult?.success || !laterResult?.success) {
        const why = (!earlierResult?.success ? earlierResult?.message : laterResult?.message) || 'the satellite search service did not answer';
        throw new Error(`Satellite search failed: ${why}`);
      }

      // DON'T merge products - keep them separate for each date
      const earlierProducts = earlierResult.products || [];
      const laterProducts = laterResult.products || [];

      console.log('[SatelliteAnalysisPanelV2] Products found:', {
        earlier: earlierProducts.length,
        later: laterProducts.length
      });

      if (earlierProducts.length === 0 || laterProducts.length === 0) {
        const missing = earlierProducts.length === 0 ? `earlier date (${earlierDate})` : `later date (${laterDate})`;
        throw new Error(`No clear satellite image found near the ${missing}, even after widening the search to +/-180 days. Try a different date.`);
      }

      // Sort each list independently by cloud cover (primary) and date proximity (secondary)
      // Prioritize cloud cover much more heavily - only consider date if clouds are very similar
      const earlierTimestamp = new Date(earlierDate).getTime();
      const laterTimestamp = new Date(laterDate).getTime();

      const earlierSorted = earlierProducts
        .sort((a: any, b: any) => {
          const fullDiff = (isFull(a) ? 0 : 1) - (isFull(b) ? 0 : 1);
          if (fullDiff !== 0) return fullDiff;
          const cloudDiff = (a.cloudCover || 100) - (b.cloudCover || 100);
          // Only use date as tiebreaker if cloud cover is within 5% (not 10%)
          if (Math.abs(cloudDiff) > 5) return cloudDiff;
          
          const diffA = Math.abs(new Date(a.acquisitionDate).getTime() - earlierTimestamp);
          const diffB = Math.abs(new Date(b.acquisitionDate).getTime() - earlierTimestamp);
          return diffA - diffB;
        });

      const laterSorted = laterProducts
        .sort((a: any, b: any) => {
          const fullDiff = (isFull(a) ? 0 : 1) - (isFull(b) ? 0 : 1);
          if (fullDiff !== 0) return fullDiff;
          const cloudDiff = (a.cloudCover || 100) - (b.cloudCover || 100);
          // Only use date as tiebreaker if cloud cover is within 5% (not 10%)
          if (Math.abs(cloudDiff) > 5) return cloudDiff;
          
          const diffA = Math.abs(new Date(a.acquisitionDate).getTime() - laterTimestamp);
          const diffB = Math.abs(new Date(b.acquisitionDate).getTime() - laterTimestamp);
          return diffA - diffB;
        });

      const earlier = earlierSorted[0];
      const later = laterSorted[0];

      if (!earlier || !later) {
        throw new Error(`Could not find suitable products`);
      }

      if (earlier.id === later.id) {
        // Try second best for later date if same product
        const laterAlt = laterSorted[1];
        if (laterAlt) {
          console.log('[SatelliteAnalysisPanelV2] Using alternate later product to avoid duplicate');
          return { earlier, later: laterAlt };
        }
        throw new Error('Same satellite product found for both dates. Select dates further apart.');
      }

      console.log('[SatelliteAnalysisPanelV2] Selected products:', {
        earlier: { 
          id: earlier.id, 
          date: earlier.acquisitionDate,
          cloudCover: earlier.cloudCover 
        },
        later: { 
          id: later.id, 
          date: later.acquisitionDate,
          cloudCover: later.cloudCover 
        }
      });

      return { earlier, later };

    } catch (error: any) {
      console.error('[SatelliteAnalysisPanelV2] Product search failed:', error);
      console.error('[SatelliteAnalysisPanelV2] Error details:', {
        message: error.message,
        response: error.response?.data,
        status: error.response?.status
      });
      const reason = error.code === 'ERR_NETWORK' || error.message === 'Network Error'
        ? 'Cannot reach the ML service. Is it running, and do the ports in your .env files match (8011)?'
        : (error.response?.data?.detail || error.message || 'Unknown error');
      throw new Error(reason);
    }
  };

  const handleRunAnalysis = () => {
    console.log('[SatelliteAnalysisPanelV2] Run Analysis clicked');
    setShowAnalysisModal(true);
  };

  const runCompleteAnalysis = async () => {
    console.log('[SatelliteAnalysisPanelV2] Starting complete analysis workflow');

    setAnalysisState(prev => ({ ...prev, isAnalyzing: true, analysisError: null }));

    try {
      // Step 1: Find products
      const products = await findProductsForDates();
      if (!products) {
        throw new Error('Could not find suitable satellite products');
      }

      setAnalysisState(prev => ({
        ...prev,
        earlierProduct: products.earlier,
        laterProduct: products.later
      }));

      // Warm up the weather data too, so the Environmental Impact tab opens instantly
      apiService.getEnvironmentalData({
        latitude: selectedLocation.latitude,
        longitude: selectedLocation.longitude,
        location_name: selectedLocation.name
      }).catch(() => {});

      // Start generating both satellite pictures NOW (in parallel with the NDVI maths),
      // so they are ready/cached by the time the results screen opens.
      try {
        const mlUrl = mlBase();
        const q = `west=${bbox.west}&south=${bbox.south}&east=${bbox.east}&north=${bbox.north}&width=1000&height=1000`;
        [products.earlier.id, products.later.id].forEach((pid: string) => {
          fetch(`${mlUrl}/satellite/image/${pid}?${q}`).catch(() => {});
        });
      } catch { /* prefetch is only an optimisation */ }

      // Step 2: Run NDVI comparison
      console.log('[SatelliteAnalysisPanelV2] Running NDVI comparison');
      const ndviResult = await apiService.compareNDVI({
        earlierProductId: products.earlier.id,
        earlierAcquisitionDate: products.earlier.acquisitionDate.split('T')[0],
        laterProductId: products.later.id,
        laterAcquisitionDate: products.later.acquisitionDate.split('T')[0],
        bbox,
        locationName: selectedLocation.name,
        // bigger custom areas are read a little coarser so they stay fast
        resolution: ((bbox.east - bbox.west) * 111.32 * Math.cos(selectedLocation.latitude * Math.PI / 180)) > 12 ? 30 : 20
      });

      if (!ndviResult.success) {
        throw new Error(ndviResult.message || 'NDVI comparison failed');
      }

      const comparisonId = ndviResult.comparisonId;
      console.log('[SatelliteAnalysisPanelV2] NDVI comparison ID:', comparisonId);

      // Check if comparison completed immediately
      let finalResult;
      if (ndviResult.status === 'completed') {
        finalResult = await apiService.getComparisonResult(comparisonId);
      } else {
        // Poll for completion
        let attempts = 0;
        const maxAttempts = 150;
        let failedChecks = 0;

        while (attempts < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          attempts++;

          let statusResponse: any;
          try {
            statusResponse = await apiService.getComparisonStatus(comparisonId);
            failedChecks = 0;
          } catch (pollErr: any) {
            // A slow status reply is not a failed analysis - keep waiting
            failedChecks++;
            console.warn(`[SatelliteAnalysisPanelV2] Status check failed (${failedChecks}/8):`, pollErr?.message);
            if (failedChecks >= 8) throw pollErr;
            continue;
          }

          if (statusResponse.status === 'completed') {
            finalResult = await apiService.getComparisonResult(comparisonId);
            break;
          }

          if (statusResponse.status === 'failed') {
            throw new Error(statusResponse.error || 'Analysis failed');
          }

          if (attempts % 5 === 0) {
            console.log(`[SatelliteAnalysisPanelV2] Still processing... (${attempts}s elapsed)`);
          }
        }

        if (!finalResult) {
          throw new Error('Analysis timeout after 150 seconds');
        }
      }

      setAnalysisState(prev => ({
        ...prev,
        ndviComparison: finalResult,
        comparisonId,
        isAnalyzing: false
      }));

      onComparisonComplete(comparisonId);

      // AUTO-TRIGGER: Start land cover classification immediately after NDVI completes
      // Pass products directly to avoid stale closure reference
      console.log('[SatelliteAnalysisPanelV2] Auto-triggering land cover classification');
      // Wait 2 s first so the satellite pictures and overlays can use the network/CPU without competition
      new Promise(resolve => setTimeout(resolve, 2000)).then(() => triggerLandCoverClassification(products.earlier, products.later)).catch(err => {
        console.error('[SatelliteAnalysisPanelV2] Auto land cover classification failed:', err);
      });

      // Auto-save report
      try {
        storageService.saveReport({
          locationName: selectedLocation.name,
          latitude: selectedLocation.latitude,
          longitude: selectedLocation.longitude,
          analysisDate: new Date().toISOString(),
          comparisonId,
          earlierDate,
          laterDate,
          ndviMean: finalResult.later?.statistics?.mean || 0,
          changeDetected: true,
          status: 'completed'
        });

        storageService.addNotification({
          title: 'Analysis Complete',
          message: `Analysis completed for ${selectedLocation.name}`,
          type: 'success'
        });
      } catch (error) {
        console.error('[SatelliteAnalysisPanelV2] Failed to save report:', error);
      }

      return finalResult;

    } catch (error: any) {
      console.error('[SatelliteAnalysisPanelV2] Analysis failed:', error);
      setAnalysisState(prev => ({
        ...prev,
        isAnalyzing: false,
        analysisError: error.message
      }));
      throw error;
    }
  };

  // Land cover classification handler with explicit products (for auto-trigger)
  const triggerLandCoverClassification = async (earlierProd: SatelliteProduct, laterProd: SatelliteProduct) => {
    console.log('[SatelliteAnalysisPanelV2] Triggering land cover classification with products:', {
      earlier: earlierProd.id,
      later: laterProd.id
    });

    // Check if already classified
    if (analysisState.landCoverClassifications.earlier && analysisState.landCoverClassifications.later) {
      console.log('[SatelliteAnalysisPanelV2] Using cached land cover classifications');
      return;
    }

    setAnalysisState(prev => ({
      ...prev,
      landCoverClassifications: { ...prev.landCoverClassifications, loading: true, error: null }
    }));

    try {
      console.log('[SatelliteAnalysisPanelV2] Starting land cover classification');

      const [earlierResponse, laterResponse] = await Promise.all([
        apiService.classifyLandCover({
          productId: earlierProd.id,
          acquisitionDate: earlierProd.acquisitionDate.split('T')[0],
          bbox,
          resolution: 20
        }),
        apiService.classifyLandCover({
          productId: laterProd.id,
          acquisitionDate: laterProd.acquisitionDate.split('T')[0],
          bbox,
          resolution: 20
        })
      ]);

      console.log('[SatelliteAnalysisPanelV2] Land cover classification completed');

      setAnalysisState(prev => ({
        ...prev,
        landCoverClassifications: {
          earlier: earlierResponse,
          later: laterResponse,
          loading: false,
          error: null
        }
      }));

    } catch (err: any) {
      console.error('[SatelliteAnalysisPanelV2] Land cover classification failed:', err);
      setAnalysisState(prev => ({
        ...prev,
        landCoverClassifications: {
          ...prev.landCoverClassifications,
          loading: false,
          error: err.message || 'Classification failed'
        }
      }));
    }
  };

  // Land cover classification handler (manual trigger from UI)
  const handleLandCoverClassify = async () => {
    if (!analysisState.earlierProduct || !analysisState.laterProduct) {
      console.error('[SatelliteAnalysisPanelV2] Cannot classify: products not available', {
        earlierProduct: analysisState.earlierProduct,
        laterProduct: analysisState.laterProduct
      });
      setAnalysisState(prev => ({
        ...prev,
        landCoverClassifications: {
          ...prev.landCoverClassifications,
          error: 'Satellite products not available. Run analysis first.'
        }
      }));
      return;
    }

    return triggerLandCoverClassification(analysisState.earlierProduct, analysisState.laterProduct);
  };

  const canRunAnalysis = earlierDate && laterDate && !analysisState.isAnalyzing;

  const tabs = [
    { id: 'change', name: 'Change Detection', icon: TrendingUp },
    { id: 'vegetation', name: 'Vegetation & Tree Cover', icon: TreeDeciduous },
    { id: 'landcover', name: 'Land Cover & Urban', icon: Building2 },
    { id: 'environmental', name: 'Environmental Impact', icon: AlertTriangle },
  ];

  return (
    <>
      <div className="h-full max-md:h-auto flex flex-col bg-[#0f1419] overflow-hidden max-md:overflow-visible">
        {/* Header with location and dates */}
        <div className="px-3 md:px-6 py-3 border-b border-gray-800 flex-shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-3">
              <TrendingUp className="w-5 h-5 text-green-500" />
              <h3 className="text-base font-semibold text-white">
                Analysis - {selectedLocation.name}
              </h3>
            </div>
            <div className="flex items-center gap-2">
            <button
              onClick={() => setShowGraphs(true)}
              disabled={!analysisState.ndviComparison || analysisState.isAnalyzing}
              title={analysisState.ndviComparison ? 'Open charts of this analysis' : 'Run an analysis first'}
              className="flex items-center gap-2 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-700 disabled:cursor-not-allowed text-white rounded-lg transition-colors text-sm"
            >
              <span>📊</span>
              <span className="font-medium">View Graphs</span>
            </button>
            <button
              onClick={handleRunAnalysis}
              disabled={!canRunAnalysis || loading}
              className="flex items-center gap-2 px-3 py-1.5 bg-green-600 hover:bg-green-700 disabled:bg-gray-700 disabled:cursor-not-allowed text-white rounded-lg transition-colors text-sm"
            >
              <Play className="w-4 h-4" />
              <span className="font-medium">Run Analysis</span>
            </button>
            </div>
          </div>

          {/* Date Selection */}
          <DateRangePicker
            earlierDate={earlierDate}
            laterDate={laterDate}
            onEarlierDateChange={setEarlierDate}
            onLaterDateChange={setLaterDate}
            disabled={loading || analysisState.isAnalyzing}
          />
          <BestDatesHelper
            bbox={bbox}
            latitude={selectedLocation.latitude}
            longitude={selectedLocation.longitude}
            disabled={loading || analysisState.isAnalyzing}
            onPick={(which, d) => (which === 'earlier' ? setEarlierDate(d) : setLaterDate(d))}
          />
          {(analysisState.earlierProduct || analysisState.laterProduct) && (
            <div className="flex flex-wrap gap-2 mt-2">
              <DataQualityBadge label="Earlier" product={analysisState.earlierProduct} />
              <DataQualityBadge label="Later" product={analysisState.laterProduct} />
            </div>
          )}
        </div>



        {/* Tabs */}
        <div className="grid grid-cols-2 md:flex border-b border-gray-800 flex-shrink-0 md:overflow-x-auto">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center justify-center md:justify-start gap-2 px-2 md:px-4 py-2 text-xs font-medium transition-colors md:whitespace-nowrap flex-shrink-0 ${
                  isActive
                    ? 'text-green-500 border-b-2 border-green-500 bg-green-500/5'
                    : 'text-gray-400 hover:text-gray-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.name}
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto min-h-0 max-md:overflow-visible max-md:pb-28">
          {activeTab === 'change' && (
            <ChangeDetectionTab
              earlierProduct={analysisState.earlierProduct}
              laterProduct={analysisState.laterProduct}
              ndviComparison={analysisState.ndviComparison}
              comparisonId={analysisState.comparisonId}
              bbox={bbox}
              locationName={selectedLocation.name}
              loading={analysisState.isAnalyzing}
              requestedEarlierDate={earlierDate}
              requestedLaterDate={laterDate}
            />
          )}
          {activeTab === 'vegetation' && (
            <VegetationAnalysisTab
              earlierProduct={analysisState.earlierProduct}
              laterProduct={analysisState.laterProduct}
              ndviComparison={analysisState.ndviComparison}
              landCoverClassifications={analysisState.landCoverClassifications}
              loading={analysisState.isAnalyzing}
            />
          )}
          {activeTab === 'landcover' && (
            <LandCoverUrbanTab
              earlierProduct={analysisState.earlierProduct}
              laterProduct={analysisState.laterProduct}
              landCoverClassifications={analysisState.landCoverClassifications}
              onClassify={handleLandCoverClassify}
              bbox={bbox}
              locationName={selectedLocation.name}
            />
          )}
          {activeTab === 'environmental' && (
            <EnvironmentalImpactTab
              earlierProduct={analysisState.earlierProduct}
              laterProduct={analysisState.laterProduct}
              ndviComparison={analysisState.ndviComparison}
              landCoverClassifications={analysisState.landCoverClassifications}
              environmentalData={analysisState.environmentalData}
              bbox={bbox}
              locationName={selectedLocation.name}
            />
          )}
        </div>
      </div>

      {showGraphs && analysisState.ndviComparison && analysisState.earlierProduct && analysisState.laterProduct && (
        <AnalysisGraphsModal
          locationName={selectedLocation.name}
          earlierProduct={analysisState.earlierProduct}
          laterProduct={analysisState.laterProduct}
          ndviComparison={analysisState.ndviComparison}
          landCoverClassifications={analysisState.landCoverClassifications}
          environmentalData={analysisState.environmentalData}
          latitude={selectedLocation.latitude}
          longitude={selectedLocation.longitude}
          bbox={bbox}
          onClose={() => setShowGraphs(false)}
        />
      )}

      {/* Analysis Progress Modal */}
      <AnalysisProgressModal
        isOpen={showAnalysisModal}
        onClose={() => setShowAnalysisModal(false)}
        locationName={selectedLocation.name}
        earlierDate={earlierDate}
        laterDate={laterDate}
        onAnalysisComplete={(tabId) => {
          if (typeof tabId === 'string' && ['change', 'vegetation', 'landcover', 'environmental'].includes(tabId)) {
            setActiveTab(tabId as any);
          } else {
            setActiveTab('change');
          }
        }}
        onRunAnalysis={runCompleteAnalysis}
      />
    </>
  );
}
