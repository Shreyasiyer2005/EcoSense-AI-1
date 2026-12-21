"""
NDVI Comparison API Routes

Endpoints for historical NDVI comparison between two dates.
"""

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from typing import Optional
import logging

from app.services.ndvi_comparison import ndvi_comparison_service

router = APIRouter(prefix="/ndvi", tags=["ndvi_comparison"])
logger = logging.getLogger(__name__)


class NDVIComparisonRequest(BaseModel):
    """Request model for NDVI comparison"""
    earlierProductId: str = Field(..., description="Sentinel-2 product ID for earlier date")
    earlierAcquisitionDate: str = Field(..., description="Earlier acquisition date (YYYY-MM-DD)")
    laterProductId: str = Field(..., description="Sentinel-2 product ID for later date")
    laterAcquisitionDate: str = Field(..., description="Later acquisition date (YYYY-MM-DD)")
    bbox: dict = Field(..., description="Bounding box {west, south, east, north}")
    locationName: Optional[str] = Field("Unknown", description="Location name")
    resolution: Optional[int] = Field(10, description="Resolution in meters (10, 20, or 60)")


class NDVIComparisonResponse(BaseModel):
    """Response model for NDVI comparison"""
    success: bool
    comparisonId: Optional[str] = None
    status: str
    message: str
    error: Optional[str] = None


@router.post("/compare-products", response_model=NDVIComparisonResponse)
async def compare_ndvi_products(request: NDVIComparisonRequest):
    """
    Compare NDVI between two Sentinel-2 products (by product ID).
    
    Fetches real imagery, calculates NDVI, and generates comparison results.
    Returns a comparison ID for tracking progress.
    """
    try:
        logger.info(
            f"[NDVI API] Comparison request: "
            f"location={request.locationName}, "
            f"earlier={request.earlierProductId} ({request.earlierAcquisitionDate}), "
            f"later={request.laterProductId} ({request.laterAcquisitionDate})"
        )
        
        result = await ndvi_comparison_service.start_comparison(
            earlier_product_id=request.earlierProductId,
            earlier_date=request.earlierAcquisitionDate,
            later_product_id=request.laterProductId,
            later_date=request.laterAcquisitionDate,
            bbox=request.bbox,
            location_name=request.locationName or "Unknown",
            resolution=request.resolution or 10
        )
        
        if not result['success']:
            logger.warning(f"[NDVI API] ⚠️ Comparison failed: {result.get('error')}")
        else:
            logger.info(f"[NDVI API] ✅ Comparison started: {result['comparisonId']}")
        
        return NDVIComparisonResponse(**result)
        
    except Exception as e:
        logger.error(f"[NDVI API] ❌ Unexpected error: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail=f"Failed to start NDVI comparison: {str(e)}"
        )


@router.get("/status/{comparison_id}")
async def get_comparison_status(comparison_id: str):
    """
    Get the status of an ongoing NDVI comparison.
    
    Returns current progress and status.
    """
    try:
        logger.info(f"[NDVI API] Status request: {comparison_id}")
        
        result = ndvi_comparison_service.get_status(comparison_id)
        
        if not result['success']:
            raise HTTPException(status_code=404, detail=result.get('message', 'Comparison not found'))
        
        return result
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[NDVI API] ❌ Error getting status: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to get comparison status: {str(e)}"
        )


@router.get("/result/{comparison_id}")
async def get_comparison_result(comparison_id: str):
    """
    Get the result of a completed NDVI comparison.
    
    Returns NDVI statistics, change analysis, and overlay URLs.
    """
    try:
        logger.info(f"[NDVI API] Result request: {comparison_id}")
        
        result = ndvi_comparison_service.get_result(comparison_id)
        
        if not result['success']:
            raise HTTPException(status_code=404, detail=result.get('message', 'Result not available'))
        
        logger.info(f"[NDVI API] ✅ Result retrieved: {comparison_id}")
        
        return result
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[NDVI API] ❌ Error getting result: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to get comparison result: {str(e)}"
        )


@router.get("/overlay/{comparison_id}/{overlay_type}")
async def get_comparison_overlay(comparison_id: str, overlay_type: str):
    """
    Get the overlay image for a comparison.
    
    overlay_type: 'earlier', 'later', or 'change'
    """
    try:
        logger.info(f"[NDVI API] Overlay request: {comparison_id}/{overlay_type}")
        
        if overlay_type not in ['earlier', 'later', 'change']:
            raise HTTPException(status_code=400, detail="Invalid overlay type. Must be 'earlier', 'later', or 'change'")
        
        filepath = ndvi_comparison_service.get_overlay(comparison_id, overlay_type)
        
        if not filepath:
            raise HTTPException(status_code=404, detail="Overlay not found")
        
        return FileResponse(
            filepath,
            media_type="image/png",
            headers={"Cache-Control": "public, max-age=3600"}
        )
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[NDVI API] ❌ Error getting overlay: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to get overlay: {str(e)}"
        )


@router.get("/health")
async def health_check():
    """Health check endpoint for NDVI comparison service"""
    return {
        "status": "healthy",
        "service": "ndvi_comparison",
        "features": ["NDVI calculation", "Change detection", "Overlay generation"]
    }
