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
    const response = await this.mlClient.post('/weather/environmental', params, {
      timeout: 35000  // Increased to 35s to accommodate 15s timeout + 1 retry (max 30s backend)
    });
    return response.data;
  }
}

const apiService = new ApiService();
export default apiService;
