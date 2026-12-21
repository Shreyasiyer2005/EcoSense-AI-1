"""
Satellite Search API Routes

Endpoints for searching Sentinel-2 satellite products using Copernicus STAC API.
"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from typing import Optional, List
import logging

from app.services.sentinel_search import sentinel_search_service

router = APIRouter(prefix="/satellite", tags=["satellite"])
logger = logging.getLogger(__name__)


class SatelliteSearchRequest(BaseModel):
    """Request model for satellite product search"""
    latitude: float = Field(..., ge=-90, le=90, description="Location latitude in degrees")
    longitude: float = Field(..., ge=-180, le=180, description="Location longitude in degrees")
    startDate: Optional[str] = Field(None, description="Start date (YYYY-MM-DD)")
    endDate: Optional[str] = Field(None, description="End date (YYYY-MM-DD)")
    maxCloudCover: Optional[float] = Field(30.0, ge=0, le=100, description="Maximum cloud coverage percentage")
    limit: Optional[int] = Field(20, ge=1, le=100, description="Maximum number of results")
    aoi: Optional[List[float]] = Field(None, min_length=4, max_length=4, description="Exact area [west, south, east, north]")


class SatelliteSearchResponse(BaseModel):
    """Response model for satellite product search"""
    success: bool
    products: list
    count: int
    search_params: Optional[dict] = None
    data_source: Optional[str] = None
    message: Optional[str] = None
    error: Optional[str] = None


@router.post("/search", response_model=SatelliteSearchResponse)
async def search_satellite_products(request: SatelliteSearchRequest):
    """
    Search for Sentinel-2 satellite products covering a location.
    
    Uses Copernicus Data Space STAC API to find real satellite imagery.
    Returns products sorted by cloud cover (ascending) and date (descending).
    """
    try:
        logger.info(
            f"[Satellite API] Search request: "
            f"lat={request.latitude}, lon={request.longitude}, "
            f"dates={request.startDate} to {request.endDate}"
        )
        
        # Use provided dates or default to last 60 days
        from datetime import datetime, timedelta
        
        end_date = request.endDate or datetime.now().strftime("%Y-%m-%d")
        start_date = request.startDate or (datetime.now() - timedelta(days=60)).strftime("%Y-%m-%d")
        
        result = await sentinel_search_service.search_products(
            latitude=request.latitude,
            longitude=request.longitude,
            start_date=start_date,
            end_date=end_date,
            max_cloud_cover=request.maxCloudCover or 30.0,
            limit=request.limit or 20,
            aoi=request.aoi
        )
        
        if not result['success']:
            logger.warning(f"[Satellite API] ⚠️ Search failed: {result.get('error')}")
        else:
            logger.info(f"[Satellite API] ✅ Found {result['count']} products")
        
        return SatelliteSearchResponse(**result)
        
    except Exception as e:
        logger.error(f"[Satellite API] ❌ Unexpected error: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail=f"Failed to search satellite products: {str(e)}"
        )


@router.get("/product/{product_id}")
async def get_product_details(product_id: str):
    """
    Get detailed information about a specific Sentinel-2 product.
    """
    try:
        logger.info(f"[Satellite API] Product details request: {product_id}")
        
        result = await sentinel_search_service.get_product_details(product_id)
        
        if not result['success']:
            raise HTTPException(status_code=404, detail=result.get('message', 'Product not found'))
        
        return result
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[Satellite API] ❌ Error fetching product: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to fetch product details: {str(e)}"
        )


@router.get("/status")
async def get_satellite_status():
    """Health check endpoint for satellite search service"""
    return {
        "status": "healthy",
        "service": "satellite_search",
        "data_source": "Microsoft Planetary Computer STAC API",
        "api_url": "https://planetarycomputer.microsoft.com/api/stac/v1"
    }
