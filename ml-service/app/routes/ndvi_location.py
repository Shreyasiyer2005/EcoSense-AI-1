"""
Location-based NDVI API Routes

Endpoints for calculating NDVI at specific geographic locations
and retrieving overlay images for map visualization.
"""

from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from typing import Optional
import logging

from app.services.ndvi_location import ndvi_location_service

router = APIRouter(prefix="/ndvi-location", tags=["ndvi-location"])
logger = logging.getLogger(__name__)


class NDVILocationRequest(BaseModel):
    """Request model for location-based NDVI calculation"""
    latitude: float = Field(..., ge=-90, le=90, description="Location latitude in degrees")
    longitude: float = Field(..., ge=-180, le=180, description="Location longitude in degrees")
    location_name: Optional[str] = Field(None, description="Optional location name")
    buffer_km: float = Field(5.0, gt=0, le=50, description="Buffer around point in kilometers")
    days_back: int = Field(30, ge=1, le=365, description="Days to look back for imagery")
    max_cloud_coverage: float = Field(30.0, ge=0, le=100, description="Max cloud coverage %")
    image_size: int = Field(512, ge=256, le=2048, description="Output image size in pixels")


class NDVILocationResponse(BaseModel):
    """Response model for location-based NDVI calculation"""
    success: bool
    ndvi_statistics: Optional[dict] = None
    vegetation_categories: Optional[dict] = None
    location: dict
    overlay_url: Optional[str] = None
    overlay_bounds: Optional[dict] = None
    acquisition_info: Optional[dict] = None
    processing_metadata: Optional[dict] = None
    message: str
    error: Optional[str] = None


# In-memory cache for overlay images (keyed by location hash)
# In production, use Redis or similar
_overlay_cache: dict = {}


def _generate_cache_key(lat: float, lon: float, buffer: float) -> str:
    """Generate cache key for location"""
    return f"{lat:.4f}_{lon:.4f}_{buffer:.1f}"


@router.post("/calculate", response_model=NDVILocationResponse)
async def calculate_location_ndvi(request: NDVILocationRequest):
    """
    Calculate NDVI for a specific geographic location.
    
    This endpoint:
    1. Fetches Sentinel-2 L2A data (B04 Red, B08 NIR) for the location
    2. Calculates NDVI: (NIR - Red) / (NIR + Red)
    3. Generates color-coded PNG overlay
    4. Returns statistics and overlay URL
    
    The overlay can be retrieved using the /overlay/{cache_key} endpoint.
    """
    try:
        logger.info(
            f"[NDVI Location API] Request received: "
            f"lat={request.latitude}, lon={request.longitude}, "
            f"buffer={request.buffer_km}km, name={request.location_name}"
        )
        
        # Calculate NDVI
        result = await ndvi_location_service.calculate_location_ndvi(
            latitude=request.latitude,
            longitude=request.longitude,
            location_name=request.location_name,
            buffer_km=request.buffer_km,
            days_back=request.days_back,
            max_cloud_coverage=request.max_cloud_coverage,
            image_size=request.image_size
        )
        
        if not result['success']:
            # Return failure response with appropriate status code
            status_code = 404 if result.get('error') == 'insufficient_data' else 500
            
            return NDVILocationResponse(
                success=False,
                location=result['location'],
                message=result['message'],
                error=result.get('error', 'unknown_error')
            )
        
        # Cache overlay image
        cache_key = _generate_cache_key(
            request.latitude,
            request.longitude,
            request.buffer_km
        )
        _overlay_cache[cache_key] = {
            'image': result['overlay_image'],
            'bounds': result['overlay_bounds']
        }
        
        logger.info(
            f"[NDVI Location API] Success: {result['location']['name']}. "
            f"Mean NDVI: {result['ndvi_statistics']['mean']:.3f}. "
            f"Cache key: {cache_key}"
        )
        
        # Return response
        return NDVILocationResponse(
            success=True,
            ndvi_statistics=result['ndvi_statistics'],
            vegetation_categories=result['vegetation_categories'],
            location=result['location'],
            overlay_url=f"/ndvi-location/overlay/{cache_key}",
            overlay_bounds=result['overlay_bounds'],
            acquisition_info=result['acquisition_info'],
            processing_metadata=result['processing_metadata'],
            message=result['message']
        )
        
    except Exception as e:
        logger.error(f"[NDVI Location API] Unexpected error: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"NDVI calculation failed: {str(e)}"
        )


@router.get("/overlay/{cache_key}")
async def get_overlay_image(cache_key: str):
    """
    Retrieve cached NDVI overlay image.
    
    Returns PNG image with geographic bounds in response headers.
    Headers:
        - X-Overlay-West: Western bound in degrees
        - X-Overlay-South: Southern bound in degrees
        - X-Overlay-East: Eastern bound in degrees
        - X-Overlay-North: Northern bound in degrees
    """
    if cache_key not in _overlay_cache:
        raise HTTPException(
            status_code=404,
            detail=f"Overlay not found for cache key: {cache_key}"
        )
    
    cached = _overlay_cache[cache_key]
    image_data = cached['image']
    bounds = cached['bounds']
    
    # Reset BytesIO position
    image_data.seek(0)
    
    logger.info(f"[NDVI Location API] Serving overlay: {cache_key}")
    
    # Return image with bounds in headers
    return Response(
        content=image_data.read(),
        media_type="image/png",
        headers={
            'X-Overlay-West': str(bounds['west']),
            'X-Overlay-South': str(bounds['south']),
            'X-Overlay-East': str(bounds['east']),
            'X-Overlay-North': str(bounds['north']),
            'Cache-Control': 'public, max-age=3600'  # Cache for 1 hour
        }
    )


@router.get("/health")
async def ndvi_location_health():
    """Health check endpoint"""
    return {
        "status": "ok",
        "service": "ndvi-location",
        "description": "Location-based NDVI calculation with Sentinel-2 data"
    }


@router.post("/clear-cache")
async def clear_overlay_cache():
    """Clear cached overlay images (admin/testing endpoint)"""
    count = len(_overlay_cache)
    _overlay_cache.clear()
    logger.info(f"[NDVI Location API] Cache cleared: {count} entries removed")
    return {
        "status": "ok",
        "message": f"Cleared {count} cached overlays"
    }
