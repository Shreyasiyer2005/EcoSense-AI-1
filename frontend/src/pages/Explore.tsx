/**
 * Explore Page - Professional 3D Environmental Monitoring
 * Features: 3D Satellite Terrain, 3D City View, Satellite Imagery, Environmental Monitoring
 */

import { useState, useEffect } from 'react';
import { MapPin, Layers, Home as HomeIcon, Navigation, ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import CesiumGlobe from '../components/CesiumGlobe';
import LocationSearchBar from '../components/LocationSearchBar';
import apiService from '../services/api';

interface Location {
  name: string;
  latitude: number;
  longitude: number;
  country?: string;
  region?: string;
}

interface MonitoringZone {
  name: string;
  latitude: number;
  longitude: number;
  pin: string;
}

// Coorg monitoring locations
const MONITORING_ZONES: MonitoringZone[] = [
  { name: 'Madikeri', latitude: 12.4244, longitude: 75.7382, pin: '571201' },
  { name: 'Virajpet', latitude: 12.2089, longitude: 75.8004, pin: '571218' },
  { name: 'Somwarpet', latitude: 12.5979, longitude: 75.8491, pin: '571236' },
  { name: 'Kushalnagar', latitude: 12.4639, longitude: 75.9615, pin: '571234' },
  { name: 'Gonikoppal', latitude: 12.2341, longitude: 75.9187, pin: '571213' }
];

export default function Explore() {
  const navigate = useNavigate();
  const [selectedLocation, setSelectedLocation] = useState<Location | null>(null);
  const [layersVisible, setLayersVisible] = useState(() => typeof window === 'undefined' || window.innerWidth >= 768);
  const [locationsVisible, setLocationsVisible] = useState(() => typeof window === 'undefined' || window.innerWidth >= 768);
  const [resetTrigger, setResetTrigger] = useState(0);
  const [searchText, setSearchText] = useState(''); // Track search box text
  
  // Map layer states
  const [satelliteEnabled, setSatelliteEnabled] = useState(true);
  const [terrainEnabled, setTerrainEnabled] = useState(true);
  const [buildingsEnabled, setBuildingsEnabled] = useState(false);
  const [ndviEnabled, setNdviEnabled] = useState(false);
  const [landUseEnabled, setLandUseEnabled] = useState(false);

  // Only one of Terrain / Buildings / NDVI / Land Cover can be on at a time (satellite stays as the base map)
  const pickLayer = (name: 'terrain' | 'buildings' | 'ndvi' | 'landUse', on: boolean) => {
    setTerrainEnabled(name === 'terrain' ? on : false);
    setBuildingsEnabled(name === 'buildings' ? on : false);
    setNdviEnabled(name === 'ndvi' ? on : false);
    setLandUseEnabled(name === 'landUse' ? on : false);
  };

  // NDVI state
  const [ndviData, setNdviData] = useState<any>(null);
  const [ndviLoading, setNdviLoading] = useState(false);
  const [ndviError, setNdviError] = useState<string | null>(null);

  // LULC state
  const [lulcData, setLulcData] = useState<any>(null);
  const [lulcLoading, setLulcLoading] = useState(false);
  const [lulcError, setLulcError] = useState<string | null>(null);

  // Weather data state
  const [weatherData, setWeatherData] = useState<any>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const resetToCoorg = () => {
    console.log('[Explore] Reset View clicked - clearing selection and triggering camera reset');
    setSelectedLocation(null);
    setNdviData(null); // Clear NDVI data on reset
    setLulcData(null); // Clear LULC data on reset
    setWeatherData(null); // Clear weather data on reset
    setSearchText(''); // Clear search box
    setResetTrigger(prev => prev + 1); // Increment to trigger camera reset
  };

  // Auto-fetch NDVI data for environmental indicators whenever location changes
  useEffect(() => {
    const loadEnvironmentalNDVI = async () => {
      if (!selectedLocation) {
        setNdviData(null);
        return;
      }

      // Skip if NDVI layer is enabled (it will handle the fetch)
      if (ndviEnabled) {
        return;
      }

      setNdviLoading(true);
      setNdviError(null);

      try {
        console.log('[Explore] Auto-loading NDVI for environmental indicators:', selectedLocation.name);
        
        const result = await apiService.calculateLocationNDVI({
          latitude: selectedLocation.latitude,
          longitude: selectedLocation.longitude,
          location_name: selectedLocation.name,
          buffer_km: 5.0,
          days_back: 30,
          max_cloud_coverage: 30.0,
          image_size: 512
        });

        if (result.success) {
          setNdviData(result);
          setNdviError(null);
          console.log('[Explore] Environmental NDVI loaded successfully. Mean:', result.ndvi_statistics.mean);
        } else {
          setNdviError(result.message || 'Failed to load NDVI data');
          setNdviData(null);
          console.error('[Explore] Environmental NDVI loading failed:', result.message);
        }
      } catch (error: any) {
        console.error('[Explore] Environmental NDVI loading error:', error);
        setNdviError(error.message || 'Failed to load NDVI data');
        setNdviData(null);
      } finally {
        setNdviLoading(false);
      }
    };

    loadEnvironmentalNDVI();
  }, [selectedLocation, ndviEnabled]); // Runs when location changes or NDVI layer toggled

  // Auto-fetch weather data for environmental indicators whenever location changes
  useEffect(() => {
    const loadWeatherData = async () => {
      if (!selectedLocation) {
        setWeatherData(null);
        return;
      }

      setWeatherLoading(true);
      setWeatherError(null);

      try {
        console.log('[Explore] Auto-loading weather data for environmental indicators:', selectedLocation.name);
        
        const result = await apiService.getEnvironmentalData({
          latitude: selectedLocation.latitude,
          longitude: selectedLocation.longitude,
          location_name: selectedLocation.name
        });

        if (result.success) {
          setWeatherData(result);
          setWeatherError(null);
          console.log('[Explore] Weather data loaded successfully');
        } else {
          setWeatherError(result.message || 'Failed to load weather data');
          setWeatherData(null);
          console.error('[Explore] Weather data loading failed:', result.message);
        }
      } catch (error: any) {
        console.error('[Explore] Weather data loading error:', error);
        setWeatherError(error.message || 'Failed to load weather data');
        setWeatherData(null);
      } finally {
        setWeatherLoading(false);
      }
    };

    loadWeatherData();
  }, [selectedLocation]); // Runs when location changes

  // Load NDVI data when NDVI layer is enabled and location is selected
  useEffect(() => {
    const loadNDVI = async () => {
      // Only load if NDVI is enabled and we have a location
      if (!ndviEnabled || !selectedLocation) {
        setNdviData(null);
        return;
      }

      setNdviLoading(true);
      setNdviError(null);

      try {
        console.log('[Explore] Loading NDVI for', selectedLocation.name);
        
        const result = await apiService.calculateLocationNDVI({
          latitude: selectedLocation.latitude,
          longitude: selectedLocation.longitude,
          location_name: selectedLocation.name,
          buffer_km: 5.0,
          days_back: 30,
          max_cloud_coverage: 30.0,
          image_size: 512
        });

        if (result.success) {
          setNdviData(result);
          setNdviError(null);
          console.log('[Explore] NDVI loaded successfully. Mean:', result.ndvi_statistics.mean);
        } else {
          setNdviError(result.message || 'Failed to load NDVI data');
          setNdviData(null);
          console.error('[Explore] NDVI loading failed:', result.message);
        }
      } catch (error: any) {
        console.error('[Explore] NDVI loading error:', error);
        setNdviError(error.message || 'Failed to load NDVI data');
        setNdviData(null);
      } finally {
        setNdviLoading(false);
      }
    };

    loadNDVI();
  }, [ndviEnabled, selectedLocation]);

  // Load LULC data when LULC layer is enabled and location is selected
  useEffect(() => {
    console.log('[Explore] LULC useEffect triggered:', {
      landUseEnabled,
      hasSelectedLocation: !!selectedLocation,
      selectedLocationName: selectedLocation?.name
    });

    const loadLULC = async () => {
      // Only load if LULC is enabled and we have a location
      if (!landUseEnabled || !selectedLocation) {
        console.log('[Explore] LULC load skipped - landUseEnabled:', landUseEnabled, 'selectedLocation:', !!selectedLocation);
        setLulcData(null);
        return;
      }

      setLulcLoading(true);
      setLulcError(null);

      try {
        console.log('[Explore] 🔄 Starting LULC classification for', selectedLocation.name);
        console.log('[Explore] Request params:', {
          latitude: selectedLocation.latitude,
          longitude: selectedLocation.longitude,
          location_name: selectedLocation.name
        });
        
        const result = await apiService.calculateLocationLULC({
          latitude: selectedLocation.latitude,
          longitude: selectedLocation.longitude,
          location_name: selectedLocation.name,
          buffer_km: 5.0,
          days_back: 30,
          max_cloud_coverage: 30.0,
          image_size: 512
        });

        console.log('[Explore] LULC API response received:', {
          success: result.success,
          hasOverlayUrl: !!result.overlay_url,
          hasOverlayBounds: !!result.overlay_bounds,
          message: result.message
        });

        if (result.success) {
          setLulcData(result);
          setLulcError(null);
          console.log('[Explore] ✅ LULC loaded successfully');
          console.log('[Explore] Classes:', Object.keys(result.classes || {}).length);
          console.log('[Explore] Overlay URL:', result.overlay_url);
          console.log('[Explore] Bounds:', result.overlay_bounds);
        } else {
          setLulcError(result.message || 'Failed to load LULC data');
          setLulcData(null);
          console.error('[Explore] ❌ LULC loading failed:', result.message);
        }
      } catch (error: any) {
        console.error('[Explore] ❌ LULC loading error:', error);
        console.error('[Explore] Error details:', error.response?.data || error.message);
        setLulcError(error.message || 'Failed to load LULC data');
        setLulcData(null);
      } finally {
        setLulcLoading(false);
      }
    };

    loadLULC();
  }, [landUseEnabled, selectedLocation]);

  // Generate location-specific environmental data
  // Use real NDVI data when available
  const getEnvironmentalData = () => {
    // Calculate comprehensive stress score from all available parameters
    const calculateStressScore = (
      ndvi: number | null,
      temperature: number | null,
      soilMoisture: number | null
    ): number | null => {
      let totalStress = 0;
      let factorCount = 0;

      // NDVI-based stress (40% weight)
      if (ndvi !== null && ndvi !== undefined) {
        let ndviStress = 0;
        if (ndvi >= 0.6) {
          ndviStress = 0.2 + (1 - ndvi) * 0.3; // Healthy: 0.2-0.3
        } else if (ndvi >= 0.4) {
          ndviStress = 0.3 + (0.6 - ndvi) * 1.0; // Moderate: 0.3-0.5
        } else if (ndvi >= 0.2) {
          ndviStress = 0.5 + (0.4 - ndvi) * 1.5; // High: 0.5-0.8
        } else {
          ndviStress = 0.7; // Critical
        }
        totalStress += ndviStress * 0.4;
        factorCount++;
      }

      // Temperature-based stress (30% weight)
      // Optimal: 15-25°C, stress increases outside this range
      if (temperature !== null && temperature !== undefined) {
        let tempStress = 0;
        if (temperature >= 15 && temperature <= 25) {
          tempStress = 0.1; // Optimal
        } else if (temperature >= 10 && temperature < 15) {
          tempStress = 0.2 + (15 - temperature) * 0.04; // Cool
        } else if (temperature > 25 && temperature <= 35) {
          tempStress = 0.2 + (temperature - 25) * 0.03; // Warm
        } else if (temperature < 10) {
          tempStress = 0.5 + Math.min((10 - temperature) * 0.05, 0.3); // Cold
        } else {
          tempStress = 0.5 + Math.min((temperature - 35) * 0.04, 0.4); // Hot
        }
        totalStress += tempStress * 0.3;
        factorCount++;
      }

      // Soil moisture-based stress (30% weight)
      // Optimal: 0.2-0.4 m³/m³, stress increases outside
      if (soilMoisture !== null && soilMoisture !== undefined) {
        let moistureStress = 0;
        if (soilMoisture >= 0.2 && soilMoisture <= 0.4) {
          moistureStress = 0.1; // Optimal
        } else if (soilMoisture >= 0.1 && soilMoisture < 0.2) {
          moistureStress = 0.3 + (0.2 - soilMoisture) * 2.0; // Dry
        } else if (soilMoisture > 0.4 && soilMoisture <= 0.6) {
          moistureStress = 0.2 + (soilMoisture - 0.4) * 1.5; // Wet
        } else if (soilMoisture < 0.1) {
          moistureStress = 0.6; // Very dry
        } else {
          moistureStress = 0.5; // Very wet/saturated
        }
        totalStress += moistureStress * 0.3;
        factorCount++;
      }

      // If no factors available, return null
      if (factorCount === 0) return null;

      // Normalize by number of available factors
      const normalizedStress = totalStress / (factorCount * (0.4 + 0.3 + 0.3) / factorCount);
      
      // Clamp to 0-1 range
      return Math.max(0, Math.min(1, normalizedStress));
    };

    const ndviValue = ndviData && ndviData.success ? ndviData.ndvi_statistics.mean : null;
    const temperature = weatherData && weatherData.success && weatherData.data ? weatherData.data.temperature : null;
    const rainfall = weatherData && weatherData.success && weatherData.data ? weatherData.data.rainfall_7day : null;
    const rainfall30 = weatherData && weatherData.success && weatherData.data ? (weatherData.data.rainfall_30day ?? null) : null;
    const soilMoisture = weatherData && weatherData.success && weatherData.data ? weatherData.data.soil_moisture : null;
    
    const stressScore = calculateStressScore(ndviValue, temperature, soilMoisture);

    return {
      ndvi: ndviValue,
      temperature: temperature,
      rainfall: rainfall,
      rainfall30: rainfall30,
      soilMoisture: soilMoisture,
      stressScore: stressScore,
      ndviSource: ndviData && ndviData.success ? 'satellite' : 'unavailable',
      ndviDate: ndviData && ndviData.success ? (ndviData.acquisition_info?.time_range?.[1] || 'recent') : null,
      weatherSource: weatherData && weatherData.success ? 'Open-Meteo API' : 'unavailable'
    };
  };

  const environmentalData = getEnvironmentalData();

  const handleLocationSelect = (location: Location) => {
    console.log('[Explore] Location changed, resetting all layers to default');
    setSelectedLocation(location);
    setSearchText(location.name); // Update search box with selected location
    
    // Reset all layers to default state on location change
    setSatelliteEnabled(true);
    setTerrainEnabled(false);
    setBuildingsEnabled(false);
    setNdviEnabled(false);
    setLandUseEnabled(false);
    
    // Clear any existing layer data
    setNdviData(null);
    setLulcData(null);
  };

  const handleMonitoringZoneClick = (zone: MonitoringZone) => {
    console.log('[Explore] Monitoring zone changed, resetting all layers to default');
    const locationData = {
      name: zone.name,
      latitude: zone.latitude,
      longitude: zone.longitude,
      country: 'India',
      region: 'Karnataka, Coorg'
    };
    setSelectedLocation(locationData);
    setSearchText(zone.name); // Update search box with monitoring zone name
    
    // Reset all layers to default state on location change
    setSatelliteEnabled(true);
    setTerrainEnabled(false);
    setBuildingsEnabled(false);
    setNdviEnabled(false);
    setLandUseEnabled(false);
    
    // Clear any existing layer data
    setNdviData(null);
    setLulcData(null);
  };

  return (
    <div className="bg-intelligence-dark h-[calc(100vh-4rem)] flex flex-col overflow-hidden">
      {/* Top Search Bar */}
      <div className="bg-intelligence-panel border-b border-gray-700 px-4 py-2.5 flex-shrink-0">
        <div className="w-full flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <LocationSearchBar
              onLocationSelect={handleLocationSelect}
              placeholder="Search for a place (e.g., Kolar, Mysuru, Coorg...)"
              value={searchText}
              onChange={setSearchText}
            />
          </div>
          <button
            onClick={resetToCoorg}
            className="px-3 py-2 bg-intelligence-surface hover:bg-gray-700 text-white rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap flex-shrink-0"
            title="Return to Coorg"
          >
            <HomeIcon className="w-4 h-4" />
            <span className="hidden md:inline">Reset View</span>
          </button>
        </div>
      </div>

      {/* Main Content - Three Column Layout */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Panel - Explore Region */}
        <div 
          className={`w-80 max-md:absolute max-md:left-0 max-md:top-0 max-md:bottom-0 max-md:z-30 max-md:w-[85vw] bg-intelligence-panel/95 backdrop-blur-sm border-r border-gray-700 transition-all duration-300 flex-shrink-0 flex flex-col ${
            locationsVisible ? 'translate-x-0' : '-translate-x-80 max-md:-translate-x-full'
          }`}
        >
          {/* Region Header - Fixed */}
          <div className="p-3 border-b border-gray-700 flex-shrink-0">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Navigation className="w-4 h-4 text-geo-accent" />
                Explore Region
              </h2>
              <button
                onClick={() => setLocationsVisible(false)}
                className="p-1 hover:bg-gray-700 rounded text-gray-400 hover:text-white"
              >
                ✕
              </button>
            </div>
            <div className="text-xs text-gray-400">
              Coorg (Kodagu), Karnataka
            </div>
          </div>

          {/* Monitoring Locations - Scrollable if needed */}
          <div className="flex-1 overflow-y-auto p-3">
            <h3 className="text-xs font-semibold text-gray-300 mb-2">
              Monitoring Locations ({MONITORING_ZONES.length})
            </h3>
            <div className="space-y-1.5">
              {MONITORING_ZONES.map((zone, index) => {
                const isSelected = selectedLocation?.name === zone.name;
                return (
                  <button
                    key={index}
                    onClick={() => handleMonitoringZoneClick(zone)}
                    className={`w-full text-left p-2.5 rounded-lg transition-all ${
                      isSelected
                        ? 'bg-geo-accent/20 border border-geo-accent'
                        : 'bg-intelligence-surface hover:bg-gray-700 border border-transparent'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="mt-0.5">
                        <div className={`w-2.5 h-2.5 rounded-full ${isSelected ? 'bg-geo-accent' : 'bg-green-500'}`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-sm text-white mb-0.5">{zone.name}</div>
                        <div className="text-xs text-gray-400">
                          <div>{zone.latitude.toFixed(4)}°N, {zone.longitude.toFixed(4)}°E</div>
                          <div className="mt-0.5">PIN: {zone.pin}</div>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Center - Cesium Map */}
        <div className="flex-1 relative">
          <CesiumGlobe
            selectedLocation={selectedLocation}
            monitoringZones={MONITORING_ZONES}
            onLocationClick={handleMonitoringZoneClick}
            comparisonId={null}
            satelliteEnabled={satelliteEnabled}
            terrainEnabled={terrainEnabled}
            buildingsEnabled={buildingsEnabled}
            ndviEnabled={ndviEnabled}
            ndviData={ndviData}
            ndviLoading={ndviLoading}
            ndviError={ndviError}
            landUseEnabled={landUseEnabled}
            lulcData={lulcData}
            lulcLoading={lulcLoading}
            lulcError={lulcError}
            resetTrigger={resetTrigger}
            onOverlayLoad={() => {}}
            onOverlayError={() => {}}
          />

          {/* Toggle Button for Left Panel */}
          {!locationsVisible && (
            <button
              onClick={() => setLocationsVisible(true)}
              className="absolute left-4 top-4 max-md:top-24 p-3 bg-intelligence-panel/95 hover:bg-gray-700 rounded-lg shadow-lg z-10 transition-colors"
              title="Show Locations Panel"
            >
              <MapPin className="w-5 h-5 text-white" />
            </button>
          )}

          {/* Toggle Button for Right Panel */}
          {!layersVisible && (
            <button
              onClick={() => setLayersVisible(true)}
              className="absolute right-4 top-4 max-md:top-24 p-3 bg-intelligence-panel/95 hover:bg-gray-700 rounded-lg shadow-lg z-10 transition-colors"
              title="Show Layers Panel"
            >
              <Layers className="w-5 h-5 text-white" />
            </button>
          )}
        </div>

        {/* Phone only: big button to get back to the map when a side panel is open */}
        {(layersVisible || locationsVisible) && (
          <button
            onClick={() => { setLayersVisible(false); setLocationsVisible(false); }}
            className="md:hidden fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-6 py-3 rounded-full bg-green-600 text-white font-semibold shadow-xl border border-green-300/40"
          >
            Show map
          </button>
        )}

        {/* Right Panel - Map Layers */}
        <div 
          className={`w-80 max-md:absolute max-md:right-0 max-md:top-0 max-md:bottom-0 max-md:z-30 max-md:w-[85vw] bg-intelligence-panel/95 backdrop-blur-sm border-l border-gray-700 transition-all duration-300 flex-shrink-0 ${
            layersVisible ? 'translate-x-0' : 'translate-x-80 max-md:translate-x-full'
          }`}
        >
          <div className="h-full flex flex-col">
            {/* Layers Header */}
            <div className="p-4 border-b border-gray-700 flex-shrink-0">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Layers className="w-5 h-5 text-geo-accent" />
                  Map Layers
                </h2>
                <button
                  onClick={() => setLayersVisible(false)}
                  className="p-1 hover:bg-gray-700 rounded text-gray-400 hover:text-white"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Layer Controls - Scrollable */}
            <div className="flex-1 overflow-y-auto p-4">
              <div className="space-y-3">
                <LayerControl
                  label="Satellite Imagery"
                  icon="🛰️"
                  enabled={satelliteEnabled}
                  onChange={setSatelliteEnabled}
                  description="High-resolution satellite view"
                />
                
                <LayerControl
                  label="3D Terrain"
                  icon="🏔️"
                  enabled={terrainEnabled}
                  onChange={(v: boolean) => pickLayer('terrain', v)}
                  description="Realistic elevation and terrain"
                />
                
                <LayerControl
                  label="OSM 3D Buildings"
                  icon="🏙️"
                  enabled={buildingsEnabled}
                  onChange={(v: boolean) => pickLayer('buildings', v)}
                  description="Basic building outlines (limited coverage)"
                  badge="Limited"
                />
                
                <LayerControl
                  label="NDVI (Vegetation)"
                  icon="🌱"
                  enabled={ndviEnabled}
                  onChange={(v: boolean) => pickLayer('ndvi', v)}
                  description="Vegetation health analysis"
                />
                
                <LayerControl
                  label="Land Use / Land Cover"
                  icon="🗺️"
                  enabled={landUseEnabled}
                  onChange={(v: boolean) => pickLayer('landUse', v)}
                  description="Forest, agriculture, urban areas"
                />
              </div>

              {/* Legend */}
              <div className="mt-6 bg-intelligence-surface rounded-lg p-3 border border-gray-700">
                <div className="text-sm font-semibold text-white mb-3">Legend</div>
                
                {ndviEnabled && (
                  <div className="mb-4 pb-4 border-b border-gray-700">
                    <div className="text-xs font-semibold text-gray-300 mb-2">NDVI Vegetation Index</div>
                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: 'rgb(5, 150, 105)' }} />
                        <span className="text-gray-300">0.8-1.0: Very Healthy</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: 'rgb(34, 197, 94)' }} />
                        <span className="text-gray-300">0.6-0.8: Healthy</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: 'rgb(163, 230, 53)' }} />
                        <span className="text-gray-300">0.4-0.6: Moderate</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: 'rgb(234, 179, 8)' }} />
                        <span className="text-gray-300">0.2-0.4: Low</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: 'rgb(220, 38, 38)' }} />
                        <span className="text-gray-300">0.0-0.2: Very Low</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: 'rgb(59, 130, 246)' }} />
                        <span className="text-gray-300">&lt;0.0: Water/Snow</span>
                      </div>
                    </div>
                    {ndviLoading && (
                      <div className="mt-2 text-xs text-yellow-400">Loading satellite data...</div>
                    )}
                    {ndviError && (
                      <div className="mt-2 text-xs text-red-400">⚠ {ndviError}</div>
                    )}
                    {ndviData && ndviData.success && ndviData.ndvi_statistics && (
                      <div className="mt-3 rounded-lg bg-black/25 border border-gray-700 p-2.5 text-xs">
                        <div className="text-gray-400 mb-1.5">Values for this area</div>
                        <div className="grid grid-cols-3 gap-2 text-center">
                          {([['Mean', ndviData.ndvi_statistics.mean], ['Min', ndviData.ndvi_statistics.min], ['Max', ndviData.ndvi_statistics.max]] as [string, any][]).map(([k, v]) => (
                            <div key={k}><div className="text-gray-500">{k}</div><div className="text-sm font-semibold text-white">{typeof v === 'number' ? v.toFixed(2) : '--'}</div></div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {landUseEnabled && (
                  <div className="mb-4 pb-4 border-b border-gray-700">
                    <div className="text-xs font-semibold text-gray-300 mb-2">Land Use / Land Cover</div>
                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: '#0066FF' }} />
                        <span className="text-gray-300">Water</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: '#008000' }} />
                        <span className="text-gray-300">Dense Vegetation</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: '#7ED957' }} />
                        <span className="text-gray-300">Moderate Vegetation</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: '#FFFF00' }} />
                        <span className="text-gray-300">Sparse Vegetation</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: '#FF8C00' }} />
                        <span className="text-gray-300">Bare Soil</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: '#FF0033' }} />
                        <span className="text-gray-300">Built-up Area</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-3 rounded" style={{ backgroundColor: '#B000FF' }} />
                        <span className="text-gray-300">Barren Land</span>
                      </div>
                    </div>
                    {lulcLoading && (
                      <div className="mt-2 text-xs text-yellow-400">Loading satellite data (6 bands)... this can take 1–2 minutes the first time</div>
                    )}
                    {lulcError && (
                      <div className="mt-2 text-xs text-red-400">⚠ {lulcError}</div>
                    )}
                    {lulcData && lulcData.success && Array.isArray(lulcData.statistics?.class_distribution) && (
                      <div className="mt-3 rounded-lg bg-black/25 border border-gray-700 p-2.5 text-xs space-y-1.5">
                        <div className="text-gray-400">Values for this area (share of land)</div>
                        {lulcData.statistics.class_distribution.filter((c: any) => c.percentage > 0.05).map((c: any) => (
                          <div key={c.class_id}>
                            <div className="flex justify-between text-gray-200"><span className="flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded" style={{ backgroundColor: c.color }} />{c.name}</span><span className="font-semibold">{c.percentage.toFixed(1)}%</span></div>
                            <div className="h-1 rounded bg-white/10 mt-0.5"><div className="h-full rounded" style={{ width: Math.min(100, c.percentage) + '%', backgroundColor: c.color }} /></div>
                          </div>
                        ))}
                      </div>
                    )}
                    {lulcData && lulcData.success && (
                      <div className="mt-2 text-xs text-green-400">
                        ✓ Classification complete - {lulcData.statistics?.total_valid || 0} pixels analyzed
                      </div>
                    )}
                  </div>
                )}
                
                <div className="space-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full bg-green-500" />
                    <span className="text-gray-300">Active Monitoring Location</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full bg-geo-accent" />
                    <span className="text-gray-300">Selected Location</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full bg-red-500" />
                    <span className="text-gray-300">Search Result</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Environmental Information Panel */}
      <div className="bg-intelligence-panel/95 backdrop-blur-sm border-t border-gray-700 p-2.5 flex-shrink-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-3 max-md:max-h-[45vh] max-md:overflow-y-auto">
          {selectedLocation && (
            <div className="text-sm text-gray-400 flex-shrink-0">
              <span className="font-semibold text-white">{selectedLocation.name}</span>
              {selectedLocation.region && <span className="ml-2">• {selectedLocation.region}</span>}
            </div>
          )}
          
          {/* Environmental Indicators */}
          <div className="flex-1 grid grid-cols-2 md:grid-cols-5 gap-2">
            <EnvironmentalIndicator
              icon="🌱"
              label="NDVI"
              value={
                ndviLoading ? '...' :
                environmentalData.ndvi !== null ? environmentalData.ndvi.toFixed(2) : '--'
              }
              subtitle={
                ndviLoading ? 'Loading...' :
                ndviError ? 'Unavailable' :
                environmentalData.ndvi !== null ? (
                  environmentalData.ndvi >= 0.6 ? 'Healthy' :
                  environmentalData.ndvi >= 0.4 ? 'Moderate' :
                  environmentalData.ndvi >= 0.2 ? 'Low' : 'Very Low'
                ) : 'No Data'
              }
              color={
                ndviLoading ? 'text-gray-400' :
                environmentalData.ndvi !== null && environmentalData.ndvi >= 0.6 ? 'text-green-400' :
                environmentalData.ndvi !== null && environmentalData.ndvi >= 0.4 ? 'text-yellow-400' :
                'text-gray-500'
              }
            />
            <EnvironmentalIndicator
              icon="🌡️"
              label="Temperature"
              value={
                weatherLoading ? '...' :
                environmentalData.temperature !== null ? `${environmentalData.temperature.toFixed(1)}°C` : '--'
              }
              subtitle={
                weatherLoading ? 'Loading...' :
                weatherError ? 'Unavailable' :
                environmentalData.temperature !== null ? (
                  environmentalData.temperature >= 15 && environmentalData.temperature <= 25 ? 'Optimal' :
                  environmentalData.temperature >= 10 && environmentalData.temperature <= 30 ? 'Moderate' :
                  'Stress'
                ) : 'No Data'
              }
              color={
                weatherLoading ? 'text-gray-400' :
                environmentalData.temperature !== null ? (
                  environmentalData.temperature >= 15 && environmentalData.temperature <= 25 ? 'text-green-400' :
                  environmentalData.temperature >= 10 && environmentalData.temperature <= 30 ? 'text-yellow-400' :
                  'text-orange-400'
                ) : 'text-gray-500'
              }
            />
            <EnvironmentalIndicator
              icon="🌧️"
              label="Rainfall"
              value={
                weatherLoading ? '...' :
                environmentalData.rainfall !== null ? `${environmentalData.rainfall.toFixed(1)}mm` : '--'
              }
              subtitle={
                weatherLoading ? 'Loading...' :
                weatherError ? 'Unavailable' :
                environmentalData.rainfall !== null ? (environmentalData.rainfall30 !== null && environmentalData.rainfall30 !== undefined ? `7-day · ${environmentalData.rainfall30.toFixed(0)} mm in 30 days` : '7-day total') : 'No Data'
              }
              color={
                weatherLoading ? 'text-gray-400' :
                environmentalData.rainfall !== null ? 'text-blue-400' : 'text-gray-500'
              }
            />
            <EnvironmentalIndicator
              icon="💧"
              label="Soil Moisture"
              value={
                weatherLoading ? '...' :
                environmentalData.soilMoisture !== null ? `${(environmentalData.soilMoisture * 100).toFixed(0)}%` : '--'
              }
              subtitle={
                weatherLoading ? 'Loading...' :
                weatherError ? 'Unavailable' :
                environmentalData.soilMoisture !== null ? (
                  environmentalData.soilMoisture >= 0.2 && environmentalData.soilMoisture <= 0.4 ? 'Optimal' :
                  environmentalData.soilMoisture < 0.1 ? 'Very Dry' :
                  environmentalData.soilMoisture > 0.6 ? 'Saturated' : 'Moderate'
                ) : 'No Data'
              }
              color={
                weatherLoading ? 'text-gray-400' :
                environmentalData.soilMoisture !== null ? (
                  environmentalData.soilMoisture >= 0.2 && environmentalData.soilMoisture <= 0.4 ? 'text-green-400' :
                  environmentalData.soilMoisture < 0.1 ? 'text-orange-400' :
                  environmentalData.soilMoisture > 0.6 ? 'text-blue-400' : 'text-yellow-400'
                ) : 'text-gray-500'
              }
            />
            <EnvironmentalIndicator
              icon="⚡"
              label="Stress Score"
              value={
                ndviLoading ? '...' :
                environmentalData.stressScore !== null ? environmentalData.stressScore.toFixed(2) : '--'
              }
              subtitle={
                ndviLoading ? 'Loading...' :
                environmentalData.stressScore !== null ? (
                  environmentalData.stressScore < 0.3 ? 'Low' :
                  environmentalData.stressScore < 0.5 ? 'Moderate' :
                  environmentalData.stressScore < 0.7 ? 'High' : 'Critical'
                ) : 'No Data'
              }
              color={
                ndviLoading ? 'text-gray-400' :
                environmentalData.stressScore !== null ? (
                  environmentalData.stressScore < 0.3 ? 'text-green-400' :
                  environmentalData.stressScore < 0.5 ? 'text-yellow-400' :
                  environmentalData.stressScore < 0.7 ? 'text-orange-400' : 'text-red-400'
                ) : 'text-gray-500'
              }
            />
          </div>
          
          {/* View Detailed Analysis Button */}
          {selectedLocation && (
            <button
              onClick={() => {
                navigate('/analyze', { 
                  state: { 
                    location: selectedLocation 
                  } 
                });
              }}
              className="px-4 py-2 bg-geo-accent hover:bg-geo-accent/80 text-white rounded-lg transition-colors flex items-center justify-center gap-2 font-semibold whitespace-nowrap flex-shrink-0 text-sm max-md:w-full"
              title="View detailed environmental analysis"
            >
              <span>View Detailed Analysis</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// Layer Control Component
function LayerControl({
  label,
  icon,
  enabled,
  onChange,
  description,
  badge,
  disabled = false
}: {
  label: string;
  icon: string;
  enabled: boolean;
  onChange: (value: boolean) => void;
  description: string;
  badge?: string;
  disabled?: boolean;
}) {
  return (
    <div className={`bg-intelligence-surface rounded-lg p-3 border ${
      enabled && !disabled ? 'border-geo-accent' : 'border-gray-700'
    } ${disabled ? 'opacity-50' : ''}`}>
      <label className={`flex items-center ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => !disabled && onChange(e.target.checked)}
          disabled={disabled}
          className="sr-only"
        />
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <div className="text-2xl flex-shrink-0">{icon}</div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="text-sm font-semibold text-white break-words">{label}</span>
              {badge && (
                <span className="text-xs px-2 py-0.5 bg-blue-500/20 text-blue-400 rounded flex-shrink-0">
                  {badge}
                </span>
              )}
            </div>
            <div className="text-xs text-gray-400 break-words">{description}</div>
          </div>
          <div className={`w-10 h-5 rounded-full transition-colors flex-shrink-0 ${
            enabled && !disabled ? 'bg-geo-accent' : 'bg-gray-600'
          } relative`}>
            <div className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
              enabled && !disabled ? 'translate-x-5' : 'translate-x-0'
            }`} />
          </div>
        </div>
      </label>
    </div>
  );
}

// Environmental Indicator Component
function EnvironmentalIndicator({
  icon,
  label,
  value,
  subtitle,
  color
}: {
  icon: string;
  label: string;
  value: string;
  subtitle: string;
  color: string;
}) {
  return (
    <div className="bg-intelligence-surface rounded-lg p-2 border border-gray-700">
      <div className="flex items-center gap-1.5 mb-1">
        <span className="text-base">{icon}</span>
        <span className="text-xs text-gray-400 truncate">{label}</span>
      </div>
      <div className={`text-sm font-bold ${color} truncate`}>{value}</div>
      <div className="text-xs text-gray-500 truncate">{subtitle}</div>
    </div>
  );
}

