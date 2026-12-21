"""
Location-based Land Use / Land Cover Classification Service

Fetches Sentinel-2 data for a geographic location and performs LULC classification.
Generates color-coded PNG overlay for visualization in CesiumJS.
"""

import numpy as np
import httpx
from typing import Dict, Any, Optional, Tuple
from datetime import datetime, timedelta
import logging
from io import BytesIO
from PIL import Image

from app.services.land_cover import land_cover_classifier

logger = logging.getLogger(__name__)


class LULCLocationService:
    """
    Service for classifying land use/land cover at specific geographic locations.
    
    Workflow:
    1. Fetch Sentinel-2 6-band data (B02, B03, B04, B08, B11, B12) from Sentinel Hub
    2. Classify using existing rule-based classifier
    3. Generate color-coded PNG overlay with geographic bounds
    4. Return statistics, metadata, and overlay image
    """
    
    def __init__(self):
        self.classifier = land_cover_classifier
        logger.info("[LULCLocation] Service initialized")
    
    def _create_bbox_from_point(
        self,
        latitude: float,
        longitude: float,
        buffer_km: float = 5.0
    ) -> Tuple[float, float, float, float]:
        """
        Create a bounding box around a point.
        
        Args:
            latitude: Center latitude in degrees
            longitude: Center longitude in degrees
            buffer_km: Buffer distance in kilometers
            
        Returns:
            Tuple (west, south, east, north) in degrees
        """
        # Approximate conversion: 1 degree latitude ≈ 111 km
        # 1 degree longitude ≈ 111 km * cos(latitude)
        lat_buffer = buffer_km / 111.0
        lon_buffer = buffer_km / (111.0 * np.cos(np.radians(latitude)))
        
        west = longitude - lon_buffer
        south = latitude - lat_buffer
        east = longitude + lon_buffer
        north = latitude + lat_buffer
        
        return (west, south, east, north)
    
    def _generate_lulc_overlay(
        self,
        classification_array: np.ndarray,
        class_colors: Dict[int, Dict[str, str]]
    ) -> BytesIO:
        """
        Generate color-coded PNG overlay from classification array.
        
        Args:
            classification_array: Class IDs (integers 0-7)
            class_colors: Dictionary mapping class ID to color info
            
        Returns:
            BytesIO containing PNG image data
        """
        height, width = classification_array.shape
        
        # Create RGBA image
        rgba_image = np.zeros((height, width, 4), dtype=np.uint8)
        
        # Map each class ID to its color
        for class_id, class_info in class_colors.items():
            if class_id == 0:
                # Class 0 is typically nodata/unclassified - make transparent
                mask = classification_array == class_id
                rgba_image[mask] = [0, 0, 0, 0]
            else:
                # Parse hex color to RGB
                hex_color = class_info['color']
                if hex_color.startswith('#'):
                    hex_color = hex_color[1:]
                
                r = int(hex_color[0:2], 16)
                g = int(hex_color[2:4], 16)
                b = int(hex_color[4:6], 16)
                
                mask = classification_array == class_id
                rgba_image[mask] = [r, g, b, 200]  # Semi-transparent
        
        # Convert to PIL Image
        pil_image = Image.fromarray(rgba_image, mode='RGBA')
        
        # Save to BytesIO
        output = BytesIO()
        pil_image.save(output, format='PNG', optimize=True)
        output.seek(0)
        
        logger.info(
            f"[LULCLocation] Generated overlay: {width}x{height} pixels, "
            f"{len(output.getvalue())} bytes"
        )
        
        return output
    

    async def find_scene(self, latitude, longitude, bbox, days_back, max_cloud_coverage, end_date=None):
        """Best recent Sentinel-2 scene fully covering the box (free Planetary Computer search)."""
        from app.services.sentinel_search import sentinel_search_service
        end_date = end_date or datetime.now()
        west, south, east, north = bbox
        s_date = (end_date - timedelta(days=max(days_back, 150))).strftime('%Y-%m-%d')
        found = await sentinel_search_service.search_products(
            latitude, longitude, s_date, end_date.strftime('%Y-%m-%d'),
            max_cloud_cover=max(max_cloud_coverage, 30.0), limit=8, aoi=[west, south, east, north]
        )
        prods = found.get('products', []) if found.get('success') else []
        full = [p for p in prods if (p.get('footprintCoverage') or 100.0) >= 97.0]
        return full[0] if full else None

    async def _read_bands_fast(self, product_id: str, bounds, size: int, names, width: int = None, height: int = None, resampling: str = 'bilinear') -> Optional[Dict[str, np.ndarray]]:
        """FAST PATH: Microsoft's own data API cuts the bands on their servers and sends ONE small GeoTIFF."""
        try:
            from rasterio.io import MemoryFile
            west, south, east, north = bounds
            url = (f"https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/"
                   f"{west},{south},{east},{north}/{width or size}x{height or size}.tif")
            params = [("collection", "sentinel-2-l2a"), ("item", product_id), ("asset_as_band", "true"),
                      ("resampling", resampling)] + [("assets", n) for n in names]
            async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=15.0)) as client:
                r = await client.get(url, params=params)
            if r.status_code != 200 or len(r.content) < 2000:
                logger.warning(f"[LULCLocation] Fast data API not usable (HTTP {r.status_code}) - using local download")
                return None
            def decode():
                with MemoryFile(r.content) as mf:
                    with mf.open() as ds:
                        arr = ds.read().astype(np.float32)
                return arr
            import asyncio
            arr = await asyncio.to_thread(decode)
            if arr.shape[0] < len(names):
                return None
            logger.info(f"[LULCLocation] Fast data API ok: {arr.shape}")
            return {n: arr[i] for i, n in enumerate(names)}
        except Exception as e:
            logger.warning(f"[LULCLocation] Fast data API failed ({type(e).__name__}: {e}) - using local download")
            return None

    async def _read_bands(self, product_id: str, bounds, size: int, names=None) -> Dict[str, np.ndarray]:
        """Read the 6 bands as small (size x size) arrays. Uses the COG overviews, so only a little data is downloaded."""
        import asyncio
        import planetary_computer as pc
        from concurrent.futures import ThreadPoolExecutor

        quick = await self._read_bands_fast(product_id, bounds, size, names or ['B02', 'B03', 'B04', 'B08', 'B11', 'B12'])
        if quick is not None:
            return quick

        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
            r = await client.get(f"https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-2-l2a/items/{product_id}")
            r.raise_for_status()
            item = r.json()
        signed = await asyncio.to_thread(pc.sign, item)
        names = names or ['B02', 'B03', 'B04', 'B08', 'B11', 'B12']
        urls = {n: signed["assets"][n]["href"] for n in names}
        west, south, east, north = bounds

        def read_once(url: str) -> np.ndarray:
            import rasterio
            from rasterio.env import Env
            from rasterio.warp import transform_bounds
            from rasterio.windows import from_bounds, Window
            from rasterio.enums import Resampling
            with Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',
                     GDAL_HTTP_TIMEOUT='25', GDAL_HTTP_CONNECTTIMEOUT='10',
                     GDAL_HTTP_MAX_RETRY='4', GDAL_HTTP_RETRY_DELAY='1',
                     VSI_CACHE='TRUE', GDAL_HTTP_MULTIPLEX='NO', GDAL_HTTP_VERSION='1.1'):
                with rasterio.open(url) as src:
                    b = transform_bounds("EPSG:4326", src.crs, west, south, east, north)
                    w = from_bounds(*b, transform=src.transform)
                    c0 = max(0, int(w.col_off)); r0 = max(0, int(w.row_off))
                    win = Window(c0, r0, min(int(w.width), src.width - c0), min(int(w.height), src.height - r0))
                    if win.width <= 0 or win.height <= 0:
                        raise ValueError("Area is outside this satellite image")
                    return src.read(1, window=win, out_shape=(size, size), resampling=Resampling.average).astype(np.float32)

        def read_one(url: str) -> np.ndarray:
            import time
            last = None
            for attempt in range(4):
                try:
                    return read_once(url)
                except ValueError:
                    raise
                except Exception as e:  # truncated / failed download -> fresh try
                    last = e
                    time.sleep(1.0 + attempt)
            raise ValueError("The satellite data download was interrupted (" + str(last)[:80] + "). Please try again.")

        pool = ThreadPoolExecutor(max_workers=3)
        try:
            loop = asyncio.get_running_loop()
            arrays = await asyncio.gather(*[loop.run_in_executor(pool, read_one, urls[n]) for n in names])
        finally:
            pool.shutdown(wait=False)
        return dict(zip(names, arrays))

    async def calculate_location_lulc(
        self,
        latitude: float,
        longitude: float,
        location_name: Optional[str] = None,
        buffer_km: float = 5.0,
        days_back: int = 30,
        max_cloud_coverage: float = 30.0,
        image_size: int = 512
    ) -> Dict[str, Any]:
        """
        Classify land use/land cover for a geographic location.
        
        Args:
            latitude: Location latitude in degrees
            longitude: Location longitude in degrees
            location_name: Optional location name for logging
            buffer_km: Buffer around point in kilometers
            days_back: Number of days to look back for imagery
            max_cloud_coverage: Maximum cloud coverage percentage
            image_size: Output image size in pixels (width and height)
            
        Returns:
            Dictionary containing:
                - success: bool
                - classification: 2D array of class IDs
                - statistics: Classification statistics
                - classes: Class definitions with colors
                - location: Location metadata
                - overlay_image: BytesIO PNG image
                - overlay_bounds: Geographic bounds (west, south, east, north)
                - acquisition_info: Satellite acquisition metadata
                - message: Status message
                - error: Error message if failed
        """
        loc_name = location_name or f"({latitude:.4f}, {longitude:.4f})"
        
        logger.info(
            f"[LULCLocation] Starting LULC classification for {loc_name}. "
            f"Buffer: {buffer_km}km, Days back: {days_back}, "
            f"Max cloud: {max_cloud_coverage}%, Size: {image_size}px"
        )
        
        try:
            # Create bounding box
            bbox = self._create_bbox_from_point(latitude, longitude, buffer_km)
            west, south, east, north = bbox
            
            logger.info(
                f"[LULCLocation] Bounding box: "
                f"[{west:.4f}, {south:.4f}, {east:.4f}, {north:.4f}]"
            )
            
            # Calculate time range
            end_date = datetime.now()
            start_date = end_date - timedelta(days=days_back)
            time_range = (
                start_date.strftime('%Y-%m-%d'),
                end_date.strftime('%Y-%m-%d')
            )
            
            # --- Find a recent, clear Sentinel-2 scene (free Microsoft Planetary Computer) ---
            import asyncio
            from app.services.sentinel_search import sentinel_search_service

            product = await self.find_scene(latitude, longitude, (west, south, east, north), days_back, max_cloud_coverage, end_date)
            if product is None:
                raise ValueError("No clear recent Sentinel-2 image found for this place. Try another location.")

            acq_date = str(product['acquisitionDate'])[:10]
            logger.info(f"[LULCLocation] Using scene {product['id']} from {acq_date} (cloud {product.get('cloudCover')}%)")

            try:
                bands = await asyncio.wait_for(
                    self._read_bands(product['id'], (west, south, east, north), 400), timeout=150
                )
            except asyncio.TimeoutError:
                raise ValueError("The satellite data server is responding too slowly right now. Please try again in a minute.")
            sentinel_result = {"success": True, "bands": bands, "acquisition_date": acq_date}

            b02_array = bands['B02']; b03_array = bands['B03']; b04_array = bands['B04']
            b08_array = bands['B08']; b11_array = bands['B11']; b12_array = bands['B12']

            # Sentinel-2 numbers -> reflectance (scenes after 2022-01-25 carry a -1000 offset)
            offset = -1000.0 if acq_date >= "2022-01-25" else 0.0
            def _refl(a):
                return np.clip((a.astype(np.float32) + offset) / 10000.0, 0.0, 1.5)
            b02_reflectance = _refl(b02_array); b03_reflectance = _refl(b03_array)
            b04_reflectance = _refl(b04_array); b08_reflectance = _refl(b08_array)
            b11_reflectance = _refl(b11_array); b12_reflectance = _refl(b12_array)

            # Classify using rule-based classifier
            logger.info(f"[LULCLocation] Running land cover classification...")
            classification, statistics = await asyncio.to_thread(self.classifier.classify,
                blue=b02_reflectance,
                green=b03_reflectance,
                red=b04_reflectance,
                nir=b08_reflectance,
                swir1=b11_reflectance,
                swir2=b12_reflectance,
                nodata_value=None  # Already handled via valid mask in classifier
            )
            
            logger.info(
                f"[LULCLocation] Classification complete. "
                f"Valid pixels: {statistics['total_valid']}"
            )
            
            # Get class info
            class_info = self.classifier.get_class_info()
            
            # Generate color-coded overlay
            logger.info(f"[LULCLocation] Generating overlay image...")
            overlay_image = self._generate_lulc_overlay(classification, class_info)
            
            # Build result
            result = {
                "success": True,
                "classification": classification.tolist(),
                "statistics": statistics,
                "classes": class_info,
                "location": {
                    "name": loc_name,
                    "latitude": latitude,
                    "longitude": longitude,
                    "buffer_km": buffer_km
                },
                "overlay_image": overlay_image,
                "overlay_bounds": {
                    "west": west,
                    "south": south,
                    "east": east,
                    "north": north
                },
                "acquisition_info": {
                    "time_range": time_range,
                    "acquisition_date": sentinel_result.get('acquisition_date'),
                    "max_cloud_coverage": max_cloud_coverage,
                    "bands_used": ['B02', 'B03', 'B04', 'B08', 'B11', 'B12']
                },
                "message": f"LULC classification complete for {loc_name}",
                "processing_metadata": {
                    "classification_method": "rule-based spectral indices",
                    "classifier_note": "Uses spectral index thresholds, not a trained ML model"
                }
            }
            
            logger.info(
                f"[LULCLocation] ✅ LULC calculation complete for {loc_name}. "
                f"Class distribution: {len([c for c in statistics['class_distribution'] if c['percentage'] > 0])} classes present"
            )
            
            return result
            
        except httpx.HTTPStatusError as e:
            error_msg = f"Sentinel Hub API error: {e.response.status_code}"
            logger.error(f"[LULCLocation] {error_msg} - {e.response.text[:500]}")
            
            return {
                "success": False,
                "location": {
                    "name": loc_name,
                    "latitude": latitude,
                    "longitude": longitude
                },
                "message": f"Failed to fetch satellite data: {error_msg}",
                "error": "api_error"
            }
            
        except ValueError as e:
            error_msg = str(e)
            logger.error(f"[LULCLocation] Validation error: {error_msg}")
            
            return {
                "success": False,
                "location": {
                    "name": loc_name,
                    "latitude": latitude,
                    "longitude": longitude
                },
                "message": f"Data validation failed: {error_msg}",
                "error": "insufficient_data"
            }
            
        except Exception as e:
            error_msg = str(e)
            logger.error(f"[LULCLocation] Unexpected error: {error_msg}", exc_info=True)
            
            return {
                "success": False,
                "location": {
                    "name": loc_name,
                    "latitude": latitude,
                    "longitude": longitude
                },
                "message": f"LULC classification failed: {error_msg or type(e).__name__}",
                "error": "processing_error"
            }


# Singleton instance
lulc_location_service = LULCLocationService()
