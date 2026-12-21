"""
RGB Image Caching Service

LRU cache for RGB satellite images to eliminate duplicate requests
and improve loading performance.
"""

import hashlib
import logging
from typing import Optional
from functools import lru_cache
from datetime import datetime, timedelta

logger = logging.getLogger(__name__)


class RGBCacheManager:
    """
    Manages in-memory caching of RGB images.
    
    Cache strategy:
    - Key: product_id + bbox hash
    - TTL: 1 hour (3600 seconds)
    - Max size: 50 images (~200MB)
    - Eviction: LRU (Least Recently Used)
    """
    
    def __init__(self):
        self._cache = {}
        self._timestamps = {}
        self.max_size = 50
        self.ttl_seconds = 3600  # 1 hour
        logger.info("[RGB Cache] Cache manager initialized (max_size=50, TTL=1h)")
    
    def _generate_cache_key(self, product_id: str, bbox: dict) -> str:
        """
        Generate stable cache key from product_id and bbox.
        
        Args:
            product_id: Satellite product identifier
            bbox: Bounding box {west, south, east, north}
            
        Returns:
            Stable cache key string
        """
        # Round bbox to 6 decimals for stability
        bbox_str = f"{bbox['west']:.6f}_{bbox['south']:.6f}_{bbox['east']:.6f}_{bbox['north']:.6f}"
        bbox_hash = hashlib.md5(bbox_str.encode()).hexdigest()[:8]
        return f"{product_id}_{bbox_hash}"
    
    def get(self, product_id: str, bbox: dict) -> Optional[bytes]:
        """
        Retrieve cached image if available and not expired.
        
        Args:
            product_id: Satellite product identifier
            bbox: Bounding box dictionary
            
        Returns:
            PNG image bytes if cached and valid, None otherwise
        """
        cache_key = self._generate_cache_key(product_id, bbox)
        
        # Check if key exists
        if cache_key not in self._cache:
            logger.debug(f"[RGB Cache] MISS: {cache_key}")
            return None
        
        # Check TTL
        cached_time = self._timestamps.get(cache_key)
        if cached_time:
            age_seconds = (datetime.utcnow() - cached_time).total_seconds()
            if age_seconds > self.ttl_seconds:
                logger.info(f"[RGB Cache] EXPIRED: {cache_key} (age={age_seconds:.0f}s)")
                del self._cache[cache_key]
                del self._timestamps[cache_key]
                return None
        
        logger.info(f"[RGB Cache] ✅ HIT: {cache_key}")
        return self._cache[cache_key]
    
    def set(self, product_id: str, bbox: dict, image_bytes: bytes) -> None:
        """
        Store image in cache with LRU eviction if needed.
        
        Args:
            product_id: Satellite product identifier
            bbox: Bounding box dictionary
            image_bytes: PNG image bytes to cache
        """
        cache_key = self._generate_cache_key(product_id, bbox)
        
        # Evict oldest if at max size
        if len(self._cache) >= self.max_size:
            oldest_key = min(self._timestamps.keys(), key=lambda k: self._timestamps[k])
            logger.info(f"[RGB Cache] EVICT: {oldest_key} (cache full)")
            del self._cache[oldest_key]
            del self._timestamps[oldest_key]
        
        # Store image and timestamp
        self._cache[cache_key] = image_bytes
        self._timestamps[cache_key] = datetime.utcnow()
        
        size_mb = len(image_bytes) / (1024 * 1024)
        logger.info(f"[RGB Cache] STORE: {cache_key} ({size_mb:.2f} MB, total={len(self._cache)})")
    
    def clear(self) -> None:
        """Clear all cached images."""
        count = len(self._cache)
        self._cache.clear()
        self._timestamps.clear()
        logger.info(f"[RGB Cache] Cleared {count} cached images")
    
    def get_stats(self) -> dict:
        """Get cache statistics."""
        return {
            "cached_images": len(self._cache),
            "max_size": self.max_size,
            "ttl_seconds": self.ttl_seconds
        }


# Singleton instance
rgb_cache = RGBCacheManager()
