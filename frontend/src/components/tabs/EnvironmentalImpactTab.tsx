/**
 * Tab 4: Environmental Impact
 * Temperature, rainfall, soil moisture, NDVI trends, environmental stress
 * Uses Open-Meteo weather API for environmental data
 */

import { useState, useEffect } from 'react';
import { Loader, AlertCircle, Info, Thermometer, Cloud, Droplets, TrendingUp, AlertTriangle } from 'lucide-react';
import apiService from '../../services/api';

interface EnvironmentalImpactTabProps {
  earlierProduct: any | null;
  laterProduct: any | null;
  ndviComparison: any | null;
  landCoverClassifications: {
    earlier: any | null;
    later: any | null;
    loading: boolean;
    error: string | null;
  };
  environmentalData: any | null;
  bbox: { west: number; south: number; east: number; north: number };
  locationName: string;
}

export default function EnvironmentalImpactTab({
  laterProduct,
  ndviComparison,
  landCoverClassifications,
  environmentalData: propEnvironmentalData,
  bbox,
  locationName
}: EnvironmentalImpactTabProps) {
  const [environmentalData, setEnvironmentalData] = useState<any>(propEnvironmentalData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Calculate center point from bbox
  const centerLat = (bbox.north + bbox.south) / 2;
  const centerLon = (bbox.east + bbox.west) / 2;

  // Fetch environmental data
  useEffect(() => {
    const fetchEnvironmentalData = async () => {
      if (environmentalData) return; // Already have data

      setLoading(true);
      setError(null);

      try {
        const result = await apiService.getEnvironmentalData({
          latitude: centerLat,
          longitude: centerLon,
          location_name: locationName
        });

        if (result.success) {
          setEnvironmentalData(result);
        } else {
          throw new Error(result.message || 'Failed to fetch environmental data');
        }
      } catch (err: any) {
        console.error('[EnvironmentalImpact] Failed to fetch data:', err);
        setError(err.message || 'Environmental data unavailable');
      } finally {
        setLoading(false);
      }
    };

    if (!propEnvironmentalData) {
      fetchEnvironmentalData();
    }
  }, [centerLat, centerLon, locationName, propEnvironmentalData, environmentalData]);

  // Calculate environmental stress score
  const calculateEnvironmentalStress = () => {
    if (!ndviComparison) return null;

    const laterNDVI = ndviComparison.later?.statistics?.mean;
    const ndviChange = ndviComparison.later?.statistics?.mean - ndviComparison.earlier?.statistics?.mean;

    if (laterNDVI === undefined || ndviChange === undefined) return null;

    let score = 0;
    let factors: string[] = [];
    let dataAvailable = {
      ndvi: true,
      landCover: false,
      weather: false
    };

    // NDVI-based stress
    if (laterNDVI < 0.2) {
      score += 40;
      factors.push('Very low vegetation density');
    } else if (laterNDVI < 0.4) {
      score += 20;
      factors.push('Low vegetation density');
    }

    // NDVI change-based stress
    if (ndviChange < -0.1) {
      score += 30;
      factors.push('Significant vegetation decline');
    } else if (ndviChange < -0.05) {
      score += 15;
      factors.push('Moderate vegetation decline');
    }

    // Land cover-based stress
    if (landCoverClassifications.earlier && landCoverClassifications.later) {
      dataAvailable.landCover = true;
      const eArea = landCoverClassifications.earlier.statistics?.area_statistics;
      const lArea = landCoverClassifications.later.statistics?.area_statistics;

      if (eArea?.class_areas && lArea?.class_areas) {
        // Forest loss
        const eForest = eArea.class_areas.filter((c: any) => c.class_id === 2 || c.class_id === 3)
          .reduce((sum: number, c: any) => sum + (c.area_hectares || 0), 0);
        const lForest = lArea.class_areas.filter((c: any) => c.class_id === 2 || c.class_id === 3)
          .reduce((sum: number, c: any) => sum + (c.area_hectares || 0), 0);

        if (lForest < eForest - 1) {
          score += 20;
          factors.push(`Forest cover decreased ${(eForest - lForest).toFixed(1)} ha`);
        }

        // Urban expansion
        const eUrban = eArea.class_areas.find((c: any) => c.class_id === 6)?.area_hectares || 0;
        const lUrban = lArea.class_areas.find((c: any) => c.class_id === 6)?.area_hectares || 0;

        if (lUrban > eUrban + 1) {
          score += 10;
          factors.push(`Built-up area increased ${(lUrban - eUrban).toFixed(1)} ha`);
        }
      }
    }

    // Environmental data-based stress
    if (environmentalData?.success && environmentalData?.data) {
      dataAvailable.weather = true;
      const temp = environmentalData.data.temperature;
      const rainfall = environmentalData.data.rainfall_7day;
      const soilMoisture = environmentalData.data.soil_moisture;

      if (temp !== null && temp !== undefined) {
        if (temp > 35) {
          score += 10;
          factors.push(`High temperature (${temp.toFixed(1)}°C)`);
        }
      }

      if (rainfall !== null && rainfall !== undefined) {
        if (rainfall < 10) {
          score += 10;
          factors.push(`Low rainfall (${rainfall.toFixed(1)}mm in 7 days)`);
        }
      }

      if (soilMoisture !== null && soilMoisture !== undefined) {
        if (soilMoisture < 0.1) {
          score += 10;
          factors.push(`Low soil moisture (${(soilMoisture * 100).toFixed(1)}%)`);
        }
      }
    }

    // If we only have NDVI data and nothing else, mark as insufficient
    if (!dataAvailable.landCover && !dataAvailable.weather) {
      return {
        score: 0,
        level: 'Insufficient Data' as any,
        color: 'text-gray-400',
        factors: ['Stress assessment requires weather and land cover data'],
        recommendations: ['Complete land cover classification to enable full environmental assessment'],
        dataAvailable,
        insufficient: true
      };
    }

    // Classification
    let level: 'Low' | 'Moderate' | 'High' | 'Critical';
    let color: string;
    let recommendations: string[];

    if (score >= 70) {
      level = 'Critical';
      color = 'text-red-500';
      recommendations = [
        'Immediate environmental intervention required',
        'Conduct detailed ground survey',
        'Implement soil and water conservation measures',
        'Monitor vegetation recovery closely'
      ];
    } else if (score >= 40) {
      level = 'High';
      color = 'text-orange-500';
      recommendations = [
        'Enhanced monitoring recommended',
        'Consider reforestation initiatives',
        'Assess water availability',
        'Review land use practices'
      ];
    } else if (score >= 20) {
      level = 'Moderate';
      color = 'text-yellow-500';
      recommendations = [
        'Continue regular monitoring',
        'Maintain sustainable practices',
        'Monitor seasonal variations',
        'Document changes over time'
      ];
    } else {
      level = 'Low';
      color = 'text-green-500';
      recommendations = [
        'Environment appears stable',
        'Continue baseline monitoring',
        'Maintain current conservation efforts',
        'Regular NDVI tracking recommended'
      ];
    }

    return { score, level, color, factors, recommendations, dataAvailable, insufficient: false };
  };

  const stressAssessment = calculateEnvironmentalStress();

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 p-6">
        <div className="text-center">
          <Loader className="w-8 h-8 text-green-500 mx-auto mb-3 animate-spin" />
          <p className="text-sm text-white font-medium">Loading environmental data...</p>
        </div>
      </div>
    );
  }

  if (!ndviComparison) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center max-w-md">
          <AlertCircle className="w-12 h-12 text-gray-600 mx-auto mb-3" />
          <p className="text-base text-gray-400 mb-2">No analysis data available</p>
          <p className="text-xs text-gray-500">Run analysis first to view environmental impact</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-3 md:p-6 space-y-4 md:space-y-6">
      {/* Environmental Stress Score */}
      {stressAssessment && (
        <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-4">
            <div className="flex items-center gap-3 min-w-0">
              <AlertTriangle className={`w-8 h-8 ${stressAssessment.color}`} />
              <div>
                <h3 className="text-lg font-bold text-white">Environmental Stress Assessment</h3>
                <p className="text-xs text-gray-400">{locationName}</p>
              </div>
            </div>
            <div className="md:text-right">
              <div className={`text-3xl md:text-4xl font-extrabold ${stressAssessment.color}`}>
                {stressAssessment.level}
              </div>
              <div className="text-xs text-gray-400">Stress Score: {stressAssessment.score}/100</div>
            </div>
          </div>

          {/* Factors */}
          {stressAssessment.factors.length > 0 && (
            <div className="mb-4">
              <div className="text-xs font-semibold text-gray-300 mb-2">Contributing Factors:</div>
              <div className="space-y-1">
                {stressAssessment.factors.map((factor, idx) => (
                  <div key={idx} className="text-xs text-gray-400 flex items-center gap-2">
                    <span className="w-1 h-1 rounded-full bg-gray-500"></span>
                    {factor}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recommendations */}
          <div>
            <div className="text-xs font-semibold text-gray-300 mb-2">Recommendations:</div>
            <div className="space-y-1">
              {stressAssessment.recommendations.map((rec, idx) => (
                <div key={idx} className="text-xs text-blue-400 flex items-center gap-2">
                  <span className="text-blue-500">→</span>
                  {rec}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Weather & Environmental Data */}
      <div className="grid grid-cols-2 gap-6">
        {/* Weather Metrics */}
        <div className="space-y-4">
          <h4 className="text-sm font-semibold text-white">Weather Conditions</h4>

          {environmentalData?.success && environmentalData?.data ? (
            <>
              <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-4">
                <div className="flex items-center gap-3 mb-2">
                  <Thermometer className="w-5 h-5 text-red-500" />
                  <div className="text-xs text-gray-400">Temperature</div>
                </div>
                <div className="text-2xl font-bold text-white">
                  {environmentalData.data.temperature !== null && environmentalData.data.temperature !== undefined
                    ? `${environmentalData.data.temperature.toFixed(1)}°C`
                    : 'Unavailable'}
                </div>
                {environmentalData.data.rainfall_30day !== null && environmentalData.data.rainfall_30day !== undefined && (
                  <div className="text-xs text-gray-400 mt-1">
                    {environmentalData.data.rainfall_30day.toFixed(1)} mm in the last 30 days
                  </div>
                )}
              </div>

              <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-4">
                <div className="flex items-center gap-3 mb-2">
                  <Cloud className="w-5 h-5 text-blue-500" />
                  <div className="text-xs text-gray-400">Rainfall (7-day total)</div>
                </div>
                <div className="text-2xl font-bold text-white">
                  {environmentalData.data.rainfall_7day !== null && environmentalData.data.rainfall_7day !== undefined
                    ? `${environmentalData.data.rainfall_7day.toFixed(1)} mm`
                    : 'Unavailable'}
                </div>
              </div>

              <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-4">
                <div className="flex items-center gap-3 mb-2">
                  <Droplets className="w-5 h-5 text-green-500" />
                  <div className="text-xs text-gray-400">Soil Moisture (0-1cm)</div>
                </div>
                <div className="text-2xl font-bold text-white">
                  {environmentalData.data.soil_moisture !== null && environmentalData.data.soil_moisture !== undefined
                    ? `${environmentalData.data.soil_moisture.toFixed(3)} m³/m³`
                    : 'Unavailable'}
                </div>
              </div>
            </>
          ) : error ? (
            <div className="p-4 bg-amber-900/20 border border-amber-800/50 rounded-lg">
              <AlertCircle className="w-5 h-5 text-amber-400 mb-2" />
              <p className="text-xs text-amber-300 font-semibold">Weather Data Timeout</p>
              <p className="text-xs text-gray-400 mt-2">{error}</p>
              <p className="text-xs text-gray-500 mt-1">Weather data could not be retrieved from Open-Meteo API</p>
            </div>
          ) : (
            <div className="p-4 bg-gray-900/40 border border-gray-800 rounded-lg flex items-center justify-center">
              <Loader className="w-5 h-5 text-gray-500 animate-spin mr-2" />
              <p className="text-xs text-gray-400">Loading weather data...</p>
            </div>
          )}
        </div>

        {/* NDVI Trends */}
        <div className="space-y-4">
          <h4 className="text-sm font-semibold text-white">Vegetation Trends</h4>

          <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-4">
            <div className="flex items-center gap-3 mb-2">
              <TrendingUp className="w-5 h-5 text-green-500" />
              <div className="text-xs text-gray-400">Current NDVI</div>
            </div>
            <div className="text-2xl font-bold text-white">
              {ndviComparison.later?.statistics?.mean?.toFixed(3) || 'N/A'}
            </div>
            <div className="text-xs text-gray-500 mt-1">
              {laterProduct ? new Date(laterProduct.acquisitionDate).toLocaleDateString() : 'N/A'}
            </div>
          </div>

          <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-4">
            <div className="text-xs text-gray-400 mb-2">NDVI Change</div>
            <div className={`text-2xl font-bold ${
              ndviComparison.later?.statistics?.mean - ndviComparison.earlier?.statistics?.mean > 0 ? 'text-green-400' :
              ndviComparison.later?.statistics?.mean - ndviComparison.earlier?.statistics?.mean < 0 ? 'text-red-400' :
              'text-gray-400'
            }`}>
              {((ndviComparison.later?.statistics?.mean || 0) - (ndviComparison.earlier?.statistics?.mean || 0)) > 0 ? '+' : ''}
              {((ndviComparison.later?.statistics?.mean || 0) - (ndviComparison.earlier?.statistics?.mean || 0)).toFixed(3)}
            </div>
          </div>

          {ndviComparison.analysis && (
            <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-4">
              <div className="text-xs text-gray-400 mb-2">Vegetation Status</div>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-red-400">Loss:</span>
                  <span className="text-white font-semibold">
                    {((ndviComparison.analysis.vegetation_loss || 0) * (ndviComparison.analysis.pixel_area_ha ?? 0.01)).toLocaleString(undefined,{maximumFractionDigits:1})} ha ({(((ndviComparison.analysis.vegetation_loss || 0) / Math.max(ndviComparison.analysis.total_pixels || 1, 1)) * 100).toFixed(1)}%)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-green-400">Gain:</span>
                  <span className="text-white font-semibold">
                    {((ndviComparison.analysis.vegetation_gain || 0) * (ndviComparison.analysis.pixel_area_ha ?? 0.01)).toLocaleString(undefined,{maximumFractionDigits:1})} ha ({(((ndviComparison.analysis.vegetation_gain || 0) / Math.max(ndviComparison.analysis.total_pixels || 1, 1)) * 100).toFixed(1)}%)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Stable:</span>
                  <span className="text-white font-semibold">
                    {((ndviComparison.analysis.stable_vegetation || 0) * (ndviComparison.analysis.pixel_area_ha ?? 0.01)).toLocaleString(undefined,{maximumFractionDigits:1})} ha ({(((ndviComparison.analysis.stable_vegetation || 0) / Math.max(ndviComparison.analysis.total_pixels || 1, 1)) * 100).toFixed(1)}%)
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Information Note */}
      <div className="p-4 bg-blue-900/20 border border-blue-800/50 rounded-xl flex items-start gap-3">
        <Info className="w-5 h-5 text-blue-400 flex-shrink-0 mt-0.5" />
        <div className="text-xs text-blue-400 leading-relaxed">
          <strong>Data Sources:</strong> Weather data from Open-Meteo API (temperature, precipitation, soil moisture).
          Vegetation metrics from Sentinel-2 NDVI analysis. Environmental stress score calculated from multiple factors
          including NDVI trends, land cover changes, and weather conditions.
          {!environmentalData?.weather && (
            <div className="mt-2 text-amber-300">
              <strong>Note:</strong> Weather data unavailable. Stress assessment based on vegetation indices only.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
