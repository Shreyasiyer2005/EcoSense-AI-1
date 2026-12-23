import axios, { AxiosInstance } from 'axios';
import { mlBase, backendBase } from './baseUrls';

const BACKEND_URL = backendBase();
const ML_SERVICE_URL = mlBase();

import { AssistantQuery, AssistantResponse } from '../types/assistant';

class ApiService {
  private backendClient: AxiosInstance;
  private mlClient: AxiosInstance;

  constructor() {
    this.backendClient = axios.create({
      baseURL: BACKEND_URL,
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json'
      }
    });

    this.mlClient = axios.create({
      baseURL: ML_SERVICE_URL,
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json'
      }
    });
  }

  async checkBackendHealth() {
    const response = await this.backendClient.get('/health');
    return response.data;
  }

  async checkMLServiceHealth() {
    const response = await this.mlClient.get('/health');
    return response.data;
  }

  // Location API methods
  async resolveLocation(type: string, value: any, country: string = 'IN') {
    const response = await this.backendClient.post('/api/v1/locations/resolve', {
      type,
      value,
      country
    });
    return response.data;
  }

  async validateCoordinates(lat: number, lon: number) {
    const response = await this.backendClient.get('/api/v1/locations/validate/coordinates', {
      params: { lat, lon }
    });
    return response.data;
  }

  async getLocationSuggestions(query: string, country: string = 'IN') {
    const response = await this.backendClient.get('/api/v1/locations/suggestions', {
      params: { q: query, country }
    });
    return response.data;
  }

  // Phase 2 and beyond: Add analysis and other API methods here

  // Phase 3: Satellite Data API
  async getSatelliteStatus() {
    const response = await this.backendClient.get('/api/v1/satellite/status');
    return response.data;
  }

  async searchSatelliteProducts(
    latitude: number,
    longitude: number,
    options?: {
      startDate?: string;
      endDate?: string;
      maxCloudCover?: number;
      limit?: number;
      aoi?: number[];   // exact area [west, south, east, north]
    }
  ) {
    // Use ml-service for satellite search (consolidated architecture)
    const response = await this.mlClient.post('/satellite/search', {
      latitude,
      longitude,
      ...options
    }, {
      timeout: 70000 // satellite search (server retries once after 25 s)
    });
    return response.data;
  }

  async getTrendPoint(params: {
    latitude: number; longitude: number; year: number; month: number;
    bbox?: { west: number; south: number; east: number; north: number };
  }) {
    const response = await this.mlClient.post('/trend/point', params, { timeout: 100000 });
    return response.data;
  }

  async getSatelliteProduct(productId: string) {
    const response = await this.backendClient.get(`/api/v1/satellite/product/${productId}`);
    return response.data;
  }

  // Phase 4: NDVI Analysis API
  async analyzeNDVI(request: {
    productId: string;
    acquisitionDate: string;
    bbox: { west: number; south: number; east: number; north: number };
    locationName?: string;
  }) {
    const response = await this.backendClient.post('/api/v1/ndvi/analyze', request, {
      timeout: 120000 // 2 minutes for analysis
    });
    return response.data;
  }

  async getNDVIStatus(analysisId: string) {
    const response = await this.backendClient.get(`/api/v1/ndvi/status/${analysisId}`);
    return response.data;
  }

  async getNDVIResult(analysisId: string) {
    const response = await this.backendClient.get(`/api/v1/ndvi/result/${analysisId}`);
    return response.data;
  }

  async deleteNDVIAnalysis(analysisId: string) {
    const response = await this.backendClient.delete(`/api/v1/ndvi/${analysisId}`);
    return response.data;
  }

  // Phase 6: Historical NDVI Comparison API (Product-based)
  async compareNDVI(request: {
    earlierProductId: string;
    earlierAcquisitionDate: string;
    laterProductId: string;
    laterAcquisitionDate: string;
    bbox: { west: number; south: number; east: number; north: number };
    locationName?: string;
    resolution?: number;
  }) {
    // Use ml-service for NDVI comparison with product IDs
    const response = await this.mlClient.post('/ndvi/compare-products', request, {
      timeout: 90000 // 90 seconds for NDVI comparison - Phase 2 measured 20-90s typical
    });
    return response.data;
  }

  async getComparisonStatus(comparisonId: string) {
    const response = await this.mlClient.get(`/ndvi/status/${comparisonId}`, { timeout: 30000 });
    return response.data;
  }

  async getComparisonResult(comparisonId: string) {
    const response = await this.mlClient.get(`/ndvi/result/${comparisonId}`);
    return response.data;
  }

  // Phase 7: AI Assistant API
  async queryAssistant(query: AssistantQuery): Promise<AssistantResponse> {
    const response = await this.backendClient.post('/api/v1/assistant/query', query, {
      timeout: 120000 // 2 minutes for Ollama responses
    });
    return response.data;
  }

  async getAssistantCapabilities() {
    const response = await this.backendClient.get('/api/v1/assistant/capabilities');
    return response.data;
  }

  /**
   * Land Cover Classification
   */
  async classifyLandCover(params: {
    productId: string;
    acquisitionDate: string;
    bbox: { west: number; south: number; east: number; north: number };
    resolution?: number;
  }) {
    // Call ml-service directly (via proxy) - no credentials needed
    const response = await this.mlClient.post('/land-cover/classify-product', params, {
      timeout: 180000 // 180 seconds (3 minutes) for classification - Phase 2 measured 55-162s typical
    });
    return response.data;
  }

  /**
   * Location-based NDVI Calculation
   */
  async calculateLocationNDVI(params: {
    latitude: number;
    longitude: number;
    location_name?: string;
    buffer_km?: number;
    days_back?: number;
    max_cloud_coverage?: number;
    image_size?: number;
  }) {
    const response = await this.mlClient.post('/ndvi-location/calculate', params, {
      timeout: 120000 // 2 minutes for NDVI calculation
    });
    return response.data;
  }

  /**
   * Get NDVI Overlay Image
   */
  getNDVIOverlayUrl(cacheKey: string): string {
    return `${ML_SERVICE_URL}/ndvi-location/overlay/${cacheKey}`;
  }

  /**
   * Location-based LULC Classification
   */
  async calculateLocationLULC(params: {
    latitude: number;
    longitude: number;
    location_name?: string;
    buffer_km?: number;
    days_back?: number;
    max_cloud_coverage?: number;
    image_size?: number;
  }) {
    const response = await this.mlClient.post('/lulc-location/calculate', params, {
      timeout: 150000 // 2.5 minutes for LULC classification (6 bands take longer)
    });
    return response.data;
  }

  /**
   * Get LULC Overlay Image
   */
  getLULCOverlayUrl(cacheKey: string): string {
    return `${ML_SERVICE_URL}/lulc-location/overlay/${cacheKey}`;
  }

  /**
   * Get Environmental Weather Data (Temperature, Rainfall, Soil Moisture)
   * Timeout increased to 35s to accommodate Open-Meteo API with retry logic
   */
  async getEnvironmentalData(params: {
    latitude: number;
    longitude: number;
    location_name?: string;
  }) {
    // 1) ask our server; 2) if that fails (sleeping / shared-IP limit), ask Open-Meteo directly from the browser
    try {
      const response = await this.mlClient.post('/weather/environmental', params, { timeout: 20000 });
      if (response.data?.success) return response.data;
    } catch { /* fall through to direct request */ }
    return this.directWeather(params);
  }

  /** Same real Open-Meteo data, fetched straight from the browser (free, no key, CORS allowed). */
  private async directWeather(params: { latitude: number; longitude: number; location_name?: string }) {
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + params.latitude + '&longitude=' + params.longitude +
      '&current=temperature_2m,precipitation,soil_moisture_0_to_1cm&hourly=precipitation&past_days=30&forecast_days=1&timezone=auto';
    const r = await axios.get(url, { timeout: 20000 });
    const d = r.data || {};
    const cur = d.current || {};
    const clean: number[] = ((d.hourly && d.hourly.precipitation) || []).map((x: number | null) => (x == null ? 0 : x));
    if (cur.temperature_2m == null && clean.length === 0) {
      return { success: false, message: 'Weather data unavailable' };
    }
    return {
      success: true,
      location: { name: params.location_name || '', latitude: params.latitude, longitude: params.longitude },
      data: {
        temperature: cur.temperature_2m ?? null,
        temperature_unit: '°C',
        rainfall_7day: clean.slice(-(7 * 24)).reduce((a, b) => a + b, 0),
        rainfall_30day: clean.reduce((a, b) => a + b, 0),
        rainfall_unit: 'mm',
        rainfall_period: '7-day accumulation',
        soil_moisture: cur.soil_moisture_0_to_1cm ?? null,
        soil_moisture_unit: 'm³/m³',
        soil_moisture_depth: '0-1 cm'
      },
      timestamp: cur.time || new Date().toISOString(),
      data_source: 'Open-Meteo API (direct)',
      message: 'Environmental data retrieved'
    };
  }
}

const apiService = new ApiService();
export default apiService;
