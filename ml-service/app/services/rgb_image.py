"""
RGB Satellite Image Service

Generates true-color RGB images from Sentinel-2 products using Planetary Computer.
Uses the same proven retrieval logic as NDVI comparison.
Implements LRU caching to eliminate duplicate requests and improve performance.
Implements cloud masking using SCL (Scene Classification Layer) for quality filtering.
"""

import httpx
import numpy as np
import rasterio
from rasterio.windows import from_bounds, Window
from rasterio.warp import transform_bounds
import planetary_computer as pc
from PIL import Image
import io
import time
import asyncio
import concurrent.futures
import logging
from typing import Dict, Any, Tuple, Optional

from app.services.rgb_cache import rgb_cache
from app.services.cloud_masking import cloud_masking_service

logger = logging.getLogger(__name__)


def _after_baseline(product_id: str) -> bool:
    """True for Sentinel-2 scenes acquired on/after 2022-01-25 (they carry a +1000 offset)."""
    import re
    m = re.search(r"MSIL2A_(\d{8})", product_id or "")
    return bool(m and m.group(1) >= "20220125")


class RGBImageService:
    """Generate RGB satellite images from Sentinel-2 products"""
    
    def __init__(self):
        self.stac_url = "https://planetarycomputer.microsoft.com/api/stac/v1"
        self._in_flight: Dict[str, "asyncio.Future"] = {}
        logger.info("[RGBImage] Service initialized")
    
    async def generate_rgb_image(
        self,
        product_id: str,
        bbox: Dict[str, float],
        width: int = 512,
        height: int = 512,
        apply_cloud_mask: bool = True
    ) -> bytes:
        """
        Generate a true-color RGB PNG image from Sentinel-2 product.
        
        Uses LRU cache to avoid regenerating identical images.
        Cache key: product_id + bbox hash
        TTL: 1 hour
        
        Args:
            product_id: Sentinel-2 product ID
            bbox: Bounding box {west, south, east, north} in WGS84
            width: Output image width in pixels
            height: Output image height in pixels
            
        Returns:
            PNG image as bytes
        """
        logger.info(f"[RGBImage] Request: {product_id}")
        logger.info(f"[RGBImage] BBox: {bbox}, Size: {width}x{height}")
        
        # Check cache first
        cached_image = rgb_cache.get(product_id, bbox)
        if cached_image:
            logger.info(f"[RGBImage] ✅ Returning cached image ({len(cached_image)} bytes)")
            return cached_image
        
        # Generate new image
        logger.info(f"[RGBImage] Cache miss - generating new image")
        
        # Share one in-flight job between identical simultaneous requests
        flight_key = f"{product_id}|{bbox['west']:.5f},{bbox['south']:.5f},{bbox['east']:.5f},{bbox['north']:.5f}|{width}x{height}"
        existing = self._in_flight.get(flight_key)
        if existing is not None:
            logger.info("[RGBImage] Identical request already running - waiting for it")
            return await asyncio.shield(existing)

        task = asyncio.ensure_future(self._generate_uncached(product_id, bbox, width, height, apply_cloud_mask))
        self._in_flight[flight_key] = task
        try:
            return await asyncio.shield(task)
        finally:
            if task.done():
                self._in_flight.pop(flight_key, None)

    async def _try_fast_render(self, product_id, bbox, width, height):
        """
        FAST PATH: ask Microsoft Planetary Computer's own data API to render the true-colour PNG
        on their servers (one small download instead of 4 raster reads from your laptop).
        Returns PNG bytes, or None if anything is wrong (caller then uses the local method).
        """
        try:
            url = (f"https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/"
                   f"{bbox['west']},{bbox['south']},{bbox['east']},{bbox['north']}/{width}x{height}.png")
            params = [
                ("collection", "sentinel-2-l2a"), ("item", product_id),
                ("assets", "B04"), ("assets", "B03"), ("assets", "B02"),
                ("rescale", "1000,3500" if _after_baseline(product_id) else "0,2500"), ("color_formula", "gamma RGB 1.4, sigmoidal RGB 3 0.35, saturation 1.2"),
            ]
            async with httpx.AsyncClient(timeout=20.0) as client:
                r = await client.get(url, params=params)
            if r.status_code == 200 and r.headers.get("content-type", "").startswith("image/") and len(r.content) > 3000:
                return r.content
            logger.warning(f"[RGBImage] Fast path not usable (HTTP {r.status_code}, {len(r.content)} bytes) - using local method")
        except Exception as e:
            logger.warning(f"[RGBImage] Fast path failed ({type(e).__name__}: {e}) - using local method")
        return None

    async def _generate_uncached(self, product_id, bbox, width, height, apply_cloud_mask):
        t_start = time.time()
        fast_png = await self._try_fast_render(product_id, bbox, width, height)
        if fast_png:
            logger.info(f"[RGBImage] FAST PATH ok in {time.time() - t_start:.1f}s ({len(fast_png)} bytes)")
            rgb_cache.set(product_id, bbox, fast_png)
            return fast_png
        try:
            # Get product metadata from STAC
            async with httpx.AsyncClient(timeout=30.0) as client:
                response = await client.get(
                    f"{self.stac_url}/collections/sentinel-2-l2a/items/{product_id}"
                )
                response.raise_for_status()
                item = response.json()

            # Sign the assets (blocking call -> run in a thread)
            signed_item = await asyncio.to_thread(pc.sign, item)

            red_url = signed_item["assets"]["B04"]["href"]
            green_url = signed_item["assets"]["B03"]["href"]
            blue_url = signed_item["assets"]["B02"]["href"]
            scl_url = signed_item["assets"]["SCL"]["href"]

            bounds = (bbox["west"], bbox["south"], bbox["east"], bbox["north"])

            # Read all bands IN PARALLEL in worker threads so the server stays responsive
            def read_window(url: str, as_float: bool):
                with rasterio.Env(
                    GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
                    CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
                    GDAL_HTTP_MULTIPLEX="YES",
                    GDAL_HTTP_MAX_RETRY="3",
                    GDAL_HTTP_RETRY_DELAY="1",
                    VSI_CACHE="TRUE",
                    GDAL_INGESTED_BYTES_AT_OPEN="65536",
                    CPL_VSIL_CURL_CACHE_SIZE="67108864",
                ):
                    with rasterio.open(url) as src:
                        bbox_in_src_crs = transform_bounds("EPSG:4326", src.crs, *bounds)
                        window = from_bounds(*bbox_in_src_crs, transform=src.transform)
                        col_off = max(0, int(window.col_off))
                        row_off = max(0, int(window.row_off))
                        clipped = Window(
                            col_off=col_off,
                            row_off=row_off,
                            width=min(int(window.width), src.width - col_off),
                            height=min(int(window.height), src.height - row_off),
                        )
                        if clipped.width <= 0 or clipped.height <= 0:
                            raise ValueError("Requested bbox does not intersect with imagery")
                        if as_float:
                            masked = src.read(1, window=clipped, masked=True)
                            arr = masked.astype(np.float32, copy=True)
                            arr[masked.mask] = 0
                            return arr
                        return src.read(1, window=clipped)

            def read_all():
                with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
                    futs = [ex.submit(read_window, u, True) for u in (red_url, green_url, blue_url)]
                    scl_fut = ex.submit(read_window, scl_url, False) if apply_cloud_mask else None
                    rgb = [f.result() for f in futs]
                    scl = None
                    if scl_fut is not None:
                        try:
                            scl = scl_fut.result()
                        except Exception as e:
                            logger.warning(f"[RGBImage] Failed to read SCL band: {e}")
                    return rgb, scl

            t_read = time.time()
            bands_data, scl_array = await asyncio.to_thread(read_all)
            logger.info(f"[RGBImage] Local method: bands downloaded in {time.time() - t_read:.1f}s")

            if scl_array is not None:
                from scipy.ndimage import zoom
                target_shape = bands_data[0].shape
                zoom_factors = (target_shape[0] / scl_array.shape[0],
                                target_shape[1] / scl_array.shape[1])
                scl_array = zoom(scl_array, zoom_factors, order=0)
                logger.info(f"[RGBImage] SCL shape after resampling: {scl_array.shape}")

            # Stack bands into RGB
            red_array, green_array, blue_array = bands_data
            
            # Ensure all bands have the same shape
            if not (red_array.shape == green_array.shape == blue_array.shape):
                raise ValueError(f"Band shapes don't match: R={red_array.shape}, G={green_array.shape}, B={blue_array.shape}")
            
            logger.info(f"[RGBImage] Band shape: {red_array.shape}")
            
            # Apply cloud masking if SCL available
            cloud_mask = None
            quality_metrics = None
            if apply_cloud_mask and scl_array is not None:
                cloud_mask = cloud_masking_service.create_cloud_mask(scl_array, include_snow_ice=True)
                quality_metrics = cloud_masking_service.get_quality_metrics(scl_array)
                
                logger.info(f"[RGBImage] Cloud masking: {quality_metrics['cloud_total']:.1f}% cloud, "
                          f"{quality_metrics['shadow']:.1f}% shadow, "
                          f"{quality_metrics['valid_data']:.1f}% valid")
                
                # Don't apply mask yet - we'll handle it during normalization
            
            # Normalize to 0-255 range with improved contrast stretching
            # Sentinel-2 L2A values are reflectance * 10000, typically 0-10000
            # Apply 2-98 percentile stretch for better contrast, excluding masked pixels
            def normalize_band_improved(band, mask=None):
                """
                Normalize band with percentile stretch, excluding masked pixels.
                Masked pixels are set to a neutral grey value instead of black.
                """
                # Identify valid pixels (non-zero AND not masked)
                if mask is not None:
                    valid_mask = (band > 0) & (~mask)
                else:
                    valid_mask = band > 0
                
                valid_pixels = band[valid_mask]
                
                if len(valid_pixels) < 100:  # Need at least 100 valid pixels
                    logger.warning(f"[RGBImage] Too few valid pixels ({len(valid_pixels)}), skipping normalization")
                    return np.zeros_like(band, dtype=np.uint8)
                
                # Calculate percentiles from valid pixels only
                p2 = np.percentile(valid_pixels, 2)
                p98 = np.percentile(valid_pixels, 98)
                
                logger.info(f"[RGBImage] Band percentiles: p2={p2:.1f}, p98={p98:.1f}")
                
                # Avoid division by zero
                if p98 - p2 < 1:
                    p98 = p2 + 1000  # Default range
                
                # Normalize valid pixels
                normalized = np.zeros_like(band, dtype=np.float32)
                normalized[valid_mask] = np.clip((band[valid_mask] - p2) / (p98 - p2) * 255, 0, 255)
                
                # For masked/invalid pixels, use transparency approach:
                # Since PNG doesn't support alpha in RGB mode, we'll set them to a recognizable color
                # Option 1: Set to 0 (black) - current behavior
                # Option 2: Set to 128 (grey) - makes masking visible
                # Option 3: Interpolate from neighbors (complex, may introduce artifacts)
                # We'll use Option 1 (black) but improve the overall contrast
                
                return normalized.astype(np.uint8)
            
            red_norm = normalize_band_improved(red_array, cloud_mask)
            green_norm = normalize_band_improved(green_array, cloud_mask)
            blue_norm = normalize_band_improved(blue_array, cloud_mask)
            
            # Stack into RGB image (height, width, 3)
            rgb_array = np.stack([red_norm, green_norm, blue_norm], axis=-1)
            
            logger.info(f"[RGBImage] RGB array shape: {rgb_array.shape}, dtype: {rgb_array.dtype}")
            
            # Create PIL Image
            img = Image.fromarray(rgb_array, mode='RGB')
            
            # Resize to requested dimensions
            if img.size != (width, height):
                img = img.resize((width, height), Image.Resampling.LANCZOS)
            
            # Convert to PNG bytes
            buffer = io.BytesIO()
            img.save(buffer, format='PNG', optimize=True)
            png_bytes = buffer.getvalue()
            
            logger.info(f"[RGBImage] ✅ Generated PNG: {len(png_bytes)} bytes, size: {img.size}, total {time.time() - t_start:.1f}s")
            
            # Cache the generated image
            rgb_cache.set(product_id, bbox, png_bytes)
            
            # Return image and quality metrics
            if quality_metrics:
                return (png_bytes, quality_metrics)
            else:
                return png_bytes
            
        except Exception as e:
            logger.error(f"[RGBImage] ❌ Failed to generate RGB image: {e}", exc_info=True)
            raise Exception(f"Failed to generate RGB image: {str(e)}")


# Singleton instance
rgb_image_service = RGBImageService()
