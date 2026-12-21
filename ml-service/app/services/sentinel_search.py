"""
Sentinel-2 Satellite Product Search Service

Uses Copernicus Data Space STAC API to search for real Sentinel-2 imagery.
Supports global locations and returns actual satellite products with metadata.
"""

import httpx
import logging
from typing import List, Dict, Any, Optional
from datetime import datetime, timedelta
from concurrent.futures import ThreadPoolExecutor

_AOI_POOL = ThreadPoolExecutor(max_workers=12)

logger = logging.getLogger(__name__)


class SentinelSearchService:
    """
    Service for searching Sentinel-2 satellite products using Copernicus STAC API.
    """
    
    def __init__(self):
        # Microsoft Planetary Computer STAC API (more reliable than Copernicus for search)
        self.stac_url = "https://planetarycomputer.microsoft.com/api/stac/v1"
        self.collection_id = "sentinel-2-l2a"
        logger.info("[SentinelSearch] Service initialized with Microsoft Planetary Computer STAC API")
    
    async def search_products(
        self,
        latitude: float,
        longitude: float,
        start_date: str,
        end_date: str,
        max_cloud_cover: float = 30.0,
        limit: int = 20,
        aoi: Optional[List[float]] = None
    ) -> Dict[str, Any]:
        """
        Search for Sentinel-2 products covering a location within a date range.
        
        Args:
            latitude: Location latitude (-90 to 90)
            longitude: Location longitude (-180 to 180)
            start_date: Start date (ISO format: YYYY-MM-DD)
            end_date: End date (ISO format: YYYY-MM-DD)
            max_cloud_cover: Maximum cloud coverage percentage (0-100)
            limit: Maximum number of products to return
            
        Returns:
            Dictionary with success status, products list, and metadata
        """
        logger.info(
            f"[SentinelSearch] Searching products: "
            f"location=({latitude}, {longitude}), "
            f"dates={start_date} to {end_date}, "
            f"max_cloud={max_cloud_cover}%"
        )
        
        # 15-minute cache: repeating the same search is instant
        import time as _time
        cache_key = (round(latitude, 4), round(longitude, 4), start_date.split('T')[0], end_date.split('T')[0], max_cloud_cover, limit,
                     tuple(round(x, 4) for x in aoi) if aoi else None)
        cache = getattr(self, "_search_cache", None)
        if cache is None:
            cache = self._search_cache = {}
        hit = cache.get(cache_key)
        if hit and _time.time() - hit[0] < 900:
            logger.info("[SentinelSearch] Cache hit - returning saved search result")
            return hit[1]

        result = await self._search_products_uncached(latitude, longitude, start_date, end_date, max_cloud_cover, limit, aoi)
        if result.get("success") and result.get("count", 0) > 0:
            cache[cache_key] = (_time.time(), result)
        return result

    async def _search_products_uncached(self, latitude, longitude, start_date, end_date, max_cloud_cover, limit, aoi=None):
        try:
            # Create a bounding box around the point (±0.05 degrees ~ 5km)
            # Larger bbox ensures we catch products at tile boundaries
            bbox = [
                longitude - 0.05,  # west
                latitude - 0.05,   # south
                longitude + 0.05,  # east
                latitude + 0.05    # north
            ]
            if aoi and len(aoi) == 4:
                bbox = [float(x) for x in aoi]   # the exact area the user chose (e.g. drawn on the map)
            
            # Normalize dates - strip time if present, ensuring we only have YYYY-MM-DD
            start_date_normalized = start_date.split('T')[0] if 'T' in start_date else start_date
            end_date_normalized = end_date.split('T')[0] if 'T' in end_date else end_date
            
            # STAC search request - simplified format for Copernicus compatibility
            # Request more products since we filter cloud cover client-side
            # STAC returns products sorted by relevance, not cloud cover
            search_params = {
                "collections": [self.collection_id],
                "bbox": bbox,
                "datetime": f"{start_date_normalized}T00:00:00Z/{end_date_normalized}T23:59:59Z",
                "limit": max(limit * 2, 20),  # cloud filter is applied by the server, so a short list is enough
                # Let the server drop cloudy scenes so the limit is not wasted on them
                "query": {"eo:cloud_cover": {"lt": max_cloud_cover}}
            }
            
            # Note: Copernicus STAC might not support query filters in POST body
            # We'll filter cloud cover client-side after getting results
            
            async with httpx.AsyncClient(timeout=25.0) as client:
                logger.info(f"[SentinelSearch] Requesting from {self.stac_url}/search")
                logger.info(f"[SentinelSearch] Search params: {search_params}")

                try:
                    response = await client.post(
                        f"{self.stac_url}/search",
                        json=search_params,
                        headers={"Content-Type": "application/json"}
                    )
                except httpx.TimeoutException:
                    logger.warning("[SentinelSearch] Search timed out after 25s - retrying once")
                    response = await client.post(
                        f"{self.stac_url}/search",
                        json=search_params,
                        headers={"Content-Type": "application/json"}
                    )

                if response.status_code >= 400 and "query" in search_params:
                    # Server did not accept the cloud filter - retry plain (we filter cloud client-side anyway)
                    logger.warning(f"[SentinelSearch] Search with cloud filter failed ({response.status_code}): "
                                   f"{response.text[:300]} - retrying without it")
                    search_params.pop("query", None)
                    response = await client.post(
                        f"{self.stac_url}/search",
                        json=search_params,
                        headers={"Content-Type": "application/json"}
                    )

                logger.info(f"[SentinelSearch] Response status: {response.status_code}")
                
                response.raise_for_status()
                data = response.json()
            
            features = data.get("features", [])
            logger.info(f"[SentinelSearch] Found {len(features)} products (before cloud filter)")
            
            # Extract and format product information, applying cloud cover filter client-side
            products = []
            for feature in features:
                try:
                    properties = feature.get("properties", {})
                    cloud_cover = properties.get("eo:cloud_cover", properties.get("cloudCover", 100))
                    
                    # Skip if cloud cover exceeds limit
                    if cloud_cover > max_cloud_cover:
                        continue
                    
                    product = {
                        "id": feature.get("id"),
                        "acquisitionDate": properties.get("datetime"),
                        "cloudCover": cloud_cover,
                        "platform": properties.get("platform", "Sentinel-2"),
                        "processingLevel": properties.get("processing:level", "L2A"),
                        "bbox": feature.get("bbox"),
                        "_geom": feature.get("geometry"),
                        "assets": feature.get("assets", {}),
                        "links": feature.get("links", [])
                    }
                    
                    products.append(product)
                    
                except Exception as e:
                    logger.warning(f"[SentinelSearch] Failed to parse product: {e}")
                    continue
            
            # Sort by cloud cover (ascending) and date (descending)
            # Scenes whose footprint fully covers the area come first (tile-edge scenes can miss it)
            def covers_area(p):
                pb = p.get("bbox")
                if not pb or len(pb) < 4:
                    return False
                return pb[0] <= bbox[0] and pb[1] <= bbox[1] and pb[2] >= bbox[2] and pb[3] >= bbox[3]

            # Instant check (no network): how much of the area lies inside the scene's real data footprint
            for p in products:
                p["footprintCoverage"] = self._footprint_coverage(p.pop("_geom", None), bbox)
                if p["footprintCoverage"] is not None:
                    p["validCoverage"] = round(p["footprintCoverage"], 1)

            products.sort(key=lambda p: (p.get("footprintCoverage") is not None and p["footprintCoverage"] < 97.0, not covers_area(p), p["cloudCover"], -self._parse_date(p["acquisitionDate"]).timestamp()))

            # Measure clouds and missing data INSIDE the analysis area (the tile-wide % can be very misleading).
            # Strictly time-boxed: if it is slow, we simply keep the normal ordering.
            candidates = products[:6]
            try:
                import asyncio
                loop = asyncio.get_running_loop()
                tasks = [asyncio.ensure_future(loop.run_in_executor(_AOI_POOL, self._measure_aoi, p, bbox)) for p in candidates]
                done, pending = await asyncio.wait(tasks, timeout=10.0)
                for t in pending:
                    t.cancel()
                if pending:
                    logger.warning(f"[SentinelSearch] AOI check: {len(pending)} of {len(tasks)} scenes timed out, skipped")
                for p, t in zip(candidates, tasks):
                    if t in done and not t.cancelled() and t.exception() is None and t.result():
                        m = t.result()
                        p["tileCloudCover"] = p["cloudCover"]
                        p["cloudCover"] = round(m["cloud"], 1)
                        p["validCoverage"] = round(min(m["valid"], p.get("footprintCoverage") if p.get("footprintCoverage") is not None else 100.0), 1)
                        logger.info(f"[SentinelSearch] AOI check {p['id'][-28:]}: cloud {m['cloud']:.1f}% valid {m['valid']:.1f}% (tile said {p['tileCloudCover']:.1f}%)")
                measured = [p for p in candidates if "validCoverage" in p]
                measured = [p for p in measured if "tileCloudCover" in p] or []
                if measured:
                    full = [p for p in measured if p["validCoverage"] >= 97.0]
                    pool = full if full else measured
                    rest = [p for p in products if p not in pool]
                    pool.sort(key=lambda p: (round(p["cloudCover"] / 3.0), -self._parse_date(p["acquisitionDate"]).timestamp()))
                    products = pool + rest
            except Exception as e:
                logger.warning(f"[SentinelSearch] AOI cloud check skipped: {e}")
            
            # Trim to requested limit after filtering
            products = products[:limit]
            
            logger.info(f"[SentinelSearch] ✅ Processed {len(products)} valid products (after cloud filtering and limit)")
            
            if products:
                logger.info(f"[SentinelSearch] Best product: id={products[0]['id']}, "
                           f"date={products[0]['acquisitionDate'][:10]}, "
                           f"cloud={products[0]['cloudCover']:.1f}%")
            
            return {
                "success": True,
                "products": products,
                "count": len(products),
                "search_params": {
                    "latitude": latitude,
                    "longitude": longitude,
                    "start_date": start_date,
                    "end_date": end_date,
                    "max_cloud_cover": max_cloud_cover
                },
                "data_source": "Microsoft Planetary Computer STAC API"
            }
            
        except httpx.HTTPStatusError as e:
            error_msg = f"STAC API error: {e.response.status_code}"
            logger.error(f"[SentinelSearch] ❌ {error_msg}")
            logger.error(f"[SentinelSearch] Response: {e.response.text[:500]}")
            
            return {
                "success": False,
                "products": [],
                "count": 0,
                "message": f"Failed to search satellite products: {error_msg}",
                "error": error_msg
            }
            
        except httpx.TimeoutException:
            error_msg = "STAC API request timed out"
            logger.error(f"[SentinelSearch] ❌ {error_msg}")
            
            return {
                "success": False,
                "products": [],
                "count": 0,
                "message": "Satellite search timed out. Please try again.",
                "error": error_msg
            }
            
        except Exception as e:
            error_msg = str(e)
            logger.error(f"[SentinelSearch] ❌ Unexpected error: {error_msg}", exc_info=True)
            
            return {
                "success": False,
                "products": [],
                "count": 0,
                "message": f"Failed to search satellite products: {error_msg}",
                "error": error_msg
            }
    
    @staticmethod
    def _footprint_coverage(geom, bbox):
        """% of the area (bbox) that falls inside the scene's footprint polygon. None if unknown."""
        try:
            if not geom:
                return None
            polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
            rings = [poly[0] for poly in polys]
            def inside(x, y):
                for ring in rings:
                    c = False
                    j = len(ring) - 1
                    for i in range(len(ring)):
                        xi, yi = ring[i][0], ring[i][1]
                        xj, yj = ring[j][0], ring[j][1]
                        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi:
                            c = not c
                        j = i
                    if c:
                        return True
                return False
            n = 24
            hit = 0
            for a in range(n):
                for b in range(n):
                    x = bbox[0] + (bbox[2] - bbox[0]) * (a + 0.5) / n
                    y = bbox[1] + (bbox[3] - bbox[1]) * (b + 0.5) / n
                    if inside(x, y):
                        hit += 1
            return 100.0 * hit / (n * n)
        except Exception:
            return None

    def _measure_aoi(self, product: Dict[str, Any], bbox: List[float]) -> Optional[Dict[str, float]]:
        """Cloud % and valid-data % inside the analysis area, from the small SCL band."""
        try:
            import numpy as np
            import rasterio
            import planetary_computer as pc
            from rasterio.env import Env
            from rasterio.warp import transform_bounds
            from rasterio.windows import from_bounds, Window
            from rasterio.enums import Resampling
            href = (product.get("assets") or {}).get("SCL", {}).get("href")
            if not href:
                return None
            href = pc.sign(href)
            with Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_TIMEOUT='8', GDAL_HTTP_MAX_RETRY='1'):
                with rasterio.open(href) as src:
                    b = transform_bounds("EPSG:4326", src.crs, *bbox)
                    w = from_bounds(*b, transform=src.transform)
                    full = Window(0, 0, src.width, src.height)
                    w = w.intersection(full) if (w.col_off < 0 or w.row_off < 0 or
                                                 w.col_off + w.width > src.width or
                                                 w.row_off + w.height > src.height) else w
                    # fraction of the area that lies inside the raster at all
                    inside = (w.width * w.height) / max(1.0, (from_bounds(*b, transform=src.transform).width *
                                                              from_bounds(*b, transform=src.transform).height))
                    if w.width < 1 or w.height < 1:
                        return {"cloud": 100.0, "valid": 0.0}
                    scl = src.read(1, window=w, out_shape=(min(100, max(1, int(w.height))), min(100, max(1, int(w.width)))),
                                   resampling=Resampling.nearest)
            valid = scl != 0
            valid_frac = float(valid.mean()) * float(min(1.0, inside))
            cloudy = np.isin(scl, [3, 8, 9, 10])
            cloud_frac = float(cloudy[valid].mean()) if valid.any() else 1.0
            return {"cloud": float(cloud_frac * 100.0), "valid": float(valid_frac * 100.0)}
        except Exception as e:
            logger.warning(f"[SentinelSearch] AOI measure failed for {product.get('id')}: {e}")
            return None

    def _parse_date(self, date_str: str) -> datetime:
        """Parse ISO date string to datetime object."""
        try:
            return datetime.fromisoformat(date_str.replace('Z', '+00:00'))
        except:
            return datetime.now()
    
    async def get_product_details(self, product_id: str) -> Dict[str, Any]:
        """
        Get detailed information about a specific product.
        
        Args:
            product_id: Sentinel-2 product ID
            
        Returns:
            Dictionary with product details
        """
        logger.info(f"[SentinelSearch] Fetching details for product: {product_id}")
        
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.get(
                    f"{self.stac_url}/collections/{self.collection_id}/items/{product_id}"
                )
                response.raise_for_status()
                data = response.json()
            
            return {
                "success": True,
                "product": data
            }
            
        except Exception as e:
            logger.error(f"[SentinelSearch] Failed to fetch product details: {e}")
            return {
                "success": False,
                "message": f"Failed to fetch product details: {str(e)}",
                "error": str(e)
            }


# Singleton instance
sentinel_search_service = SentinelSearchService()
