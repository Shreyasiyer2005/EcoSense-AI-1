"""
NDVI Comparison Service - v3 with Proper Geospatial Alignment

Fetches real Sentinel-2 imagery, calculates NDVI, and generates comparison results.
Uses Microsoft Planetary Computer for data access.
Implements proper raster alignment using rasterio.warp.reproject for geographic accuracy.
"""

import httpx
import numpy as np
import rasterio
from rasterio.windows import from_bounds
from rasterio.warp import reproject, Resampling, calculate_default_transform
from rasterio.transform import from_bounds as transform_from_bounds
from rasterio.crs import CRS
from PIL import Image
import logging
import uuid
import os
from typing import Dict, Any, Optional, Tuple
from datetime import datetime
import planetary_computer as pc

from app.services.change_region_detection import change_region_detector

logger = logging.getLogger(__name__)


import concurrent.futures as _cf
_READ_POOL = _cf.ThreadPoolExecutor(max_workers=8)   # shared; never blocks the server when a download is abandoned


class NDVIComparisonService:
    """
    Service for comparing NDVI between two Sentinel-2 acquisitions.
    Fetches actual satellite imagery and calculates real NDVI values.
    """
    
    def __init__(self):
        self.cache_dir = "cache/ndvi_comparisons"
        os.makedirs(self.cache_dir, exist_ok=True)
        
        # Store ongoing comparisons
        self.comparisons = {}
        
        logger.info("[NDVIComparison] Service initialized")
    
    async def start_comparison(
        self,
        earlier_product_id: str,
        earlier_date: str,
        later_product_id: str,
        later_date: str,
        bbox: Dict[str, float],
        location_name: str = "Unknown",
        resolution: int = 10
    ) -> Dict[str, Any]:
        """
        Start NDVI comparison analysis between two dates.
        Returns immediately with a comparison ID, processing happens in background.
        
        Args:
            earlier_product_id: Sentinel-2 product ID for earlier date
            earlier_date: Acquisition date (YYYY-MM-DD)
            later_product_id: Sentinel-2 product ID for later date  
            later_date: Acquisition date (YYYY-MM-DD)
            bbox: Bounding box {west, south, east, north}
            location_name: Name of location
            resolution: Output resolution in meters (10, 20, or 60)
            
        Returns:
            Dictionary with comparison ID and status
        """
        import asyncio
        
        comparison_id = str(uuid.uuid4())
        
        logger.info(f"[NDVIComparison] Starting comparison {comparison_id}")
        logger.info(f"[NDVIComparison] Location: {location_name}")
        logger.info(f"[NDVIComparison] Earlier: {earlier_product_id} ({earlier_date})")
        logger.info(f"[NDVIComparison] Later: {later_product_id} ({later_date})")
        logger.info(f"[NDVIComparison] BBox: {bbox}")
        
        # Initialize comparison status
        self.comparisons[comparison_id] = {
            "status": "processing",
            "progress": 0,
            "message": "Initializing comparison",
            "location_name": location_name,
            "earlier_product_id": earlier_product_id,
            "earlier_date": earlier_date,
            "later_product_id": later_product_id,
            "later_date": later_date,
            "bbox": bbox,
            "created_at": datetime.utcnow().isoformat(),
            "result": None,
            "error": None
        }
        
        # Create background task to process the comparison
        # This allows us to return immediately while processing continues
        asyncio.create_task(
            self._process_comparison_background(
                comparison_id,
                earlier_product_id,
                later_product_id,
                bbox,
                location_name,
                resolution
            )
        )
        
        logger.info(f"[NDVIComparison] ✅ Comparison {comparison_id} started in background")
        
        return {
            "success": True,
            "comparisonId": comparison_id,
            "status": "processing",
            "message": "NDVI comparison started successfully"
        }
    
    async def _process_comparison_background(
        self,
        comparison_id: str,
        earlier_product_id: str,
        later_product_id: str,
        bbox: Dict[str, float],
        location_name: str,
        resolution: int
    ):
        """
        Background task wrapper that handles errors and updates status.
        """
        try:
            result = await self._process_comparison(
                comparison_id,
                earlier_product_id,
                later_product_id,
                bbox,
                location_name,
                resolution
            )
            
            self.comparisons[comparison_id]["status"] = "completed"
            self.comparisons[comparison_id]["progress"] = 100
            self.comparisons[comparison_id]["message"] = "Comparison completed successfully"
            self.comparisons[comparison_id]["result"] = result
            
            logger.info(f"[NDVIComparison] ✅ Background comparison {comparison_id} completed")
            
        except Exception as e:
            error_msg = str(e)
            logger.error(f"[NDVIComparison] ❌ Background comparison {comparison_id} failed: {error_msg}", exc_info=True)
            
            self.comparisons[comparison_id]["status"] = "failed"
            self.comparisons[comparison_id]["error"] = error_msg
            self.comparisons[comparison_id]["message"] = f"Comparison failed: {error_msg}"
    
    async def _process_comparison(
        self,
        comparison_id: str,
        earlier_product_id: str,
        later_product_id: str,
        bbox: Dict[str, float],
        location_name: str,
        resolution: int
    ) -> Dict[str, Any]:
        """Process the actual NDVI comparison with proper raster alignment."""
        
        import asyncio
        
        self._update_progress(comparison_id, 10, "Fetching satellite imagery from both dates")
        
        # Fetch imagery for BOTH dates concurrently
        try:
            earlier_task = self._fetch_sentinel_imagery(earlier_product_id, bbox, resolution)
            later_task = self._fetch_sentinel_imagery(later_product_id, bbox, resolution)
            
            # Run both fetches in parallel
            import time as _t; _t0 = _t.time()
            earlier_data, later_data = await asyncio.gather(earlier_task, later_task)
            logger.info(f"[NDVIComparison] TIMING: downloading both dates took {_t.time() - _t0:.1f}s")
            
            logger.info(f"[NDVIComparison] ✅ Both images fetched concurrently")
            logger.info(f"[NDVIComparison] Earlier shapes: Red={earlier_data['red'].shape}, NIR={earlier_data['nir'].shape}")
            logger.info(f"[NDVIComparison] Later shapes: Red={later_data['red'].shape}, NIR={later_data['nir'].shape}")
            
        except Exception as e:
            logger.error(f"[NDVIComparison] ❌ Failed to fetch imagery: {e}")
            raise
        
        # All heavy numpy/rasterio/scipy work runs in a worker thread so the server
        # keeps answering status and image requests while it computes.
        def _compute_sync():
            self._update_progress(comparison_id, 40, "Aligning raster grids using geospatial reprojection")
        
            # CRITICAL: Align rasters to common geographic grid using proper reprojection
            try:
                aligned_earlier, aligned_later = self._align_rasters_geospatial(
                    earlier_data=earlier_data,
                    later_data=later_data,
                    bbox_wgs84=bbox,
                    target_resolution=resolution
                )
                logger.info(f"[NDVIComparison] ✅ Rasters aligned to common geographic grid: {aligned_earlier['red'].shape}")
            
            except Exception as e:
                logger.error(f"[NDVIComparison] ❌ Failed to align rasters: {e}", exc_info=True)
                raise Exception(f"Raster alignment failed: {str(e)}")
        
            self._update_progress(comparison_id, 50, "Calculating NDVI for both dates")
        
            # Calculate NDVI for earlier date (now using aligned data)
            earlier_ndvi, earlier_stats = self._calculate_ndvi(
                aligned_earlier["nir"],
                aligned_earlier["red"]
            )
        
            # Calculate NDVI for later date (now using aligned data)
            later_ndvi, later_stats = self._calculate_ndvi(
                aligned_later["nir"],
                aligned_later["red"]
            )
        
            # Verify shapes match
            if earlier_ndvi.shape != later_ndvi.shape:
                raise ValueError(
                    f"NDVI shapes still don't match after alignment: "
                    f"earlier={earlier_ndvi.shape}, later={later_ndvi.shape}"
                )
        
            logger.info(f"[NDVIComparison] ✅ NDVI calculated for both dates with matching shapes: {earlier_ndvi.shape}")
        
            self._update_progress(comparison_id, 70, "Calculating vegetation changes")
        
            # Calculate change using aligned arrays
            ndvi_change = np.full_like(earlier_ndvi, np.nan, dtype=np.float32)
        
            # Find pixels valid in both dates
            valid_both = ~(np.isnan(earlier_ndvi) | np.isnan(later_ndvi))
        
            # Calculate change only where both are valid
            if np.any(valid_both):
                ndvi_change[valid_both] = later_ndvi[valid_both] - earlier_ndvi[valid_both]
        
            # Calculate change statistics on valid pixels
            valid_changes = ndvi_change[~np.isnan(ndvi_change)]
        
            if len(valid_changes) > 0:
                change_stats = {
                    "mean": float(np.mean(valid_changes)),
                    "median": float(np.median(valid_changes)),
                    "std": float(np.std(valid_changes)),
                    "min": float(np.min(valid_changes)),
                    "max": float(np.max(valid_changes))
                }
            else:
                change_stats = {
                    "mean": 0.0,
                    "median": 0.0,
                    "std": 0.0,
                    "min": 0.0,
                    "max": 0.0
                }
        
            self._update_progress(comparison_id, 85, "Detecting change regions and bounding boxes")
        
            # Detect change regions with bounding boxes
            try:
                change_regions = change_region_detector.detect_change_regions(
                    ndvi_change=ndvi_change,
                    bbox_geographic=bbox,
                    resolution_meters=resolution
                )
                logger.info(f"[NDVIComparison] Change regions detected: "
                           f"{change_regions['vegetation_loss']['count']} loss, "
                           f"{change_regions['vegetation_gain']['count']} gain")
            except Exception as e:
                logger.error(f"[NDVIComparison] Failed to detect change regions: {e}", exc_info=True)
                # Continue without change regions rather than failing entire comparison
                change_regions = {
                    "success": False,
                    "vegetation_loss": {"count": 0, "regions": []},
                    "vegetation_gain": {"count": 0, "regions": []},
                    "error": str(e)
                }
        
            self._update_progress(comparison_id, 90, "Generating geographic overlays")
        
            earlier_overlay = self._generate_ndvi_overlay(earlier_ndvi, "earlier", comparison_id)
            later_overlay = self._generate_ndvi_overlay(later_ndvi, "later", comparison_id)
            change_overlay = self._generate_change_overlay(ndvi_change, comparison_id)
            return (earlier_stats, later_stats, change_stats, valid_changes,
                    change_regions, earlier_overlay, later_overlay, change_overlay)

        _t1 = _t.time()
        (earlier_stats, later_stats, change_stats, valid_changes,
         change_regions, earlier_overlay, later_overlay, change_overlay) = await asyncio.to_thread(_compute_sync)
        logger.info(f"[NDVIComparison] TIMING: calculation took {_t.time() - _t1:.1f}s")

        # Build result
        result = {
            "comparisonId": comparison_id,
            "location_name": location_name,
            "bbox": bbox,
            "earlier": {
                "product_id": earlier_product_id,
                "statistics": earlier_stats,
                "overlay_url": f"/ndvi/overlay/{comparison_id}/earlier"
            },
            "later": {
                "product_id": later_product_id,
                "statistics": later_stats,
                "overlay_url": f"/ndvi/overlay/{comparison_id}/later"
            },
            "change": {
                "statistics": change_stats,
                "overlay_url": f"/ndvi/overlay/{comparison_id}/change"
            },
            "analysis": {
                "vegetation_loss": int(np.sum(valid_changes < -0.1)) if len(valid_changes) > 0 else 0,
                "vegetation_gain": int(np.sum(valid_changes > 0.1)) if len(valid_changes) > 0 else 0,
                "stable_vegetation": int(np.sum(np.abs(valid_changes) <= 0.1)) if len(valid_changes) > 0 else 0,
                "total_pixels": int(len(valid_changes)),
                "resolution_m": int(resolution),
                "pixel_area_ha": (int(resolution) / 10.0) ** 2 * 0.01
            },
            "change_regions": change_regions  # Add detected change regions with bounding boxes
        }
        
        return result
    
    async def _fetch_sentinel_imagery(self, product_id: str, bbox: Dict[str, float], resolution: int) -> Dict[str, Any]:
        """Download the Red/NIR bands with a time limit and ONE automatic retry (a stalled download used to hang forever)."""
        import asyncio
        last_error = "unknown error"
        for attempt in (1, 2):
            try:
                return await asyncio.wait_for(self._fetch_sentinel_imagery_once(product_id, bbox, resolution), timeout=75)
            except Exception as e:
                last_error = str(e) or type(e).__name__
                logger.warning(f"[NDVIComparison] Download attempt {attempt} for {product_id} failed: {last_error}")
        raise Exception(
            "The satellite data server is responding too slowly right now. Please try again in a minute, "
            "or choose a smaller area. (" + last_error + ")")


    async def _fetch_imagery_fast(self, product_id: str, bbox: Dict[str, float], resolution: int):
        """FAST PATH: Microsoft's data API cuts out Red+NIR on its own servers and returns one small GeoTIFF.
        Returns the same dictionary as the local method, or None (caller then uses the local download)."""
        try:
            import math, re as _re
            from rasterio.io import MemoryFile
            west, south, east, north = bbox["west"], bbox["south"], bbox["east"], bbox["north"]
            lat = (south + north) / 2.0
            w_m = (east - west) * 111320.0 * math.cos(math.radians(lat))
            h_m = (north - south) * 110540.0
            res = max(10, int(resolution))
            width = int(round(w_m / res)); height = int(round(h_m / res))
            scale = min(1.0, 1000.0 / max(width, height, 1))
            width = max(16, int(width * scale)); height = max(16, int(height * scale))
            url = (f"https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/"
                   f"{west},{south},{east},{north}/{width}x{height}.tif")
            params = [("collection", "sentinel-2-l2a"), ("item", product_id), ("asset_as_band", "true"),
                      ("resampling", "average"), ("assets", "B04"), ("assets", "B08")]
            async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=15.0)) as client:
                r = await client.get(url, params=params)
            if r.status_code != 200 or len(r.content) < 1500:
                logger.warning(f"[NDVIComparison] Fast data API not usable (HTTP {r.status_code}) - using local download")
                return None
            def decode():
                with MemoryFile(r.content) as mf:
                    with mf.open() as ds:
                        m = ds.read(masked=True)
                        out = m.astype(np.float32).filled(np.nan)
                        out[(m.data == 0) | m.mask] = np.nan
                        return out, ds.crs, ds.transform, ds.bounds, ds.width, ds.height
            import asyncio
            arr, crs, transform, bounds, w, h = await asyncio.to_thread(decode)
            if arr.shape[0] < 2:
                return None
            mm = _re.search(r"MSIL2A_(\d{8})", product_id)
            if mm and mm.group(1) >= "20220125":
                arr = np.maximum(arr - 1000.0, 0.0)
            logger.info(f"[NDVIComparison] Fast data API ok: {arr.shape}")
            return {"red": arr[0], "nir": arr[1], "crs": crs, "transform": transform,
                    "bounds": (bounds.left, bounds.bottom, bounds.right, bounds.top),
                    "width": w, "height": h, "nodata": np.nan}
        except Exception as e:
            logger.warning(f"[NDVIComparison] Fast data API failed ({type(e).__name__}: {e}) - using local download")
            return None

    async def _fetch_sentinel_imagery_once(
        self,
        product_id: str,
        bbox: Dict[str, float],
        resolution: int
    ) -> Dict[str, Any]:
        """
        Fetch NIR and Red bands from Sentinel-2 product WITH FULL GEOSPATIAL METADATA.
        
        Returns dictionary with:
        - red: numpy array with reflectance data
        - nir: numpy array with reflectance data
        - crs: rasterio CRS object
        - transform: rasterio Affine transform
        - bounds: tuple (west, south, east, north) in native CRS
        - width: raster width in pixels
        - height: raster height in pixels
        - nodata: nodata value
        """
        import asyncio
        import concurrent.futures
        
        logger.info(f"[NDVIComparison] Fetching imagery with geospatial metadata for {product_id}")

        quick = await self._fetch_imagery_fast(product_id, bbox, resolution)
        if quick is not None:
            return quick
        
        try:
            # Get product details from STAC
            async with httpx.AsyncClient(timeout=60.0) as client:
                stac_url = "https://planetarycomputer.microsoft.com/api/stac/v1"
                response = await client.get(
                    f"{stac_url}/collections/sentinel-2-l2a/items/{product_id}"
                )
                response.raise_for_status()
                item = response.json()
            
            # Sign the assets for access
            signed_item = pc.sign(item)
            
            # Get Red (B04) and NIR (B08) band URLs for 10m resolution
            red_url = signed_item["assets"]["B04"]["href"]
            nir_url = signed_item["assets"]["B08"]["href"]
            
            logger.info(f"[NDVIComparison] Fetching bands with geospatial metadata")
            
            # Create bounding box for window
            bounds_wgs84 = (bbox["west"], bbox["south"], bbox["east"], bbox["north"])
            
            # Define synchronous function to read band WITH GEOSPATIAL METADATA
            def read_band_with_metadata(band_url: str, band_name: str) -> Dict[str, Any]:
                """Read band and return data with full geospatial metadata"""
                import rasterio
                from rasterio.windows import from_bounds, Window
                from rasterio.warp import transform_bounds
                from rasterio.env import Env
                
                env_options = {
                    'CPL_VSIL_CURL_ALLOWED_EXTENSIONS': '.tif',
                    'GDAL_DISABLE_READDIR_ON_OPEN': 'EMPTY_DIR',
                    'VSI_CACHE': 'TRUE',
                    'VSI_CACHE_SIZE': '50000000',
                    'GDAL_HTTP_TIMEOUT': '20',          # a stalled download fails and is retried instead of hanging
                    'GDAL_HTTP_CONNECTTIMEOUT': '10',
                    'GDAL_HTTP_MAX_RETRY': '3',
                    'GDAL_HTTP_RETRY_DELAY': '1',
                }
                
                with Env(**env_options):
                    with rasterio.open(band_url) as src:
                        # Get source CRS and transform
                        src_crs = src.crs
                        src_transform = src.transform
                        src_nodata = src.nodata
                        
                        logger.info(f"[NDVIComparison] {band_name} source CRS: {src_crs}")
                        logger.info(f"[NDVIComparison] {band_name} source shape: {src.shape}")
                        
                        # Reproject bbox from WGS84 to source CRS
                        bbox_in_src_crs = transform_bounds(
                            "EPSG:4326",
                            src_crs,
                            *bounds_wgs84
                        )
                        
                        # Calculate window
                        window = from_bounds(*bbox_in_src_crs, transform=src_transform)
                        
                        # Clip window to raster bounds
                        clipped_window = Window(
                            col_off=max(0, int(window.col_off)),
                            row_off=max(0, int(window.row_off)),
                            width=min(int(window.width), src.width - max(0, int(window.col_off))),
                            height=min(int(window.height), src.height - max(0, int(window.row_off)))
                        )
                        
                        if clipped_window.width <= 0 or clipped_window.height <= 0:
                            raise ValueError(f"Requested bbox does not intersect with {band_name} imagery")
                        
                        # Read band data with mask
                        # Read at reduced size (uses the file's built-in overviews = far less data to download)
                        factor = max(1, min(6, int(resolution) // 10))
                        out_h = max(1, int(clipped_window.height) // factor)
                        out_w = max(1, int(clipped_window.width) // factor)
                        if factor > 1:
                            band_masked = src.read(1, window=clipped_window, masked=True,
                                                   out_shape=(out_h, out_w),
                                                   resampling=Resampling.average)
                        else:
                            band_masked = src.read(1, window=clipped_window, masked=True)
                        
                        # Convert to float32 with NaN for invalid pixels
                        band_array = band_masked.astype(np.float32, copy=False)
                        band_array[band_masked.mask] = np.nan
                        # Scenes processed after 25 Jan 2022 (baseline 04.00) carry a +1000 offset.
                        # Remove it so old and new scenes are on the same scale.
                        import re as _re
                        _m = _re.search(r"MSIL2A_(\d{8})", product_id)
                        if _m and _m.group(1) >= "20220125":
                            band_array = np.maximum(band_array - 1000.0, 0.0)
                        
                        # Calculate the transform for the windowed data
                        window_transform = src.window_transform(clipped_window)
                        if factor > 1:
                            from affine import Affine
                            window_transform = window_transform * Affine.scale(
                                clipped_window.width / band_array.shape[1],
                                clipped_window.height / band_array.shape[0])
                        
                        # Calculate bounds of the windowed data in source CRS
                        from rasterio.transform import array_bounds
                        window_bounds = array_bounds(
                            band_array.shape[0],
                            band_array.shape[1],
                            window_transform
                        )
                        
                        logger.info(f"[NDVIComparison] {band_name} windowed shape: {band_array.shape}")
                        logger.info(f"[NDVIComparison] {band_name} windowed bounds: {window_bounds}")
                        
                        return {
                            'data': band_array,
                            'crs': src_crs,
                            'transform': window_transform,
                            'bounds': window_bounds,
                            'width': band_array.shape[1],
                            'height': band_array.shape[0],
                            'nodata': np.nan  # We use NaN for invalid pixels
                        }
            
            # Read both bands concurrently
            loop = asyncio.get_event_loop()
            red_future = loop.run_in_executor(_READ_POOL, read_band_with_metadata, red_url, "Red")
            nir_future = loop.run_in_executor(_READ_POOL, read_band_with_metadata, nir_url, "NIR")
            red_result, nir_result = await asyncio.gather(red_future, nir_future)
            
            # Verify both bands have same geospatial properties
            if red_result['crs'] != nir_result['crs']:
                raise ValueError(f"CRS mismatch: Red={red_result['crs']}, NIR={nir_result['crs']}")
            
            if red_result['data'].shape != nir_result['data'].shape:
                logger.warning(f"Shape mismatch: Red={red_result['data'].shape}, NIR={nir_result['data'].shape}; cropping to common size")
                h = min(red_result['data'].shape[0], nir_result['data'].shape[0])
                w = min(red_result['data'].shape[1], nir_result['data'].shape[1])
                red_result['data'] = red_result['data'][:h, :w]
                nir_result['data'] = nir_result['data'][:h, :w]
                red_result['height'] = nir_result['height'] = h
                red_result['width'] = nir_result['width'] = w
            
            logger.info(f"[NDVIComparison] ✅ Imagery fetched with geospatial metadata:")
            logger.info(f"  CRS: {red_result['crs']}")
            logger.info(f"  Red shape: {red_result['data'].shape}")
            logger.info(f"  NIR shape: {nir_result['data'].shape}")
            logger.info(f"  Transform: {red_result['transform']}")
            
            return {
                "red": red_result['data'],
                "nir": nir_result['data'],
                "crs": red_result['crs'],
                "transform": red_result['transform'],
                "bounds": red_result['bounds'],
                "width": red_result['width'],
                "height": red_result['height'],
                "nodata": red_result['nodata']
            }
            
        except Exception as e:
            logger.error(f"[NDVIComparison] Failed to fetch imagery: {e}", exc_info=True)
            raise Exception(f"Failed to fetch Sentinel-2 imagery: {str(e)}")
    
    def _calculate_ndvi(
        self,
        nir: np.ndarray,
        red: np.ndarray
    ) -> Tuple[np.ndarray, Dict[str, float]]:
        """
        Calculate NDVI from NIR and Red bands.
        
        NDVI = (NIR - Red) / (NIR + Red)
        
        Uses plain numpy arrays with NaN for invalid pixels.
        """
        logger.info(f"[NDVIComparison] Calculating NDVI from bands of shape {nir.shape}")
        
        # Ensure arrays are writable float32
        nir = np.array(nir, dtype=np.float32, copy=True)
        red = np.array(red, dtype=np.float32, copy=True)
        
        # Initialize output array
        ndvi = np.full_like(nir, np.nan, dtype=np.float32)
        
        # Find valid pixels (not NaN in either band)
        valid_mask = ~(np.isnan(nir) | np.isnan(red))
        
        # Calculate denominator
        denominator = nir + red
        
        # Find pixels where we can actually calculate NDVI
        calc_mask = valid_mask & (denominator != 0)
        
        # Calculate NDVI only for valid pixels
        if np.any(calc_mask):
            ndvi[calc_mask] = (nir[calc_mask] - red[calc_mask]) / denominator[calc_mask]
        
        # Get valid NDVI values for statistics
        valid_ndvi = ndvi[~np.isnan(ndvi)]
        
        if len(valid_ndvi) > 0:
            # Clip to valid NDVI range
            valid_ndvi = np.clip(valid_ndvi, -1, 1)
            
            stats = {
                "mean": float(np.mean(valid_ndvi)),
                "median": float(np.median(valid_ndvi)),
                "std": float(np.std(valid_ndvi)),
                "min": float(np.min(valid_ndvi)),
                "max": float(np.max(valid_ndvi)),
                "count": int(len(valid_ndvi))
            }
        else:
            stats = {
                "mean": 0.0,
                "median": 0.0,
                "std": 0.0,
                "min": 0.0,
                "max": 0.0,
                "count": 0
            }
        
        logger.info(f"[NDVIComparison] NDVI calculated: mean={stats['mean']:.3f}, "
                   f"range=[{stats['min']:.3f}, {stats['max']:.3f}], "
                   f"valid_pixels={stats['count']}")
        
        return ndvi, stats
    
    def _align_rasters_geospatial(
        self,
        earlier_data: Dict[str, Any],
        later_data: Dict[str, Any],
        bbox_wgs84: Dict[str, float],
        target_resolution: int
    ) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        """
        Align two raster datasets to a common geographic grid using proper geospatial reprojection.
        
        Uses rasterio.warp.reproject() to ensure geographically accurate alignment.
        
        Args:
            earlier_data: Dictionary with 'red', 'nir', 'crs', 'transform', 'bounds' from earlier date
            later_data: Dictionary with 'red', 'nir', 'crs', 'transform', 'bounds' from later date
            bbox_wgs84: Target bounding box in WGS84 coordinates
            target_resolution: Target resolution in meters
            
        Returns:
            Tuple of (aligned_earlier, aligned_later) with identical geospatial properties
        """
        logger.info(f"[NDVIComparison] ===== GEOSPATIAL ALIGNMENT =====")
        logger.info(f"[NDVIComparison] Earlier data:")
        logger.info(f"  CRS: {earlier_data['crs']}")
        logger.info(f"  Shape: {earlier_data['red'].shape}")
        logger.info(f"  Bounds: {earlier_data['bounds']}")
        logger.info(f"[NDVIComparison] Later data:")
        logger.info(f"  CRS: {later_data['crs']}")
        logger.info(f"  Shape: {later_data['red'].shape}")
        logger.info(f"  Bounds: {later_data['bounds']}")
        
        # Step 1: Select common target CRS
        # Use UTM zone of the centroid for best projection properties
        center_lon = (bbox_wgs84['west'] + bbox_wgs84['east']) / 2
        center_lat = (bbox_wgs84['north'] + bbox_wgs84['south']) / 2
        
        # Calculate UTM zone
        utm_zone = int((center_lon + 180) / 6) + 1
        utm_crs = CRS.from_epsg(32600 + utm_zone if center_lat >= 0 else 32700 + utm_zone)
        
        logger.info(f"[NDVIComparison] Target CRS: {utm_crs} (UTM zone {utm_zone})")
        
        # Step 2: Reproject bbox to target CRS
        from rasterio.warp import transform_bounds as warp_bounds
        target_bounds = warp_bounds(
            CRS.from_epsg(4326),
            utm_crs,
            bbox_wgs84['west'], bbox_wgs84['south'],
            bbox_wgs84['east'], bbox_wgs84['north']
        )
        
        logger.info(f"[NDVIComparison] Target bounds (UTM): {target_bounds}")
        
        # Step 3: Calculate target transform and dimensions
        target_width = int((target_bounds[2] - target_bounds[0]) / target_resolution)
        target_height = int((target_bounds[3] - target_bounds[1]) / target_resolution)
        
        target_transform = transform_from_bounds(
            target_bounds[0], target_bounds[1],
            target_bounds[2], target_bounds[3],
            target_width, target_height
        )
        
        logger.info(f"[NDVIComparison] Target grid:")
        logger.info(f"  Width: {target_width} pixels")
        logger.info(f"  Height: {target_height} pixels")
        logger.info(f"  Resolution: {target_resolution}m")
        logger.info(f"  Transform: {target_transform}")
        
        # Step 4: Reproject earlier data to target grid
        logger.info(f"[NDVIComparison] Reprojecting earlier data...")
        
        earlier_red_aligned = np.empty((target_height, target_width), dtype=np.float32)
        earlier_nir_aligned = np.empty((target_height, target_width), dtype=np.float32)
        
        # Initialize with NaN
        earlier_red_aligned[:] = np.nan
        earlier_nir_aligned[:] = np.nan
        
        # Reproject Red band
        reproject(
            source=earlier_data['red'],
            destination=earlier_red_aligned,
            src_transform=earlier_data['transform'],
            src_crs=earlier_data['crs'],
            src_nodata=np.nan,
            dst_transform=target_transform,
            dst_crs=utm_crs,
            dst_nodata=np.nan,
            resampling=Resampling.bilinear  # Bilinear for continuous data
        )
        
        # Reproject NIR band
        reproject(
            source=earlier_data['nir'],
            destination=earlier_nir_aligned,
            src_transform=earlier_data['transform'],
            src_crs=earlier_data['crs'],
            src_nodata=np.nan,
            dst_transform=target_transform,
            dst_crs=utm_crs,
            dst_nodata=np.nan,
            resampling=Resampling.bilinear
        )
        
        earlier_valid = np.sum(~np.isnan(earlier_red_aligned))
        logger.info(f"[NDVIComparison] Earlier reprojected: {earlier_valid} valid pixels")
        
        # Step 5: Reproject later data to target grid
        logger.info(f"[NDVIComparison] Reprojecting later data...")
        
        later_red_aligned = np.empty((target_height, target_width), dtype=np.float32)
        later_nir_aligned = np.empty((target_height, target_width), dtype=np.float32)
        
        later_red_aligned[:] = np.nan
        later_nir_aligned[:] = np.nan
        
        # Reproject Red band
        reproject(
            source=later_data['red'],
            destination=later_red_aligned,
            src_transform=later_data['transform'],
            src_crs=later_data['crs'],
            src_nodata=np.nan,
            dst_transform=target_transform,
            dst_crs=utm_crs,
            dst_nodata=np.nan,
            resampling=Resampling.bilinear
        )
        
        # Reproject NIR band
        reproject(
            source=later_data['nir'],
            destination=later_nir_aligned,
            src_transform=later_data['transform'],
            src_crs=later_data['crs'],
            src_nodata=np.nan,
            dst_transform=target_transform,
            dst_crs=utm_crs,
            dst_nodata=np.nan,
            resampling=Resampling.bilinear
        )
        
        later_valid = np.sum(~np.isnan(later_red_aligned))
        logger.info(f"[NDVIComparison] Later reprojected: {later_valid} valid pixels")
        
        # Step 6: Calculate overlap statistics
        both_valid = ~(np.isnan(earlier_red_aligned) | np.isnan(later_red_aligned))
        overlap_pixels = np.sum(both_valid)
        overlap_percent = (overlap_pixels / (target_width * target_height) * 100)
        
        logger.info(f"[NDVIComparison] Overlap: {overlap_pixels} pixels ({overlap_percent:.1f}%)")
        
        # Step 7: Verify alignment
        logger.info(f"[NDVIComparison] ===== ALIGNMENT VERIFICATION =====")
        logger.info(f"  Shapes match: earlier={earlier_red_aligned.shape}, later={later_red_aligned.shape}")
        logger.info(f"  CRS match: {utm_crs} (both)")
        logger.info(f"  Transform match: {target_transform} (both)")
        logger.info(f"  Resolution match: {target_resolution}m (both)")
        logger.info(f"  Width match: {target_width} pixels (both)")
        logger.info(f"  Height match: {target_height} pixels (both)")
        logger.info(f"[NDVIComparison] ✅ GEOSPATIAL ALIGNMENT COMPLETE")
        
        if earlier_red_aligned.shape != later_red_aligned.shape:
            raise ValueError(
                f"Shape mismatch after reprojection: "
                f"earlier={earlier_red_aligned.shape}, later={later_red_aligned.shape}"
            )
        
        return (
            {
                'red': earlier_red_aligned,
                'nir': earlier_nir_aligned,
                'crs': utm_crs,
                'transform': target_transform,
                'bounds': target_bounds,
                'width': target_width,
                'height': target_height,
                'resolution': target_resolution
            },
            {
                'red': later_red_aligned,
                'nir': later_nir_aligned,
                'crs': utm_crs,
                'transform': target_transform,
                'bounds': target_bounds,
                'width': target_width,
                'height': target_height,
                'resolution': target_resolution
            }
        )
    
    def _generate_ndvi_overlay(
        self,
        ndvi: np.ndarray,
        label: str,
        comparison_id: str
    ) -> str:
        """Generate NDVI visualization overlay as PNG."""
        logger.info(f"[NDVIComparison] Generating {label} NDVI overlay")
        
        # Ensure we have a plain writable array
        ndvi_data = np.array(ndvi, dtype=np.float32, copy=True)
        
        # Replace NaN with 0 for visualization
        ndvi_data = np.nan_to_num(ndvi_data, nan=0.0)
        
        # Normalize NDVI to 0-255 range
        ndvi_norm = np.clip((ndvi_data + 1) / 2 * 255, 0, 255).astype(np.uint8)
        
        # Apply colormap (green for high NDVI, red for low)
        colored = np.zeros((*ndvi_data.shape, 4), dtype=np.uint8)
        
        # Green channel increases with NDVI
        colored[:, :, 1] = ndvi_norm
        # Red channel decreases with NDVI
        colored[:, :, 0] = 255 - ndvi_norm
        # Alpha channel
        colored[:, :, 3] = 180  # Semi-transparent
        
        # Create PIL image
        image = Image.fromarray(colored, mode='RGBA')
        
        # Save to cache
        filepath = os.path.join(self.cache_dir, f"{comparison_id}_{label}.png")
        image.save(filepath)
        
        logger.info(f"[NDVIComparison] Overlay saved: {filepath}")
        
        return filepath
    
    def _generate_change_overlay(
        self,
        change: np.ndarray,
        comparison_id: str
    ) -> str:
        """Generate change visualization overlay."""
        logger.info(f"[NDVIComparison] Generating change overlay")
        
        # Ensure writable array
        change_data = np.array(change, dtype=np.float32, copy=True)
        
        # Replace NaN with 0
        change_data = np.nan_to_num(change_data, nan=0.0)
        
        # Normalize change to -1 to +1 range
        change_norm = np.clip(change_data, -1, 1)
        
        # Only real changes (|NDVI change| > 0.1) are coloured; everything else stays fully transparent
        # so the satellite photo underneath is not darkened.
        colored = np.zeros((*change_data.shape, 4), dtype=np.uint8)
        strength = np.clip((np.abs(change_norm) - 0.10) / 0.30, 0, 1)   # 0 at 0.10, 1 at 0.40+
        alpha = (130 + 120 * strength).astype(np.uint8)

        gain_mask = change_norm > 0.10
        loss_mask = change_norm < -0.10
        colored[gain_mask] = np.stack([np.full(gain_mask.sum(), 30), np.full(gain_mask.sum(), 255), np.full(gain_mask.sum(), 90), alpha[gain_mask]], axis=1)
        colored[loss_mask] = np.stack([np.full(loss_mask.sum(), 255), np.full(loss_mask.sum(), 40), np.full(loss_mask.sum(), 40), alpha[loss_mask]], axis=1)

        # Create PIL image
        image = Image.fromarray(colored, mode='RGBA')
        # Same size as the satellite photos (1000x1000) so it lines up exactly
        image = image.resize((1000, 1000), Image.NEAREST)
        
        # Save to cache
        filepath = os.path.join(self.cache_dir, f"{comparison_id}_change.png")
        image.save(filepath)
        
        logger.info(f"[NDVIComparison] Change overlay saved: {filepath}")
        
        return filepath
    
    def _update_progress(self, comparison_id: str, progress: int, message: str):
        """Update comparison progress."""
        if comparison_id in self.comparisons:
            self.comparisons[comparison_id]["progress"] = progress
            self.comparisons[comparison_id]["message"] = message
            logger.info(f"[NDVIComparison] Progress {comparison_id}: {progress}% - {message}")
    
    def get_status(self, comparison_id: str) -> Dict[str, Any]:
        """Get comparison status."""
        if comparison_id not in self.comparisons:
            return {
                "success": False,
                "message": "Comparison not found",
                "status": "not_found"
            }
        
        comp = self.comparisons[comparison_id]
        return {
            "success": True,
            "comparisonId": comparison_id,
            "status": comp["status"],
            "progress": comp["progress"],
            "message": comp["message"],
            "error": comp.get("error")
        }
    
    def get_result(self, comparison_id: str) -> Dict[str, Any]:
        """Get comparison result."""
        if comparison_id not in self.comparisons:
            return {
                "success": False,
                "message": "Comparison not found"
            }
        
        comp = self.comparisons[comparison_id]
        
        if comp["status"] != "completed":
            return {
                "success": False,
                "message": f"Comparison status: {comp['status']}"
            }
        
        return {
            "success": True,
            **comp["result"]
        }
    
    def get_overlay(self, comparison_id: str, overlay_type: str) -> Optional[str]:
        """Get overlay file path."""
        filepath = os.path.join(self.cache_dir, f"{comparison_id}_{overlay_type}.png")
        
        if os.path.exists(filepath):
            return filepath
        
        return None


# Singleton instance
ndvi_comparison_service = NDVIComparisonService()
