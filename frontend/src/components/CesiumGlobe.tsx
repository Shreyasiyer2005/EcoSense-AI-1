/**
 * CesiumGlobe Component
 * Phase 8B.1: Interactive 3D Earth visualization using CesiumJS
 *
 * Features:
 * - Interactive 3D globe
 * - Smooth camera navigation
 * - Location markers
 * - User-configured Cesium Ion token (environment variable)
 * - Graceful fallback for imagery/terrain authentication failures
 * - Safe error handling to prevent blank screen
 */

import { mlBase } from '../services/baseUrls';
import { useEffect, useRef, useState, useLayoutEffect } from 'react';

// Configure Cesium Ion token from environment variable
const CESIUM_ION_TOKEN = import.meta.env.VITE_CESIUM_ION_TOKEN?.trim();

interface MonitoringZone {
  name: string;
  latitude: number;
  longitude: number;
  pin: string;
}

interface CesiumGlobeProps {
  selectedLocation?: {
    name: string;
    latitude: number;
    longitude: number;
  } | null;
  monitoringZones?: MonitoringZone[];
  onLocationClick?: (zone: MonitoringZone) => void;
  comparisonId?: string | null;
  satelliteEnabled?: boolean;
  terrainEnabled?: boolean;
  buildingsEnabled?: boolean;
  ndviEnabled?: boolean;
  ndviData?: any;
  ndviLoading?: boolean;
  ndviError?: string | null;
  landUseEnabled?: boolean;
  lulcData?: any;
  lulcLoading?: boolean;
  lulcError?: string | null;
  resetTrigger?: number;
  onOverlayLoad?: (loaded: boolean) => void;
  onOverlayError?: (error: string) => void;
}

export function CesiumGlobe({
  selectedLocation,
  monitoringZones = [],
  onLocationClick,
  comparisonId = null,
  satelliteEnabled = true,
  terrainEnabled = true,
  buildingsEnabled = false,
  ndviEnabled = false,
  ndviData = null,
  ndviLoading: _ndviLoading = false,
  ndviError: _ndviError = null,
  landUseEnabled = false,
  lulcData = null,
  lulcLoading: _lulcLoading = false,
  lulcError: _lulcError = null,
  resetTrigger = 0,
  onOverlayLoad,
  onOverlayError
}: CesiumGlobeProps) {
  const viewerRef = useRef<any>(null);
  const [terrainReady, setTerrainReady] = useState(false);
  const [imageryReady, setImageryReady] = useState(false);
  const [terrainError, setTerrainError] = useState<string | null>(null);
  const [imageryError, setImageryError] = useState<string | null>(null);
  const [cesiumLoaded, setCesiumLoaded] = useState(false);
  const [cesiumError, setCesiumError] = useState<string | null>(null);
  const [viewerReady, setViewerReady] = useState(false);
  const initializedViewerRef = useRef<any>(null);
  const initialCameraSetRef = useRef<boolean>(false);
  // Never leave the 'Loading imagery and terrain' box on screen for more than 6 seconds
  const [loadingOverlayExpired, setLoadingOverlayExpired] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLoadingOverlayExpired(true), 6000);
    return () => clearTimeout(t);
  }, []);

  // Layer management refs
  const worldTerrainProviderRef = useRef<any>(null);
  const flatTerrainProviderRef = useRef<any>(null);
  const osmBuildingsRef = useRef<any>(null);

  // Phase 8D.5: NDVI overlay state
  const [overlayLayer, setOverlayLayer] = useState<any>(null);
  const [_, setOverlayLoading] = useState(false);
  const overlayBlobUrlRef = useRef<string | null>(null);

  // Land Use / Land Cover overlay state
  const [lulcLayer, setLulcLayer] = useState<any>(null);
  const lulcLabelsRef = useRef<any[]>([]);
  const lulcHoverHandlerRef = useRef<any>(null);
  // const [lulcLoading, setLulcLoading] = useState(false);  // Reserved for future use
  // const lulcBlobUrlRef = useRef<string | null>(null);  // Reserved for future use

  // Cesium modules refs
  const cesiumRef = useRef<any>(null);
  const resiumRef = useRef<any>(null);

  // Load Cesium dynamically
  useEffect(() => {
    let mounted = true;

    const loadCesium = async () => {
      try {
        console.log('[CesiumGlobe] Loading Cesium modules...');
        
        const [resium, cesium] = await Promise.all([
          import('resium'),
          import('cesium')
        ]);

        if (!mounted) return;

        cesiumRef.current = cesium;
        resiumRef.current = resium;

        // Configure Ion token
        if (CESIUM_ION_TOKEN && CESIUM_ION_TOKEN !== 'YOUR_TOKEN_HERE') {
          cesium.Ion.defaultAccessToken = CESIUM_ION_TOKEN;
          console.log('[CesiumGlobe] Using user-configured Cesium Ion token');
        } else {
          console.warn('[CesiumGlobe] No valid Cesium Ion token configured.');
        }

        setCesiumLoaded(true);
        console.log('[CesiumGlobe] Cesium modules loaded successfully');
      } catch (error: any) {
        console.error('[CesiumGlobe] Failed to load Cesium:', error);
        if (mounted) {
          setCesiumError(error.message || 'Failed to load 3D globe library');
        }
      }
    };

    loadCesium();

    return () => {
      mounted = false;
    };
  }, []);

  /**
   * Load NDVI change overlay from backend
   * Phase 8D.5: Fetch PNG overlay and display on globe
   */
  const loadOverlay = async (analysisId: string) => {
    const viewer = viewerRef.current;
    if (!viewer || !cesiumRef.current) return;

    const { Rectangle, SingleTileImageryProvider } = cesiumRef.current;

    // Remove existing overlay first
    removeOverlay();

    setOverlayLoading(true);
    console.log(`[CesiumGlobe] Loading NDVI overlay for ${analysisId}`);

    try {
      // Fetch PNG overlay from backend
      const response = await fetch(`/api/v1/ndvi/overlay/${analysisId}/png`);

      if (!response.ok) {
        if (response.status === 404) {
          throw new Error('Overlay not available for this comparison');
        }
        throw new Error(`Failed to fetch overlay: ${response.status}`);
      }

      // Extract geographic bounds from response headers
      const westStr = response.headers.get('X-Overlay-West');
      const southStr = response.headers.get('X-Overlay-South');
      const eastStr = response.headers.get('X-Overlay-East');
      const northStr = response.headers.get('X-Overlay-North');

      if (!westStr || !southStr || !eastStr || !northStr) {
        throw new Error('Geographic bounds not found in response headers');
      }

      const west = parseFloat(westStr);
      const south = parseFloat(southStr);
      const east = parseFloat(eastStr);
      const north = parseFloat(northStr);

      // Validate bounds
      if (isNaN(west) || isNaN(south) || isNaN(east) || isNaN(north)) {
        throw new Error('Invalid geographic bounds');
      }

      if (west >= east || south >= north) {
        throw new Error('Invalid bounding box coordinates');
      }

      console.log(`[CesiumGlobe] Overlay bounds: west=${west}, south=${south}, east=${east}, north=${north}`);

      // Get PNG as blob
      const blob = await response.blob();

      // Convert blob to data URL (base64) for better Cesium compatibility
      const reader = new FileReader();
      const imageUrl = await new Promise<string>((resolve, reject) => {
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      overlayBlobUrlRef.current = imageUrl;

      // Create rectangle from bounds
      const rectangle = Rectangle.fromDegrees(west, south, east, north);

      // Create SingleTileImageryProvider
      const provider = new SingleTileImageryProvider({
        url: imageUrl,
        rectangle: rectangle,
        tileWidth: 256,
        tileHeight: 256
      });

      // Add imagery provider to the globe
      const layer = viewer.imageryLayers.addImageryProvider(provider);
      layer.alpha = 1.0;
      layer.show = ndviEnabled;

      setOverlayLayer(layer);
      setOverlayLoading(false);

      console.log(`[CesiumGlobe] NDVI overlay loaded successfully`);

      // Fly camera to overlay bounds for visibility
      viewer.camera.flyTo({
        destination: rectangle,
        duration: 2
      });

      if (onOverlayLoad) {
        onOverlayLoad(true);
      }

    } catch (error: any) {
      console.error('[CesiumGlobe] Failed to load overlay:', error);
      setOverlayLoading(false);

      if (onOverlayError) {
        onOverlayError(error.message || 'Failed to load overlay');
      }

      overlayBlobUrlRef.current = null;
    }
  };

  /**
   * Remove NDVI overlay from globe
   * Phase 8D.5: Clean up imagery layer and blob URL
   */
  const removeOverlay = () => {
    const viewer = viewerRef.current;

    if (overlayLayer && viewer) {
      viewer.imageryLayers.remove(overlayLayer);
      console.log('[CesiumGlobe] NDVI overlay removed');
    }

    overlayBlobUrlRef.current = null;
    setOverlayLayer(null);

    if (onOverlayLoad) {
      onOverlayLoad(false);
    }
  };

  /**
   * Load NDVI overlay from location-based calculation
   * Phase 2: Real NDVI integration
   */
  const loadNDVILocationOverlay = async (ndviResult: any) => {
    const viewer = viewerRef.current;
    if (!viewer || !cesiumRef.current) {
      console.log('[CesiumGlobe] Cannot load NDVI overlay: viewer not ready');
      return;
    }

    const { Rectangle, SingleTileImageryProvider } = cesiumRef.current;

    // Remove existing overlay first
    removeOverlay();

    setOverlayLoading(true);
    console.log(`[CesiumGlobe] Loading NDVI overlay for ${ndviResult.location.name}`);

    try {
      // Extract overlay URL from result
      const overlayUrl = ndviResult.overlay_url;
      if (!overlayUrl) {
        throw new Error('No overlay URL in NDVI result');
      }

      // Fetch overlay image from ML service
      const ML_SERVICE_URL = mlBase();
      const fullOverlayUrl = `${ML_SERVICE_URL}${overlayUrl}`;
      
      console.log(`[CesiumGlobe] Fetching overlay from: ${fullOverlayUrl}`);
      
      const response = await fetch(fullOverlayUrl);

      if (!response.ok) {
        throw new Error(`Failed to fetch overlay: ${response.status}`);
      }

      // Extract geographic bounds from response headers
      const westStr = response.headers.get('X-Overlay-West');
      const southStr = response.headers.get('X-Overlay-South');
      const eastStr = response.headers.get('X-Overlay-East');
      const northStr = response.headers.get('X-Overlay-North');

      if (!westStr || !southStr || !eastStr || !northStr) {
        // Fall back to bounds in result if headers missing
        const bounds = ndviResult.overlay_bounds;
        if (!bounds) {
          throw new Error('No geographic bounds available');
        }
        
        console.log('[CesiumGlobe] Using bounds from result:', bounds);
        
        const west = bounds.west;
        const south = bounds.south;
        const east = bounds.east;
        const north = bounds.north;

        const blob = await response.blob();
        const imageUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        
        overlayBlobUrlRef.current = imageUrl;

        const rectangle = Rectangle.fromDegrees(west, south, east, north);
        const provider = new SingleTileImageryProvider({
          url: imageUrl,
          rectangle: rectangle,
          tileWidth: 256,
          tileHeight: 256
        });

        const layer = viewer.imageryLayers.addImageryProvider(provider);
        layer.alpha = 0.7; // Semi-transparent overlay
        layer.show = ndviEnabled;

        setOverlayLayer(layer);
        setOverlayLoading(false);

        console.log(`[CesiumGlobe] NDVI overlay loaded successfully for ${ndviResult.location.name}`);

        // Fly camera to overlay bounds
        viewer.camera.flyTo({
          destination: rectangle,
          duration: 2
        });

        if (onOverlayLoad) {
          onOverlayLoad(true);
        }
        
        return;
      }

      const west = parseFloat(westStr);
      const south = parseFloat(southStr);
      const east = parseFloat(eastStr);
      const north = parseFloat(northStr);

      if (isNaN(west) || isNaN(south) || isNaN(east) || isNaN(north)) {
        throw new Error('Invalid geographic bounds');
      }

      console.log(`[CesiumGlobe] Overlay bounds: [${west}, ${south}, ${east}, ${north}]`);

      const blob = await response.blob();
      const reader = new FileReader();
      const imageUrl = await new Promise<string>((resolve, reject) => {
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      overlayBlobUrlRef.current = imageUrl;

      const rectangle = Rectangle.fromDegrees(west, south, east, north);
      const provider = new SingleTileImageryProvider({
        url: imageUrl,
        rectangle: rectangle,
        tileWidth: 256,
        tileHeight: 256
      });

      const layer = viewer.imageryLayers.addImageryProvider(provider);
      layer.alpha = 0.7; // Semi-transparent for better base map visibility
      layer.show = ndviEnabled;

      setOverlayLayer(layer);
      setOverlayLoading(false);

      console.log(`[CesiumGlobe] NDVI overlay loaded successfully`);

      // Fly camera to overlay bounds
      viewer.camera.flyTo({
        destination: rectangle,
        duration: 2
      });

      if (onOverlayLoad) {
        onOverlayLoad(true);
      }

    } catch (error: any) {
      console.error('[CesiumGlobe] Failed to load NDVI overlay:', error);
      setOverlayLoading(false);

      if (onOverlayError) {
        onOverlayError(error.message || 'Failed to load NDVI overlay');
      }

      overlayBlobUrlRef.current = null;
    }
  };

  /**
   * Load LULC overlay from location-based classification
   */
  const loadLULCOverlay = async (lulcResult: any) => {
    console.log('[CesiumGlobe] 📍 loadLULCOverlay called');
    
    const viewer = viewerRef.current;
    if (!viewer || !cesiumRef.current) {
      console.error('[CesiumGlobe] ❌ Cannot load LULC overlay: viewer not ready');
      return;
    }

    console.log('[CesiumGlobe] Viewer and Cesium ready, proceeding with overlay load');

    const { Rectangle, SingleTileImageryProvider } = cesiumRef.current;

    // Remove existing LULC overlay first
    if (lulcLayer) {
      console.log('[CesiumGlobe] Removing existing LULC layer');
      viewer.imageryLayers.remove(lulcLayer);
      setLulcLayer(null);
    }

    console.log(`[CesiumGlobe] Loading LULC overlay for ${lulcResult.location.name}`);

    try {
      // Extract overlay URL from result
      const overlayUrl = lulcResult.overlay_url;
      if (!overlayUrl) {
        throw new Error('No overlay URL in LULC result');
      }

      console.log('[CesiumGlobe] Overlay URL from result:', overlayUrl);

      // Fetch overlay image from ML service
      const ML_SERVICE_URL = mlBase();
      const fullOverlayUrl = `${ML_SERVICE_URL}${overlayUrl}`;
      
      console.log(`[CesiumGlobe] 🌐 Fetching LULC overlay from: ${fullOverlayUrl}`);
      
      const response = await fetch(fullOverlayUrl);

      console.log('[CesiumGlobe] Fetch response:', {
        ok: response.ok,
        status: response.status,
        statusText: response.statusText,
        contentType: response.headers.get('content-type')
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch LULC overlay: ${response.status} ${response.statusText}`);
      }

      // Extract geographic bounds
      const bounds = lulcResult.overlay_bounds;
      if (!bounds || !bounds.west || !bounds.south || !bounds.east || !bounds.north) {
        throw new Error('No valid bounding box in LULC result');
      }
      
      const { west, south, east, north } = bounds;
      console.log('[CesiumGlobe] LULC overlay bounds:', { west, south, east, north });

      const blob = await response.blob();
      console.log('[CesiumGlobe] Blob created, size:', blob.size, 'bytes, type:', blob.type);
      
      const imageUrl = URL.createObjectURL(blob);
      console.log('[CesiumGlobe] Object URL created:', imageUrl);

      const rectangle = Rectangle.fromDegrees(west, south, east, north);
      console.log('[CesiumGlobe] Cesium Rectangle created');

      const provider = new SingleTileImageryProvider({
        url: imageUrl,
        rectangle: rectangle,
        tileWidth: 256,
        tileHeight: 256
      });
      console.log('[CesiumGlobe] SingleTileImageryProvider created');

      const layer = viewer.imageryLayers.addImageryProvider(provider);
      console.log('[CesiumGlobe] Layer added to viewer, index:', viewer.imageryLayers.indexOf(layer));
      
      layer.alpha = 0.85; // High opacity for clear class visibility
      layer.show = landUseEnabled;
      console.log('[CesiumGlobe] Layer alpha set to 0.85, show:', layer.show);

      setLulcLayer(layer);

      console.log(`[CesiumGlobe] ✅ LULC overlay loaded successfully for ${lulcResult.location.name}`);

      // Fly camera to overlay bounds
      console.log('[CesiumGlobe] Flying camera to overlay bounds');
      viewer.camera.flyTo({
        destination: rectangle,
        duration: 2
      });

      if (onOverlayLoad) {
        onOverlayLoad(true);
      }

    } catch (error: any) {
      console.error('[CesiumGlobe] ❌ Failed to load LULC overlay:', error);
      console.error('[CesiumGlobe] Error stack:', error.stack);

      if (onOverlayError) {
        onOverlayError(error.message || 'Failed to load LULC overlay');
      }
    }
  };

  /**
   * Create LULC labels for large regions on the map
   */
  const createLULCLabels = (lulcResult: any) => {
    console.log('[CesiumGlobe] 🏷️ Creating LULC labels');
    
    const viewer = viewerRef.current;
    if (!viewer || !cesiumRef.current || !lulcResult.classes || !lulcResult.statistics) {
      console.error('[CesiumGlobe] ❌ Cannot create LULC labels: missing data or viewer');
      return;
    }

    // Remove existing labels
    lulcLabelsRef.current.forEach(entity => {
      if (!viewer.isDestroyed()) {
        viewer.entities.remove(entity);
      }
    });
    lulcLabelsRef.current = [];

    const { Cartesian3, Color } = cesiumRef.current;
    const bounds = lulcResult.overlay_bounds;
    const classDistribution = lulcResult.statistics.class_distribution || [];

    // Filter classes that have significant coverage (>5% of area)
    const significantClasses = classDistribution.filter((cls: any) => cls.percentage > 5);
    
    console.log(`[CesiumGlobe] Found ${significantClasses.length} significant LULC classes (>5% coverage)`);

    significantClasses.forEach((cls: any) => {
      const classInfo = lulcResult.classes[cls.class_id];
      if (!classInfo) return;

      // Calculate label position (randomized within bounds to avoid overlap)
      const centerLat = (bounds.north + bounds.south) / 2;
      const centerLon = (bounds.east + bounds.west) / 2;
      const latRange = (bounds.north - bounds.south) * 0.3;
      const lonRange = (bounds.east - bounds.west) * 0.3;
      
      const labelLat = centerLat + (Math.random() - 0.5) * latRange;
      const labelLon = centerLon + (Math.random() - 0.5) * lonRange;

      const position = Cartesian3.fromDegrees(labelLon, labelLat, 1000); // 1km above ground

      // Create label entity with improved readability
      // Using two separate labels for category name (white) and percentage (cyan)
      
      // Category name label (top line)
      const nameLabel = viewer.entities.add({
        position: position,
        label: {
          text: classInfo.name,
          font: 'bold 16px sans-serif',  // Increased size, bold font
          fillColor: Color.WHITE,  // Bright white
          outlineColor: Color.BLACK,
          outlineWidth: 3,  // Increased outline for better readability
          style: 0, // FILL_AND_OUTLINE
          verticalOrigin: 2, // BOTTOM - position above center
          horizontalOrigin: 0, // CENTER
          pixelOffset: new (cesiumRef.current.Cartesian2)(0, -8), // 8px above center
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          backgroundColor: Color.BLACK.withAlpha(0.75),  // Dark semi-transparent background
          backgroundPadding: new (cesiumRef.current.Cartesian2)(8, 4),
          showBackground: true,
          scaleByDistance: new (cesiumRef.current.NearFarScalar)(1000, 1.0, 50000, 0.6)  // Scale when zooming out
        }
      });

      // Percentage label (bottom line)
      const percentLabel = viewer.entities.add({
        position: position,
        label: {
          text: `${cls.percentage.toFixed(1)}%`,
          font: 'bold 18px sans-serif',  // Larger size for percentage, bold
          fillColor: Color.fromCssColorString('#00E5FF'),  // Bright cyan
          outlineColor: Color.BLACK,
          outlineWidth: 3,  // Increased outline
          style: 0, // FILL_AND_OUTLINE
          verticalOrigin: 0, // TOP - position below center
          horizontalOrigin: 0, // CENTER
          pixelOffset: new (cesiumRef.current.Cartesian2)(0, 8), // 8px below center
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          backgroundColor: Color.BLACK.withAlpha(0.75),  // Dark semi-transparent background
          backgroundPadding: new (cesiumRef.current.Cartesian2)(8, 4),
          showBackground: true,
          scaleByDistance: new (cesiumRef.current.NearFarScalar)(1000, 1.0, 50000, 0.6)  // Scale when zooming out
        }
      });

      lulcLabelsRef.current.push(nameLabel);
      lulcLabelsRef.current.push(percentLabel);
    });

    console.log(`[CesiumGlobe] ✅ Created ${lulcLabelsRef.current.length} LULC labels`);
  };

  /**
   * Setup hover handler for LULC classification info
   */
  const setupLULCHoverHandler = (lulcResult: any) => {
    console.log('[CesiumGlobe] 🖱️ Setting up LULC hover handler');
    
    const viewer = viewerRef.current;
    if (!viewer || !cesiumRef.current) {
      console.error('[CesiumGlobe] ❌ Cannot setup LULC hover: viewer not ready');
      return;
    }

    // Remove existing hover handler
    if (lulcHoverHandlerRef.current) {
      lulcHoverHandlerRef.current.destroy();
      lulcHoverHandlerRef.current = null;
    }

    const { ScreenSpaceEventHandler, ScreenSpaceEventType, Cartographic, Math: CesiumMath } = cesiumRef.current;
    const handler = new ScreenSpaceEventHandler(viewer.scene.canvas);
    
    const bounds = lulcResult.overlay_bounds;
    const classification = lulcResult.classification; // 2D array of class IDs
    const classes = lulcResult.classes;
    
    // Create hover info element
    let hoverDiv = document.getElementById('lulc-hover-info');
    if (!hoverDiv) {
      hoverDiv = document.createElement('div');
      hoverDiv.id = 'lulc-hover-info';
      hoverDiv.style.cssText = `
        position: absolute;
        background: rgba(0, 0, 0, 0.8);
        color: white;
        padding: 8px 12px;
        border-radius: 4px;
        font-size: 12px;
        pointer-events: none;
        z-index: 1000;
        display: none;
        box-shadow: 0 2px 8px rgba(0,0,0,0.3);
      `;
      document.body.appendChild(hoverDiv);
    }

    handler.setInputAction((movement: any) => {
      const cartesian = viewer.camera.pickEllipsoid(movement.endPosition, viewer.scene.globe.ellipsoid);
      
      if (cartesian && hoverDiv) {
        const cartographic = Cartographic.fromCartesian(cartesian);
        const lat = CesiumMath.toDegrees(cartographic.latitude);
        const lon = CesiumMath.toDegrees(cartographic.longitude);

        // Check if mouse is within LULC bounds
        if (lat >= bounds.south && lat <= bounds.north && lon >= bounds.west && lon <= bounds.east) {
          // Convert geographic coordinates to classification array indices
          const height = classification.length;
          const width = classification[0]?.length || 0;
          
          const latFrac = (lat - bounds.south) / (bounds.north - bounds.south);
          const lonFrac = (lon - bounds.west) / (bounds.east - bounds.west);
          
          const row = Math.floor((1 - latFrac) * height); // Flip Y axis
          const col = Math.floor(lonFrac * width);
          
          if (row >= 0 && row < height && col >= 0 && col < width) {
            const classId = classification[row][col];
            const classInfo = classes[classId];
            
            if (classInfo && classId > 0) { // Skip nodata (class 0)
              hoverDiv.style.display = 'block';
              hoverDiv.style.left = `${movement.endPosition.x + 10}px`;
              hoverDiv.style.top = `${movement.endPosition.y - 30}px`;
              hoverDiv.innerHTML = `
                <div style="display: flex; align-items: center; gap: 8px;">
                  <div style="width: 12px; height: 12px; background: ${classInfo.color}; border-radius: 2px;"></div>
                  <div><strong>${classInfo.name}</strong></div>
                </div>
              `;
            } else {
              hoverDiv.style.display = 'none';
            }
          } else {
            hoverDiv.style.display = 'none';
          }
        } else {
          hoverDiv.style.display = 'none';
        }
      } else if (hoverDiv) {
        hoverDiv.style.display = 'none';
      }
    }, ScreenSpaceEventType.MOUSE_MOVE);

    lulcHoverHandlerRef.current = handler;
    console.log('[CesiumGlobe] ✅ LULC hover handler setup complete');
  };

  /**
   * Remove LULC labels and hover handler
   */
  const removeLULCLabels = () => {
    console.log('[CesiumGlobe] 🗑️ Removing LULC labels and hover handler');
    
    const viewer = viewerRef.current;
    if (viewer && !viewer.isDestroyed()) {
      lulcLabelsRef.current.forEach(entity => {
        viewer.entities.remove(entity);
      });
    }
    lulcLabelsRef.current = [];

    // Remove hover handler
    if (lulcHoverHandlerRef.current) {
      lulcHoverHandlerRef.current.destroy();
      lulcHoverHandlerRef.current = null;
    }

    // Remove hover info element
    const hoverDiv = document.getElementById('lulc-hover-info');
    if (hoverDiv) {
      hoverDiv.style.display = 'none';
    }

    console.log('[CesiumGlobe] ✅ LULC labels and hover handler removed');
  };

  // Initialize viewer with proper imagery and terrain with safety fallback
  useEffect(() => {
    console.log(`[CesiumGlobe] Terrain/imagery init effect - viewerReady: ${viewerReady}, cesiumLoaded: ${cesiumLoaded}, viewer exists: ${!!viewerRef.current}`);
    
    const viewer = viewerRef.current;
    if (!viewer || !cesiumLoaded || !cesiumRef.current || !viewerReady) {
      console.log('[CesiumGlobe] Terrain/imagery init: waiting for viewer/cesium to be ready');
      return;
    }
    if (initializedViewerRef.current === viewer) {
      console.log('[CesiumGlobe] Terrain/imagery init: viewer already initialized');
      return;
    }

    console.log('[CesiumGlobe] Terrain/imagery init: STARTING initialization');
    initializedViewerRef.current = viewer;

    const { createWorldTerrainAsync, IonImageryProvider, EllipsoidTerrainProvider } = cesiumRef.current;
    let isMounted = true;
    let terrainInitialized = false;
    let imageryInitialized = false;

    // Safety timeout only for truly stuck loading (10 seconds)
    const safetyTimeout = setTimeout(() => {
      if (!isMounted) return;
      
      if (!terrainInitialized) {
        console.warn('[CesiumGlobe] ⚠️ Terrain loading timed out after 10s, using flat terrain fallback');
        if (!flatTerrainProviderRef.current) {
          flatTerrainProviderRef.current = new EllipsoidTerrainProvider();
        }
        if (!viewer.isDestroyed()) {
          viewer.scene.terrainProvider = flatTerrainProviderRef.current;
          viewer.scene.requestRender();
        }
        setTerrainReady(true);
        setTerrainError('Terrain loading timeout - using flat terrain');
      }
      
      if (!imageryInitialized) {
        console.warn('[CesiumGlobe] ⚠️ Imagery loading timed out after 10s, using default imagery');
        setImageryReady(true);
        setImageryError('Imagery loading timeout - using default imagery');
      }
    }, 10000);

    const isDefaultTerrain = viewer.scene.terrainProvider instanceof EllipsoidTerrainProvider;

    if (isDefaultTerrain && CESIUM_ION_TOKEN && CESIUM_ION_TOKEN !== 'YOUR_TOKEN_HERE') {
      // Create flat terrain provider as fallback
      flatTerrainProviderRef.current = new EllipsoidTerrainProvider();
      
      createWorldTerrainAsync({ requestWaterMask: true, requestVertexNormals: true })
        .then((provider: any) => {
          if (!isMounted || viewerRef.current !== viewer || terrainInitialized || viewer.isDestroyed()) return;
          console.log('[CesiumGlobe] ✅ World terrain loaded successfully');
          console.log(`[CesiumGlobe] Terrain provider type: ${provider.constructor.name}`);
          console.log(`[CesiumGlobe] Terrain provider details:`, {
            availability: provider.availability ? 'present' : 'missing',
            ready: provider.ready,
            hasHeightmapTerrainData: typeof provider.requestTileGeometry === 'function'
          });
          
          // Store the world terrain provider for toggling
          worldTerrainProviderRef.current = provider;
          
          // Apply it only if terrain is enabled
          if (terrainEnabled) {
            viewer.scene.terrainProvider = provider;
            viewer.scene.verticalExaggeration = buildingsEnabled ? 1.0 : 2.0; // 1.0 with buildings so they stay on the ground
            console.log('[CesiumGlobe] ✅ Applied 3D world terrain with 2.0x exaggeration');
            console.log('[CesiumGlobe] 📊 Scene terrain state:', {
              providerType: viewer.scene.terrainProvider.constructor.name,
              exaggeration: viewer.scene.verticalExaggeration,
              globe: {
                enableLighting: viewer.scene.globe.enableLighting,
                depthTestAgainstTerrain: viewer.scene.globe.depthTestAgainstTerrain,
                show: viewer.scene.globe.show
              }
            });
          } else {
            viewer.scene.terrainProvider = flatTerrainProviderRef.current;
            viewer.scene.verticalExaggeration = 1.0;
            console.log('[CesiumGlobe] Applied flat terrain (3D terrain disabled by user)');
          }
          
          // Enable depth testing against terrain for proper 3D rendering
          viewer.scene.globe.depthTestAgainstTerrain = true;
          
          // Add terrain tile loading logger for debugging
          if (provider.errorEvent) {
            provider.errorEvent.addEventListener((error: any) => {
              console.error('[CesiumGlobe] ❌ Terrain tile loading error:', error);
            });
          }
          
          // Log when terrain tiles are successfully loaded
          if (provider.readyEvent) {
            provider.readyEvent.addEventListener(() => {
              console.log('[CesiumGlobe] 🌍 Terrain provider ready event fired - tiles can now be requested');
            });
          }
          
          viewer.scene.requestRender();
          terrainInitialized = true;
          console.log('[CesiumGlobe] Setting terrainReady(true) - world terrain success');
          setTerrainReady(true);
          setTerrainError(null);
        })
        .catch((error: any) => {
          if (!isMounted || viewerRef.current !== viewer || terrainInitialized || viewer.isDestroyed()) return;
          console.error('[CesiumGlobe] ❌ Terrain loading FAILED:', error);
          console.error('[CesiumGlobe] Error details:', error.message);
          console.error('[CesiumGlobe] Falling back to flat EllipsoidTerrainProvider');
          
          // Store flat terrain provider
          flatTerrainProviderRef.current = new EllipsoidTerrainProvider();
          viewer.scene.terrainProvider = flatTerrainProviderRef.current;
          viewer.scene.verticalExaggeration = 1.0;
          viewer.scene.requestRender();
          
          // Clear worldTerrainProviderRef to indicate terrain is unavailable
          worldTerrainProviderRef.current = null;
          
          setTerrainError(`3D terrain unavailable: ${error.message || 'Unknown error'}. Using flat terrain.`);
          terrainInitialized = true;
          console.log('[CesiumGlobe] Setting terrainReady(true) - using flat terrain fallback after error');
          setTerrainReady(true);
        });

      let imageryLoaded = false;
      const defaultLayer = viewer.imageryLayers.length > 0 ? viewer.imageryLayers.get(0) : null;
      
      console.log('[CesiumGlobe] Loading Ion imagery provider (asset 2)...');
      
      IonImageryProvider.fromAssetId(2, {})
        .then((imageryProvider: any) => {
          if (!isMounted || viewerRef.current !== viewer || viewer.isDestroyed() || imageryLoaded) return;
          imageryLoaded = true;
          imageryInitialized = true;
          
          console.log('[CesiumGlobe] ✅ Ion imagery provider loaded successfully');
          
          // Add new imagery provider
          viewer.imageryLayers.addImageryProvider(imageryProvider);
          
          // Remove default layer after adding new one
          if (defaultLayer && !viewer.isDestroyed() && viewer.imageryLayers.contains(defaultLayer)) {
            viewer.imageryLayers.remove(defaultLayer);
            console.log('[CesiumGlobe] Replaced default imagery with Ion imagery');
          }
          
          setImageryReady(true);
          setImageryError(null);
          viewer.scene.requestRender();
        })
        .catch((error: any) => {
          if (!isMounted || viewerRef.current !== viewer || viewer.isDestroyed()) return;
          imageryInitialized = true;
          console.error('[CesiumGlobe] ❌ Ion imagery provider failed:', error);
          // Keep default layer (don't remove it)
          setImageryReady(true);
          setImageryError(`Imagery loading failed: ${error.message || 'Using default imagery'}`);
        });
    } else {
      console.log('[CesiumGlobe] No Ion token or default terrain already loaded');
      flatTerrainProviderRef.current = new EllipsoidTerrainProvider();
      viewer.scene.terrainProvider = flatTerrainProviderRef.current;
      terrainInitialized = true;
      imageryInitialized = true;
      console.log('[CesiumGlobe] Setting terrainReady(true) - no Ion token path');
      setTerrainReady(true);
      setImageryReady(true); // Mark imagery as ready if no Ion token
    }

    return () => {
      isMounted = false;
      clearTimeout(safetyTimeout);
    };
  }, [viewerReady, cesiumLoaded]);

  // Request render when both terrain and imagery are ready
  useEffect(() => {
    console.log(`[CesiumGlobe] Terrain/Imagery ready check - terrainReady: ${terrainReady}, imageryReady: ${imageryReady}`);
    
    if (terrainReady && imageryReady) {
      const viewer = viewerRef.current;
      if (viewer && !viewer.isDestroyed()) {
        console.log('[CesiumGlobe] Viewer fully ready (terrain + imagery), requesting render');
        
        // Log camera position when terrain/imagery becomes ready
        const camera = viewer.camera;
        const pos = camera.positionCartographic;
        if (pos) {
          const lon = (pos.longitude * 180 / Math.PI).toFixed(4);
          const lat = (pos.latitude * 180 / Math.PI).toFixed(4);
          const alt = (pos.height / 1000).toFixed(2);
          console.log(`[CesiumGlobe] 📍 Camera when terrain/imagery ready: (${lat}°, ${lon}°) at ${alt}km`);
        }
        
        viewer.scene.requestRender();
        // Request additional frame to ensure render completes
        requestAnimationFrame(() => {
          if (viewer && !viewer.isDestroyed()) {
            viewer.scene.requestRender();
          }
        });
      }
    }
  }, [terrainReady, imageryReady]);

  // Load NDVI overlay when ndviData is available and NDVI layer is enabled
  useEffect(() => {
    if (!terrainReady || !viewerReady) {
      console.log('[CesiumGlobe] NDVI effect: Waiting for terrain/viewer');
      return;
    }

    if (ndviEnabled && ndviData && ndviData.success) {
      console.log('[CesiumGlobe] NDVI enabled with data, loading overlay...');
      loadNDVILocationOverlay(ndviData);
    } else if (!ndviEnabled || !ndviData) {
      console.log('[CesiumGlobe] NDVI disabled or no data, removing overlay');
      removeOverlay();
    }
  }, [ndviEnabled, ndviData, terrainReady, viewerReady]);

  // Load LULC overlay when lulcData is available and LULC layer is enabled
  useEffect(() => {
    console.log('[CesiumGlobe] LULC overlay useEffect triggered:', {
      terrainReady,
      viewerReady,
      landUseEnabled,
      hasLulcData: !!lulcData,
      lulcDataSuccess: lulcData?.success
    });

    if (!terrainReady || !viewerReady) {
      console.log('[CesiumGlobe] LULC effect: Waiting for terrain/viewer');
      return;
    }

    if (landUseEnabled && lulcData && lulcData.success) {
      console.log('[CesiumGlobe] 🎨 LULC enabled with data, loading overlay...');
      console.log('[CesiumGlobe] LULC data details:', {
        location: lulcData.location?.name,
        hasOverlayUrl: !!lulcData.overlay_url,
        overlayUrl: lulcData.overlay_url,
        hasBounds: !!lulcData.overlay_bounds,
        bounds: lulcData.overlay_bounds
      });
      loadLULCOverlay(lulcData);
      
      // Create labels and hover handler after a short delay to ensure overlay is loaded
      setTimeout(() => {
        createLULCLabels(lulcData);
        setupLULCHoverHandler(lulcData);
      }, 500);
    } else if (!landUseEnabled || !lulcData) {
      console.log('[CesiumGlobe] LULC disabled or no data, removing overlay and labels');
      if (lulcLayer) {
        const viewer = viewerRef.current;
        if (viewer && !viewer.isDestroyed()) {
          viewer.imageryLayers.remove(lulcLayer);
          setLulcLayer(null);
          console.log('[CesiumGlobe] ✅ LULC overlay removed');
        }
      }
      removeLULCLabels();
    }
  }, [landUseEnabled, lulcData, terrainReady, viewerReady]);

  // Ensure camera controls are enabled when viewer is ready
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !viewerReady) return;

    try {
      const controller = viewer.scene.screenSpaceCameraController;
      
      if (controller) {
        // Enable all camera control modes
        controller.enableRotate = true;
        controller.enableTranslate = true;
        controller.enableZoom = true;
        controller.enableTilt = true;
        controller.enableLook = true;
        controller.enableInputs = true;
        
        // Set inertia for smooth movement
        controller.inertiaSpin = 0.9;
        controller.inertiaTranslate = 0.9;
        controller.inertiaZoom = 0.8;
        
        // Zoom distance limits
        controller.minimumZoomDistance = 100; // meters
        controller.maximumZoomDistance = 50000000; // 50,000 km
        
        // Let Cesium handle all pointer/touch/wheel events with its default event mappings
        // Don't override rotateEventTypes, zoomEventTypes, or tiltEventTypes
        // Defaults work correctly for touchpad:
        //   - LEFT_DRAG rotates the globe (single-finger touchpad drag)
        //   - WHEEL zooms (two-finger touchpad scroll)
        //   - RIGHT_DRAG, MIDDLE_DRAG, PINCH provide additional control options
        
        // Configure touch-action to allow wheel events while preventing page scroll
        // pan-y allows vertical gestures (two-finger scroll) to generate wheel events for zooming
        // while still preventing the page from scrolling
        const canvas = viewer.scene.canvas;
        if (canvas) {
          canvas.style.touchAction = 'pan-y';
          console.log('[CesiumGlobe] ✅ Camera controls enabled for touchpad navigation');
          console.log(`  - Scene mode: ${viewer.scene.mode} (3=SCENE3D)`);
          console.log('  - LEFT_DRAG: rotate globe, WHEEL: zoom (two-finger scroll), default event mappings active');
        }
      } else {
        console.warn('[CesiumGlobe] Camera controller not available');
      }
    } catch (error) {
      console.error('[CesiumGlobe] Failed to configure camera controls:', error);
    }
  }, [viewerReady]);

  // Update overlay visibility when ndviEnabled changes
  useEffect(() => {
    if (overlayLayer) {
      overlayLayer.show = ndviEnabled;
      console.log(`[CesiumGlobe] NDVI overlay visibility: ${ndviEnabled}`);
      
      const viewer = viewerRef.current;
      if (viewer && !viewer.isDestroyed()) {
        viewer.scene.requestRender();
      }
    }
  }, [ndviEnabled, overlayLayer]);


  // Handle terrain enable/disable toggle
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !viewer.isDestroyed || !cesiumRef.current || !terrainReady) return;

    const { EllipsoidTerrainProvider } = cesiumRef.current;

    console.log(`[CesiumGlobe] ===== TERRAIN TOGGLE: ${terrainEnabled ? 'ON (3D terrain)' : 'OFF (flat)'} =====`);

    if (terrainEnabled || buildingsEnabled) {
      // Enable 3D terrain - use stored world terrain or warn if not available
      if (worldTerrainProviderRef.current) {
        console.log('[CesiumGlobe] ✅ Applying 3D world terrain provider');
        viewer.scene.terrainProvider = worldTerrainProviderRef.current;
        // Add terrain exaggeration for better visibility
        // Buildings sit at true ground height, so no exaggeration while buildings are on (otherwise they float)
        viewer.scene.verticalExaggeration = buildingsEnabled ? 1.0 : 2.0;
        viewer.scene.globe.depthTestAgainstTerrain = true;
        console.log('[CesiumGlobe] ✅ Terrain exaggeration set to 2.0x for visibility');
        console.log('[CesiumGlobe] ✅ Depth test against terrain enabled');
        console.log('[CesiumGlobe] 📊 Terrain state after toggle:', {
          providerType: viewer.scene.terrainProvider.constructor.name,
          exaggeration: viewer.scene.verticalExaggeration,
          depthTest: viewer.scene.globe.depthTestAgainstTerrain,
          ready: viewer.scene.terrainProvider.ready
        });
      } else {
        console.error('[CesiumGlobe] ❌ World terrain provider not available - terrain may not have loaded');
        console.error('[CesiumGlobe] Falling back to flat terrain. Check Cesium Ion token and network connection.');
        if (!flatTerrainProviderRef.current) {
          flatTerrainProviderRef.current = new EllipsoidTerrainProvider();
        }
        viewer.scene.terrainProvider = flatTerrainProviderRef.current;
        viewer.scene.verticalExaggeration = 1.0;
        viewer.scene.globe.depthTestAgainstTerrain = false;
        // Update error state to inform user
        setTerrainError('3D terrain unavailable. Using flat terrain. Check Cesium Ion token configuration.');
      }
    } else {
      // Disable 3D terrain - use flat ellipsoid
      console.log('[CesiumGlobe] Applying flat ellipsoid terrain provider');
      if (!flatTerrainProviderRef.current) {
        flatTerrainProviderRef.current = new EllipsoidTerrainProvider();
      }
      viewer.scene.terrainProvider = flatTerrainProviderRef.current;
      viewer.scene.verticalExaggeration = 1.0;
      viewer.scene.globe.depthTestAgainstTerrain = false;
      console.log('[CesiumGlobe] ✅ Flat terrain applied');
    }
    
    // Force multiple renders to ensure terrain change is visible
    viewer.scene.requestRender();
    setTimeout(() => {
      if (viewer && !viewer.isDestroyed()) {
        viewer.scene.requestRender();
        console.log('[CesiumGlobe] 🔄 Additional render requested after 100ms');
      }
    }, 100);
    
    setTimeout(() => {
      if (viewer && !viewer.isDestroyed()) {
        viewer.scene.requestRender();
        console.log('[CesiumGlobe] 🔄 Additional render requested after 500ms');
      }
    }, 500);
    
    // Log current state for verification
    const providerName = viewer.scene.terrainProvider.constructor.name;
    const exaggeration = viewer.scene.verticalExaggeration;
    console.log(`[CesiumGlobe] 📊 Final state: Provider=${providerName}, Exaggeration=${exaggeration}`);
    
    // Verify terrain is actually loaded
    if (terrainEnabled && providerName === 'EllipsoidTerrainProvider') {
      console.warn('[CesiumGlobe] ⚠️ WARNING: Terrain toggle is ON but using EllipsoidTerrainProvider (flat)');
      console.warn('[CesiumGlobe] This indicates terrain loading failed or is unavailable.');
    }
    
    if (terrainEnabled && providerName !== 'EllipsoidTerrainProvider') {
      console.log('[CesiumGlobe] ✅ SUCCESS: 3D terrain is active!');
      console.log('[CesiumGlobe] 🏔️ You should now see elevation changes in mountainous regions');
      console.log('[CesiumGlobe] 💡 TIP: Tilt the camera (right-click drag) to see terrain relief better');
    }
  }, [terrainEnabled, buildingsEnabled, terrainReady]);

  // Navigate to Coorg region - show all monitoring zones
  // This effect runs for RESET VIEW only (not initial load - that's handled in Viewer ref callback)
  useLayoutEffect(() => {
    const viewer = viewerRef.current;
    
    // Skip if conditions not met
    if (!viewer || !viewerReady || !cesiumRef.current) {
      console.log('[CesiumGlobe] Skipping Coorg camera: viewer not ready');
      return;
    }
    if (selectedLocation) {
      console.log('[CesiumGlobe] Skipping Coorg camera: location selected');
      return;
    }
    if (monitoringZones.length === 0) {
      console.log('[CesiumGlobe] Skipping Coorg camera: no monitoring zones');
      return;
    }
    
    // Skip initial load (resetTrigger === 0 and camera already set)
    if (resetTrigger === 0 && initialCameraSetRef.current) {
      console.log('[CesiumGlobe] Skipping initial camera - already set in Viewer callback');
      return;
    }

    console.log('[CesiumGlobe] 🎥 ========================================');
    console.log(`[CesiumGlobe] 🎥 FLYING TO COORG (Reset trigger: ${resetTrigger})`);
    console.log('[CesiumGlobe] 🎥 ========================================');

    const { Rectangle } = cesiumRef.current;
    const camera = viewer.camera;

    try {
      // Extract coordinates from all 5 monitoring zones
      const lons = monitoringZones.map(z => z.longitude);
      const lats = monitoringZones.map(z => z.latitude);
      
      const west = Math.min(...lons);
      const south = Math.min(...lats);
      const east = Math.max(...lons);
      const north = Math.max(...lats);
      
      console.log(`[CesiumGlobe] 🎥 Geographic bounds: W=${west.toFixed(4)}, S=${south.toFixed(4)}, E=${east.toFixed(4)}, N=${north.toFixed(4)}`);
      
      // Add 30% padding to ensure all locations are visible with markers and labels
      const latSpan = north - south;
      const lonSpan = east - west;
      const padding = 0.3; // 30% padding for better visibility
      
      const paddedWest = west - lonSpan * padding;
      const paddedSouth = south - latSpan * padding;
      const paddedEast = east + lonSpan * padding;
      const paddedNorth = north + latSpan * padding;
      
      console.log(`[CesiumGlobe] 🎥 Padded bounds (30%): W=${paddedWest.toFixed(4)}, S=${paddedSouth.toFixed(4)}, E=${paddedEast.toFixed(4)}, N=${paddedNorth.toFixed(4)}`);
      
      // Create rectangle from padded geographic bounds
      const rectangle = Rectangle.fromDegrees(
        paddedWest,
        paddedSouth,
        paddedEast,
        paddedNorth
      );
      
      // Always animate for reset (resetTrigger > 0)
      const duration = 2;
      
      console.log(`[CesiumGlobe] 🎥 Reset view (2s animation)`);
      
      // Fly camera to show all locations with straight down view to see markers
      void rectangle;
      camera.flyTo({
        destination: cesiumRef.current.Cartesian3.fromDegrees(78.0, 16.0, 16000000), // back to the whole-globe view
        orientation: {
          heading: 0.0, // North
          pitch: -1.57, // 90° looking straight down to see markers clearly
          roll: 0.0
        },
        duration: duration,
        complete: () => {
          console.log('[CesiumGlobe] 🎥 ✅ Camera flight complete - All 5 monitoring locations should be visible');
          initialCameraSetRef.current = true;
          viewer.scene.requestRender();
        }
      });
      
      // Force render immediately
      viewer.scene.requestRender();
      
    } catch (error) {
      console.error('[CesiumGlobe] 🎥 ❌ Camera positioning error:', error);
    }
    
    console.log('[CesiumGlobe] 🎥 ========================================');
  }, [viewerReady, monitoringZones, selectedLocation, resetTrigger, terrainEnabled]);

  // Navigate to location when selected (city search) with proper regional framing
  const previousLocationKeyRef = useRef<string | null>(null);
  const activeCameraFlightRef = useRef<any>(null);
  
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !selectedLocation || !viewerReady || !cesiumRef.current) {
      // Clear ref when no location selected
      if (!selectedLocation) {
        previousLocationKeyRef.current = null;
      }
      return;
    }

    const { Rectangle } = cesiumRef.current;
    const camera = viewer.camera;

    // Create unique key based on BOTH name and coordinates to prevent duplicate flights
    const locationKey = `${selectedLocation.name}|${selectedLocation.latitude.toFixed(4)},${selectedLocation.longitude.toFixed(4)}`;
    
    // Skip if exact same location (name + coordinates)
    if (previousLocationKeyRef.current === locationKey) {
      console.log(`[CesiumGlobe] Skipping camera flight - same location: ${locationKey}`);
      return;
    }
    
    // Cancel any active camera flight to prevent overlapping animations
    if (activeCameraFlightRef.current) {
      camera.cancelFlight();
      activeCameraFlightRef.current = null;
      console.log('[CesiumGlobe] Cancelled previous camera flight');
    }
    
    previousLocationKeyRef.current = locationKey;

    console.log(`[CesiumGlobe] 🔍 Flying to ${selectedLocation.name} (${selectedLocation.latitude}, ${selectedLocation.longitude})`);

    // Create a small rectangle around the location (~0.3 degrees padding)
    // This provides regional context without zooming too close
    const padding = 0.3; // ~33km at equator
    const rectangle = Rectangle.fromDegrees(
      selectedLocation.longitude - padding,
      selectedLocation.latitude - padding,
      selectedLocation.longitude + padding,
      selectedLocation.latitude + padding
    );
    
    activeCameraFlightRef.current = camera.flyTo({
      destination: rectangle,
      orientation: {
        heading: 0.0, // North
        pitch: -1.57, // 90° looking straight down to see markers clearly
        roll: 0.0
      },
      duration: 2,
      complete: () => {
        activeCameraFlightRef.current = null;
        initialCameraSetRef.current = true;
        if (viewer && !viewer.isDestroyed()) {
          viewer.scene.requestRender();
          console.log(`[CesiumGlobe] ✅ Arrived at ${selectedLocation.name}`);
          console.log(`[CesiumGlobe] 🎥 Camera pitch: ${(camera.pitch * 180 / Math.PI).toFixed(2)}°, Height: ${(camera.positionCartographic.height / 1000).toFixed(2)} km`);
        }
      },
      cancel: () => {
        activeCameraFlightRef.current = null;
        console.log('[CesiumGlobe] Camera flight cancelled');
      }
    });
  }, [selectedLocation, viewerReady, terrainEnabled]);

  // Update or create selected location marker with terrain-aware positioning
  useEffect(() => {
    console.log(`[CesiumGlobe] Marker effect triggered - viewerReady: ${viewerReady}, terrainReady: ${terrainReady}, cesiumLoaded: ${cesiumLoaded}, selectedLocation: ${selectedLocation?.name || 'none'}`);
    
    if (!viewerReady) {
      console.log('[CesiumGlobe] Marker effect: viewerReady is false, waiting...');
      return;
    }

    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed() || !cesiumRef.current) {
      console.log('[CesiumGlobe] Marker effect: viewer ref not available or destroyed (even though viewerReady=true)');
      return;
    }

    if (!terrainReady) {
      console.log('[CesiumGlobe] Marker effect: terrain not ready, waiting...');
      return;
    }

    console.log('[CesiumGlobe] Marker effect: ALL CHECKS PASSED - proceeding with marker creation');
    console.log(`[CesiumGlobe] Viewer state: isDestroyed=${viewer.isDestroyed()}, entities.values.length=${viewer.entities.values.length}`);

    const { Cartesian3, Color, VerticalOrigin, Cartesian2, Cartographic, sampleTerrainMostDetailed } = cesiumRef.current;
    const entityId = 'selectedLocationMarker';
    
    let isCancelled = false;

    // Remove existing marker
    const existing = viewer.entities.getById(entityId);
    if (existing) {
      viewer.entities.remove(existing);
      console.log('[CesiumGlobe] Removed existing marker');
    }

    if (selectedLocation) {
      const { latitude, longitude, name } = selectedLocation;
      console.log(`[CesiumGlobe] Creating marker for ${name} at ${latitude}, ${longitude}`);
      
      // Check if this location matches any monitoring zone by NAME or COORDINATES
      // This prevents duplicates when searching for "Madikeri" which is also a monitoring zone
      const matchesMonitoringZone = monitoringZones.some(zone => {
        const coordMatch = Math.abs(zone.latitude - latitude) < 0.001 &&
                          Math.abs(zone.longitude - longitude) < 0.001;
        const nameMatch = zone.name.toLowerCase() === name.toLowerCase().trim();
        return coordMatch || nameMatch;
      });
      
      if (matchesMonitoringZone) {
        console.log(`[CesiumGlobe] ⚠️ Location "${name}" matches monitoring zone (by name or coordinates), skipping duplicate marker`);
        return; // Don't create a separate marker for monitoring zones
      }
      
      if (Number.isFinite(latitude) && Number.isFinite(longitude) &&
          latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180) {
        
        // Create position for terrain sampling
        const position = Cartographic.fromDegrees(longitude, latitude);
        const terrainProvider = viewer.scene.terrainProvider;
        
        console.log('[CesiumGlobe] Starting terrain sampling for marker position...');
        
        // Sample terrain asynchronously
        sampleTerrainMostDetailed(terrainProvider, [position])
          .then((sampledPositions: any[]) => {
            if (isCancelled) {
              console.log('[CesiumGlobe] Terrain sampling completed but marker effect was cancelled');
              return;
            }
            
            if (!viewer || viewer.isDestroyed()) {
              console.log('[CesiumGlobe] Terrain sampling completed but viewer was destroyed');
              return;
            }
            
            const sampledPosition = sampledPositions[0];
            const terrainHeight = sampledPosition.height || 0;
            console.log(`[CesiumGlobe] Terrain sampled: height = ${terrainHeight.toFixed(2)}m`);
            
            // Position marker 1000m above terrain for visibility
            const markerHeight = terrainHeight + 1000;
            console.log(`[CesiumGlobe] Positioning marker at ${markerHeight.toFixed(2)}m absolute height`);
            
            const entity = viewer.entities.add({
              id: entityId,
              name: selectedLocation.name,
              position: Cartesian3.fromDegrees(longitude, latitude, 0),
              point: {
                pixelSize: 24,
                color: Color.RED,
                outlineColor: Color.WHITE,
                outlineWidth: 5,
                heightReference: cesiumRef.current.HeightReference.CLAMP_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
              },
              label: {
                text: `📍 ${selectedLocation.name}`,
                font: 'bold 20px sans-serif',
                fillColor: Color.YELLOW,
                outlineColor: Color.BLACK,
                outlineWidth: 4,
                style: 0,
                verticalOrigin: VerticalOrigin.BOTTOM,
                pixelOffset: new Cartesian2(0, -30),
                heightReference: cesiumRef.current.HeightReference.CLAMP_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
              }
            });
            
            console.log(`[CesiumGlobe] Marker entity created:`, entity ? 'SUCCESS' : 'FAILED');
            console.log(`[CesiumGlobe] Total entities in viewer: ${viewer.entities.values.length}`);
            
            // Force multiple renders
            viewer.scene.requestRender();
            setTimeout(() => {
              if (viewer && !viewer.isDestroyed()) {
                viewer.scene.requestRender();
                console.log('[CesiumGlobe] Requested additional render for marker');
              }
            }, 100);
          })
          .catch((error: any) => {
            if (isCancelled) {
              console.log('[CesiumGlobe] Terrain sampling failed but marker effect was cancelled');
              return;
            }
            
            console.warn('[CesiumGlobe] Terrain sampling failed:', error);
            console.log('[CesiumGlobe] Using fallback height of 5000m above ellipsoid');
            
            if (!viewer || viewer.isDestroyed()) {
              console.log('[CesiumGlobe] Cannot create fallback marker, viewer destroyed');
              return;
            }
            
            // Fallback: use high elevation above ellipsoid
            const entity = viewer.entities.add({
              id: entityId,
              name: selectedLocation.name,
              position: Cartesian3.fromDegrees(longitude, latitude, 0),
              point: {
                pixelSize: 24,
                color: Color.RED,
                outlineColor: Color.WHITE,
                outlineWidth: 5,
                heightReference: cesiumRef.current.HeightReference.CLAMP_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
              },
              label: {
                text: `📍 ${selectedLocation.name}`,
                font: 'bold 20px sans-serif',
                fillColor: Color.YELLOW,
                outlineColor: Color.BLACK,
                outlineWidth: 4,
                style: 0,
                verticalOrigin: VerticalOrigin.BOTTOM,
                pixelOffset: new Cartesian2(0, -30),
                heightReference: cesiumRef.current.HeightReference.CLAMP_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
              }
            });
            
            console.log(`[CesiumGlobe] Fallback marker entity created:`, entity ? 'SUCCESS' : 'FAILED');
            
            viewer.scene.requestRender();
          });
        
      } else {
        console.warn('[CesiumGlobe] Invalid coordinates for marker', selectedLocation);
      }
    }

    return () => {
      isCancelled = true;
      if (viewer && !viewer.isDestroyed()) {
        const existing = viewer.entities.getById(entityId);
        if (existing) {
          viewer.entities.remove(existing);
        }
      }
    };
  }, [selectedLocation, viewerReady, terrainReady, cesiumLoaded]);


  // Handle entity clicks for monitoring zones
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !viewer.scene || !onLocationClick || !cesiumRef.current) return;

    const { ScreenSpaceEventHandler, ScreenSpaceEventType, defined } = cesiumRef.current;
    const handler = new ScreenSpaceEventHandler(viewer.scene.canvas);

    handler.setInputAction((movement: any) => {
      const pickedObject = viewer.scene.pick(movement.position);

      if (defined(pickedObject) && defined(pickedObject.id)) {
        const entity = pickedObject.id;
        const entityName = entity.name;

        const zone = monitoringZones.find(z => z.name === entityName);
        if (zone) {
          console.log('[CesiumGlobe] Marker clicked:', zone.name);
          onLocationClick(zone);
        }
      }
    }, ScreenSpaceEventType.LEFT_CLICK);

    return () => {
      handler.destroy();
    };
  }, [viewerRef.current, monitoringZones, onLocationClick, cesiumLoaded]);

  // Phase 8D.5: Load overlay when comparisonId changes
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !terrainReady) return;

    if (comparisonId) {
      loadOverlay(comparisonId);
    } else {
      removeOverlay();
    }

    return () => {
      removeOverlay();
    };
  }, [comparisonId, viewerRef.current, terrainReady]);

  // Phase 8D.5: Update overlay visibility based on both overlayVisible prop and ndviEnabled toggle
  useEffect(() => {
    if (overlayLayer) {
      const shouldShow = ndviEnabled;
      overlayLayer.show = shouldShow;
      console.log(`[CesiumGlobe] NDVI overlay visibility: ${shouldShow}`);
    }
  }, [overlayLayer, ndviEnabled]);

  // OSM 3D Buildings Layer Toggle
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !cesiumLoaded || !cesiumRef.current || !viewerReady) {
      console.log('[CesiumGlobe] OSM Buildings: waiting for viewer/cesium');
      return;
    }

    console.log(`[CesiumGlobe] OSM Buildings effect: buildingsEnabled=${buildingsEnabled}, osmBuildingsRef=${!!osmBuildingsRef.current}`);

    if (buildingsEnabled && !osmBuildingsRef.current) {
      console.log('[CesiumGlobe] 🏢 Loading OSM 3D Buildings...');
      console.log('[CesiumGlobe] Cesium Ion token configured:', !!CESIUM_ION_TOKEN);
      
      // Use createOsmBuildingsAsync - the correct modern API for Cesium 3.x
      const { createOsmBuildingsAsync } = cesiumRef.current;
      
      if (!createOsmBuildingsAsync) {
        console.error('[CesiumGlobe] ❌ createOsmBuildingsAsync not available in Cesium version');
        return;
      }
      
      createOsmBuildingsAsync()
        .then((buildingTileset: any) => {
          if (!viewer || viewer.isDestroyed()) {
            console.log('[CesiumGlobe] Viewer destroyed before buildings loaded');
            return;
          }
          
          console.log('[CesiumGlobe] 🏢 ✅ OSM Buildings tileset created successfully');
          console.log('[CesiumGlobe] Tileset type:', buildingTileset.constructor.name);
          
          // Add to scene
          viewer.scene.primitives.add(buildingTileset);
          osmBuildingsRef.current = buildingTileset;
          
          // Make buildings visible and styled
          buildingTileset.show = true;
          
          // Optional: Apply subtle styling (not too transparent)
          if (cesiumRef.current.Cesium3DTileStyle) {
            buildingTileset.style = new cesiumRef.current.Cesium3DTileStyle({
              color: "color('#e5e7eb')", // fully solid: see-through buildings flicker and seem to move
              show: true
            });
          }
          
          // Keep buildings on the ground: finer terrain, and hide buildings while terrain tiles are still
          // streaming in (coarse terrain is lower than the buildings, which makes them look like they float).
          try {
            viewer.scene.globe.maximumScreenSpaceError = 1.2;
            const onProgress = (pending: number) => {
              if (osmBuildingsRef.current === buildingTileset) buildingTileset.show = pending === 0;
            };
            viewer.scene.globe.tileLoadProgressEvent.addEventListener(onProgress);
            (buildingTileset as any).__ecoOnProgress = onProgress;
          } catch (e) { console.warn('[CesiumGlobe] building ground fix skipped', e); }

          // Sit buildings on the terrain that is actually drawn: compare the detailed terrain height (what the
          // buildings were made for) with the height of the terrain currently on screen, and shift by the gap.
          try {
            const C = cesiumRef.current;
            let timer: any = null;
            let busy = false;
            const fixHeight = async () => {
              if (busy || viewer.isDestroyed() || osmBuildingsRef.current !== buildingTileset) return;
              if (viewer.scene.terrainProvider?.constructor?.name === 'EllipsoidTerrainProvider') { buildingTileset.heightOffset = 0; return; }
              busy = true;
              try {
                const cv = viewer.scene.canvas;
                const ray = viewer.camera.getPickRay(new C.Cartesian2(cv.clientWidth / 2, cv.clientHeight / 2));
                const hit = ray ? viewer.scene.globe.pick(ray, viewer.scene) : undefined;
                if (!hit) return;
                const carto = C.Cartographic.fromCartesian(hit);
                const shown = viewer.scene.globe.getHeight(carto);
                const [detail] = await C.sampleTerrainMostDetailed(viewer.terrainProvider, [C.Cartographic.clone(carto)]);
                if (shown !== undefined && detail && detail.height !== undefined && !viewer.isDestroyed()) {
                  buildingTileset.heightOffset = Math.max(-80, Math.min(80, shown - detail.height));
                  viewer.scene.requestRender();
                }
              } catch { /* ignore */ } finally { busy = false; }
            };
            const onMoveEnd = () => { clearTimeout(timer); timer = setTimeout(fixHeight, 400); };
            viewer.camera.moveEnd.addEventListener(onMoveEnd);
            (buildingTileset as any).__ecoOnMoveEnd = onMoveEnd;
            timer = setTimeout(fixHeight, 1500);

            // Far-away buildings sit on rough, low-detail terrain and look like they float: show only nearby ones.
            const NEAR_M = 3500;
            const onTileVisible = (tile: any) => {
              try {
                const bs = tile.boundingSphere;
                const content = tile.content;
                if (!bs || !content || !content.featuresLength) return;
                const far = C.Cartesian3.distance(viewer.camera.positionWC, bs.center) - bs.radius > NEAR_M;
                if (tile.__ecoFar === far) return;
                tile.__ecoFar = far;
                for (let i = 0; i < content.featuresLength; i++) content.getFeature(i).show = !far;
              } catch { /* ignore */ }
            };
            buildingTileset.tileVisible.addEventListener(onTileVisible);
            (buildingTileset as any).__ecoOnTileVisible = onTileVisible;
          } catch (e) { console.warn('[CesiumGlobe] building height match skipped', e); }

          viewer.scene.requestRender();
          console.log('[CesiumGlobe] 🏢 ✅ OSM 3D Buildings added to scene and visible');
          console.log('[CesiumGlobe] 🏢 Zoom into urban areas (Madikeri town, Mysuru, Bangalore) to see buildings');
        })
        .catch((error: any) => {
          console.error('[CesiumGlobe] ❌ OSM Buildings loading FAILED:', error);
          console.error('[CesiumGlobe] Error details:', error.message);
          console.error('[CesiumGlobe] Error stack:', error.stack);
          
          if (error.message?.includes('token') || error.message?.includes('unauthorized')) {
            console.error('[CesiumGlobe] ⚠️ Ion token issue - check VITE_CESIUM_ION_TOKEN');
          }
          
          // Clear ref so user can retry
          osmBuildingsRef.current = null;
        });
    } else if (!buildingsEnabled && osmBuildingsRef.current) {
      console.log('[CesiumGlobe] 🏢 Removing OSM 3D Buildings');
      try {
        const fn = (osmBuildingsRef.current as any).__ecoOnProgress;
        if (fn) viewer.scene.globe.tileLoadProgressEvent.removeEventListener(fn);
        const mv = (osmBuildingsRef.current as any).__ecoOnMoveEnd;
        if (mv) viewer.camera.moveEnd.removeEventListener(mv);
        viewer.scene.globe.maximumScreenSpaceError = 2;
      } catch { /* ignore */ }
      viewer.scene.primitives.remove(osmBuildingsRef.current);
      osmBuildingsRef.current = null;
      viewer.scene.requestRender();
    } else if (buildingsEnabled && osmBuildingsRef.current) {
      console.log('[CesiumGlobe] 🏢 Showing existing OSM Buildings');
      osmBuildingsRef.current.show = true;
      viewer.scene.requestRender();
    }
  }, [buildingsEnabled, viewerReady, cesiumLoaded]);

  // Satellite Imagery Layer Toggle
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !viewerReady) return;

    if (viewer.imageryLayers.length > 0) {
      const baseLayer = viewer.imageryLayers.get(0);
      baseLayer.show = satelliteEnabled;
      console.log(`[CesiumGlobe] Satellite imagery: ${satelliteEnabled ? 'ON' : 'OFF'}`);
    }
  }, [satelliteEnabled, viewerReady]);

  // 3D Terrain Layer Toggle
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !viewerReady || !cesiumRef.current) return;

    if ((terrainEnabled || buildingsEnabled) && worldTerrainProviderRef.current) {
      viewer.scene.terrainProvider = worldTerrainProviderRef.current;
      console.log('[CesiumGlobe] 3D terrain enabled');
    } else if (!terrainEnabled && !buildingsEnabled && flatTerrainProviderRef.current) {
      viewer.scene.terrainProvider = flatTerrainProviderRef.current;
      console.log('[CesiumGlobe] 3D terrain disabled (flat)');
    }
    viewer.scene.requestRender();
  }, [terrainEnabled, viewerReady]);

  // Tilt the camera when 3D terrain is switched on/off, so the mountains are actually visible
  const prevTerrainRef = useRef<boolean>(terrainEnabled);
  useEffect(() => {
    const viewer = viewerRef.current;
    if (prevTerrainRef.current === terrainEnabled) return;
    prevTerrainRef.current = terrainEnabled;
    if (!viewer || viewer.isDestroyed() || !viewerReady || !cesiumRef.current) return;
    try {
      const { Cartesian2, Cartesian3, BoundingSphere, HeadingPitchRange } = cesiumRef.current;
      const cam = viewer.camera;
      if (cam.positionCartographic.height > 300000) return; // only when zoomed in on a region
      const c = viewer.scene.canvas;
      const center = cam.pickEllipsoid(new Cartesian2(c.clientWidth / 2, c.clientHeight / 2));
      if (!center) return;
      const range = Cartesian3.distance(cam.positionWC, center);
      const pitch = terrainEnabled ? -0.7 : -Math.PI / 2; // ~40 degrees tilt with terrain, straight down without
      cam.flyToBoundingSphere(new BoundingSphere(center, 0), {
        offset: new HeadingPitchRange(cam.heading, pitch, range),
        duration: 1.5
      });
    } catch (e) {
      console.warn('[CesiumGlobe] terrain tilt skipped:', e);
    }
  }, [terrainEnabled, buildingsEnabled, viewerReady]);

  // If Cesium failed to load, show fallback UI
  if (cesiumError) {
    return (
      <div className="relative w-full h-full flex items-center justify-center bg-[#0f1419]">
        <div className="max-w-md text-center p-6">
          <div className="text-6xl mb-4">🌍</div>
          <h3 className="text-xl font-bold text-white mb-2">3D Globe Unavailable</h3>
          <p className="text-gray-400 mb-4">
            The Cesium 3D globe library failed to load. This may be due to network issues or browser compatibility.
          </p>
          <p className="text-sm text-gray-500 mb-4">
            Error: {cesiumError}
          </p>
          <p className="text-sm text-gray-500 mb-4">
            Please try refreshing the page or use the Explore page for 2D map visualization.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="px-6 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors"
          >
            Reload Page
          </button>
        </div>
      </div>
    );
  }

  // Show loading state while Cesium loads
  if (!cesiumLoaded || !resiumRef.current) {
    return (
      <div className="relative w-full h-full flex items-center justify-center bg-[#0f1419]">
        <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-4 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-green-500"></div>
            <span className="text-sm text-white font-medium">Loading 3D Globe...</span>
          </div>
        </div>
      </div>
    );
  }

  const { Viewer, Entity } = resiumRef.current;
  const { Cartesian3, Cartesian2, Color, HeightReference, VerticalOrigin } = cesiumRef.current;

  return (
    <div className="relative w-full h-full">
      <Viewer
        ref={(viewer: any) => {
          console.log('[CesiumGlobe] 📹 Viewer ref callback triggered');
          
          // Handle unmount
          if (viewer === null) {
            console.log('[CesiumGlobe] 📹 Viewer unmounting, clearing refs');
            viewerRef.current = null;
            setViewerReady(false);
            return;
          }
          
          // Try to get the actual Cesium Viewer instance
          // Resium wraps viewer in viewer.cesiumElement
          let cesiumViewer = null;
          
          if (viewer?.cesiumElement) {
            console.log('[CesiumGlobe] 📹 Found Cesium Viewer via cesiumElement property');
            cesiumViewer = viewer.cesiumElement;
          } else if (viewer?.camera && viewer?.scene) {
            console.log('[CesiumGlobe] 📹 Found Cesium Viewer directly (has camera and scene)');
            cesiumViewer = viewer;
          } else {
            console.log('[CesiumGlobe] 📹 Received wrapper without valid Cesium Viewer, waiting...');
            return;
          }
          
          // Validate it's a real Cesium Viewer instance
          if (!cesiumViewer.camera || !cesiumViewer.scene || typeof cesiumViewer.isDestroyed !== 'function') {
            console.log('[CesiumGlobe] 📹 Invalid Cesium Viewer instance (missing camera/scene/isDestroyed)');
            return;
          }
          
          if (cesiumViewer.isDestroyed()) {
            console.log('[CesiumGlobe] 📹 Cesium Viewer is already destroyed');
            return;
          }
          
          // Valid Cesium Viewer instance found
          console.log('[CesiumGlobe] 📹 ✅ Valid Cesium Viewer instance received');
          viewerRef.current = cesiumViewer;
          
          // Log current camera position
          const camera = cesiumViewer.camera;
          const pos = camera.positionCartographic;
          if (pos) {
            const lon = (pos.longitude * 180 / Math.PI).toFixed(4);
            const lat = (pos.latitude * 180 / Math.PI).toFixed(4);
            const alt = (pos.height / 1000).toFixed(2);
            console.log(`[CesiumGlobe] 📹 Initial camera: (${lat}°, ${lon}°) at ${alt}km`);
          }
          
          // IMMEDIATELY set camera to show all 5 monitoring zones BEFORE setting viewerReady
          // This prevents Cesium's default camera position from being visible
          if (!selectedLocation && !initialCameraSetRef.current) {
            console.log('[CesiumGlobe] 📹 🎯 IMMEDIATELY positioning camera to show all 5 monitoring zones');
            
            try {
              const { Rectangle } = cesiumRef.current;
              
              // Calculate bounding box for all 5 zones
              const lons = monitoringZones.map(z => z.longitude);
              const lats = monitoringZones.map(z => z.latitude);
              
              const west = Math.min(...lons);
              const south = Math.min(...lats);
              const east = Math.max(...lons);
              const north = Math.max(...lats);
              
              // Add 30% padding
              const latSpan = north - south;
              const lonSpan = east - west;
              const padding = 0.3;
              
              const paddedWest = west - lonSpan * padding;
              const paddedSouth = south - latSpan * padding;
              const paddedEast = east + lonSpan * padding;
              const paddedNorth = north + latSpan * padding;
              
              const rectangle = Rectangle.fromDegrees(
                paddedWest,
                paddedSouth,
                paddedEast,
                paddedNorth
              );
              
              // Set camera IMMEDIATELY (no animation for initial load)
              void rectangle;
              camera.setView({
                destination: cesiumRef.current.Cartesian3.fromDegrees(78.0, 16.0, 16000000), // whole-globe start view over India
                orientation: {
                  heading: 0.0,
                  pitch: -1.57, // 90° looking straight down to see markers
                  roll: 0.0
                }
              });
              
              initialCameraSetRef.current = true;
              console.log('[CesiumGlobe] 📹 ✅ Initial camera set to show all 5 zones IMMEDIATELY');
              console.log(`[CesiumGlobe] 📹 Bounds: W=${paddedWest.toFixed(4)}, S=${paddedSouth.toFixed(4)}, E=${paddedEast.toFixed(4)}, N=${paddedNorth.toFixed(4)}`);
            } catch (error) {
              console.error('[CesiumGlobe] 📹 ❌ Failed to set initial camera:', error);
            }
          }
          
          // Set viewer ready - this will trigger camera effects
          console.log('[CesiumGlobe] 📹 Setting viewerReady(true)');
          console.log(`[CesiumGlobe] 📹 selectedLocation: ${selectedLocation?.name || 'null'}`);
          console.log(`[CesiumGlobe] 📹 monitoringZones.length: ${monitoringZones.length}`);
          console.log(`[CesiumGlobe] 📹 initialCameraSetRef.current: ${initialCameraSetRef.current}`);
          
          setViewerReady(true);
        }}
        style={{ width: '100%', height: '100%' }}
        animation={false}
        timeline={false}
        baseLayerPicker={false}
        geocoder={false}
        homeButton={true}
        sceneModePicker={true}
        navigationHelpButton={false}
        navigationInstructionsInitiallyVisible={false}
        selectionIndicator={true}
        infoBox={true}
        requestRenderMode={true}
        maximumRenderTimeChange={Infinity}
        shouldAnimate={true}
      >
        {/* Monitoring Zone Markers */}
        {monitoringZones.map((zone, index) => {
          const isSelected = selectedLocation &&
            selectedLocation.name === zone.name &&
            Math.abs(selectedLocation.latitude - zone.latitude) < 0.001 &&
            Math.abs(selectedLocation.longitude - zone.longitude) < 0.001;

          return (
            <Entity
              key={`zone-${index}`}
              name={zone.name}
              description={`
                <div style="padding: 10px;">
                  <h3 style="margin: 0 0 8px 0; color: ${isSelected ? '#3b82f6' : '#16a34a'};">${zone.name}</h3>
                  <p style="margin: 4px 0; font-size: 13px;">
                    <strong>Coordinates:</strong><br/>
                    ${zone.latitude.toFixed(4)}°N, ${zone.longitude.toFixed(4)}°E
                  </p>
                  ${zone.pin ? `<p style="margin: 4px 0; font-size: 13px;"><strong>PIN:</strong> ${zone.pin}</p>` : ''}
                  ${isSelected ? '<p style="margin: 8px 0 0 0; font-size: 12px; color: #3b82f6; font-weight: 600;">✓ SELECTED LOCATION</p>' : '<p style="margin: 8px 0 0 0; font-size: 12px; color: #666;">Click to analyze this location</p>'}
                </div>
              `}
              position={Cartesian3.fromDegrees(zone.longitude, zone.latitude, 0)}
              point={{
                pixelSize: isSelected ? 16 : 12,
                color: Color.fromCssColorString(isSelected ? '#3b82f6' : '#16a34a'),
                outlineColor: Color.WHITE,
                outlineWidth: isSelected ? 3 : 2,
                heightReference: HeightReference.CLAMP_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
              }}
              label={{
                text: isSelected ? `📍 ${zone.name}` : zone.name,
                font: isSelected ? 'bold 20px sans-serif' : 'bold 20px sans-serif',
                fillColor: Color.YELLOW,
                outlineColor: Color.BLACK,
                outlineWidth: 4,
                style: 0,
                verticalOrigin: VerticalOrigin.BOTTOM,
                pixelOffset: new Cartesian2(0, isSelected ? -20 : -15),
                heightReference: HeightReference.CLAMP_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
              }}
            />
          );
        })}

      </Viewer>

      {/* Loading overlay - show only while actually loading */}
      {!cesiumLoaded && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0f1419]/90 backdrop-blur-sm pointer-events-none z-10">
          <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-4 shadow-xl">
            <div className="flex items-center gap-3">
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-green-500"></div>
              <span className="text-sm text-white font-medium">Loading 3D Globe Engine...</span>
            </div>
          </div>
        </div>
      )}
      
      {/* Imagery/Terrain loading overlay - only if Cesium loaded but resources pending */}
      {cesiumLoaded && !loadingOverlayExpired && (!terrainReady || !imageryReady) && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0f1419]/70 backdrop-blur-sm pointer-events-none z-10">
          <div className="bg-[#1a2332] border border-gray-700 rounded-lg p-4 shadow-xl">
            <div className="flex items-center gap-3 mb-2">
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-green-500"></div>
              <span className="text-sm text-white font-medium">
                {!imageryReady && !terrainReady && 'Loading imagery and terrain...'}
                {!imageryReady && terrainReady && 'Loading imagery...'}
                {imageryReady && !terrainReady && 'Loading terrain...'}
              </span>
            </div>
            <div className="w-48 bg-gray-700 rounded-full h-1.5 overflow-hidden">
              <div 
                className="bg-green-500 h-full transition-all duration-300" 
                style={{ width: imageryReady ? '100%' : '50%' }}
              ></div>
            </div>
          </div>
        </div>
      )}

      {/* Terrain/Imagery error notification - only show if no token configured */}
      {terrainReady && (terrainError || imageryError) && (!CESIUM_ION_TOKEN || CESIUM_ION_TOKEN === 'YOUR_TOKEN_HERE') && (
        <div className="absolute top-4 left-4 right-4 bg-yellow-900/20 border border-yellow-800/50 rounded-lg p-3 shadow-md z-10">
          <div className="flex items-start gap-2">
            <span className="text-yellow-400 text-lg">⚠️</span>
            <div className="flex-1">
              <p className="text-sm font-medium text-yellow-400">Enhanced features unavailable</p>
              <p className="text-xs text-yellow-500/80 mt-1">
                Globe is functional with basic features. To enable 3D terrain and high-resolution imagery, add your Cesium Ion token to <code className="bg-yellow-900/30 px-1 rounded text-yellow-300">frontend/.env</code>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Attribution */}
      <div className="absolute bottom-2 right-2 text-xs text-gray-300 bg-black/60 px-2 py-1 rounded pointer-events-none z-10">
        Powered by Cesium {CESIUM_ION_TOKEN && CESIUM_ION_TOKEN !== 'YOUR_TOKEN_HERE' ? '(Authenticated)' : '(Basic)'}
      </div>
    </div>
  );
}

export default CesiumGlobe;
