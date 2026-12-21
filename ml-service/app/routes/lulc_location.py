"""
Location-based LULC Classification API Routes

Endpoints for classifying land use/land cover at specific geographic locations
and retrieving overlay images for map visualization.
"""

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from typing import Optional
import logging

from app.services.lulc_location import lulc_location_service

router = APIRouter(prefix="/lulc-location", tags=["lulc-location"])
logger = logging.getLogger(__name__)


class LULCLocationRequest(BaseModel):
    """Request model for location-based LULC classification"""
    latitude: float = Field(..., ge=-90, le=90, description="Location latitude in degrees")
    longitude: float = Field(..., ge=-180, le=180, description="Location longitude in degrees")
    location_name: Optional[str] = Field(None, description="Optional location name")
    buffer_km: float = Field(5.0, gt=0, le=50, description="Buffer around point in kilometers")
    days_back: int = Field(30, ge=1, le=365, description="Days to look back for imagery")
    max_cloud_coverage: float = Field(30.0, ge=0, le=100, description="Max cloud coverage %")
    image_size: int = Field(512, ge=256, le=2048, description="Output image size in pixels")


class LULCLocationResponse(BaseModel):
    """Response model for location-based LULC classification"""
    success: bool
    statistics: Optional[dict] = None
    classes: Optional[dict] = None
    location: dict
    overlay_url: Optional[str] = None
    overlay_bounds: Optional[dict] = None
    acquisition_info: Optional[dict] = None
    processing_metadata: Optional[dict] = None
    message: str
    error: Optional[str] = None


# In-memory cache for overlay images
_overlay_cache: dict = {}


def _generate_cache_key(lat: float, lon: float, buffer: float) -> str:
    """Generate cache key for location"""
    return f"lulc_{lat:.4f}_{lon:.4f}_{buffer:.1f}"


@router.post("/calculate", response_model=LULCLocationResponse)
async def calculate_location_lulc(request: LULCLocationRequest):
    """
    Classify land use/land cover for a specific geographic location.
    
    This endpoint:
    1. Fetches Sentinel-2 L2A data (B02, B03, B04, B08, B11, B12) for the location
    2. Classifies land cover using rule-based spectral indices
    3. Generates color-coded PNG overlay
    4. Returns statistics, class distribution, and overlay URL
    
    The overlay can be retrieved using the /overlay/{cache_key} endpoint.
    """
    try:
        logger.info(
            f"[LULC Location API] Request received: "
            f"lat={request.latitude}, lon={request.longitude}, "
            f"buffer={request.buffer_km}km, name={request.location_name}"
        )
        
        # Calculate LULC
        result = await lulc_location_service.calculate_location_lulc(
            latitude=request.latitude,
            longitude=request.longitude,
            location_name=request.location_name,
            buffer_km=request.buffer_km,
            days_back=request.days_back,
            max_cloud_coverage=request.max_cloud_coverage,
            image_size=request.image_size
        )
        
        if not result['success']:
            # Return failure response
            return LULCLocationResponse(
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
        
        _overlay_cache[cache_key] = result['overlay_image']
        
        # Build response with overlay URL
        overlay_url = f"/lulc-location/overlay/{cache_key}"
        
        response = LULCLocationResponse(
            success=True,
            statistics=result['statistics'],
            classes=result['classes'],
            location=result['location'],
            overlay_url=overlay_url,
            overlay_bounds=result['overlay_bounds'],
            acquisition_info=result['acquisition_info'],
            processing_metadata=result.get('processing_metadata'),
            message=result['message']
        )
        
        logger.info(
            f"[LULC Location API] ✅ Classification complete. "
            f"Cache key: {cache_key}, Overlay URL: {overlay_url}"
        )
        
        return response
        
    except Exception as e:
        logger.error(f"[LULC Location API] Unexpected error: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail=f"LULC classification failed: {str(e)}"
        )


@router.get("/overlay/{cache_key}")
async def get_lulc_overlay(cache_key: str):
    """
    Retrieve cached LULC overlay image.
    
    Returns PNG image with geographic bounds in response headers.
    """
    if cache_key not in _overlay_cache:
        logger.warning(f"[LULC Location API] Cache key not found: {cache_key}")
        raise HTTPException(
            status_code=404,
            detail=f"Overlay not found for cache key: {cache_key}"
        )
    
    overlay_image = _overlay_cache[cache_key]
    overlay_image.seek(0)  # Reset BytesIO position
    
    logger.info(f"[LULC Location API] Serving overlay for cache key: {cache_key}")
    
    return StreamingResponse(
        overlay_image,
        media_type="image/png",
        headers={
            "Cache-Control": "public, max-age=3600",
            "Content-Disposition": f"inline; filename=lulc_{cache_key}.png"
        }
    )


@router.get("/classes")
async def get_lulc_classes():
    """Get land cover class definitions"""
    from app.services.land_cover import land_cover_classifier
    
    return {
        "success": True,
        "classes": land_cover_classifier.get_class_info(),
        "method": "rule-based spectral classification",
        "note": "This classifier uses spectral index thresholds, not a trained ML model."
    }
