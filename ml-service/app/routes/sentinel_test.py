"""
Sentinel Hub Process API Connectivity Test Route

Test endpoint to verify Copernicus Data Space authentication and
Sentinel-2 band data retrieval for Coorg region.
"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from typing import Optional, List, Tuple
from datetime import datetime, timedelta
import logging

from app.services.sentinel_hub import sentinel_hub_service

router = APIRouter(prefix="/sentinel-test", tags=["sentinel-test"])
logger = logging.getLogger(__name__)


class SentinelTestRequest(BaseModel):
    """Request model for Sentinel Hub connectivity test"""
    bbox: Optional[List[float]] = Field(
        None,
        description="Bounding box [west, south, east, north] in EPSG:4326. Defaults to Coorg region."
    )
    days_back: int = Field(
        30,
        ge=1,
        le=365,
        description="Number of days to look back for imagery (default: 30)"
    )
    width: int = Field(
        256,
        ge=64,
        le=2048,
        description="Output image width in pixels"
    )
    height: int = Field(
        256,
        ge=64,
        le=2048,
        description="Output image height in pixels"
    )
    max_cloud_coverage: float = Field(
        30.0,
        ge=0.0,
        le=100.0,
        description="Maximum cloud coverage percentage"
    )


class SentinelTestResponse(BaseModel):
    """Response model for Sentinel Hub connectivity test"""
    success: bool
    message: str
    api_status: str
    acquisition_date: Optional[str] = None
    bands_retrieved: List[str]
    band_statistics: dict
    metadata: dict


@router.post("/fetch-bands", response_model=SentinelTestResponse)
async def test_sentinel_hub_fetch(request: SentinelTestRequest):
    """
    Test Sentinel Hub Process API connectivity by fetching B04 and B08 bands.
    
    This endpoint:
    1. Authenticates with Copernicus Data Space using OAuth
    2. Requests Sentinel-2 L2A data for specified area and time range
    3. Retrieves Band 4 (Red) and Band 8 (NIR) pixel data
    4. Returns validation statistics and metadata
    
    Default test area: Coorg region, Karnataka, India
    """
    try:
        # Use provided bbox or default to Coorg region
        # Coorg approximate bounds: 75.4°E to 76.1°E, 12.1°N to 12.6°N
        if request.bbox:
            if len(request.bbox) != 4:
                raise HTTPException(
                    status_code=400,
                    detail="bbox must contain exactly 4 values: [west, south, east, north]"
                )
            west, south, east, north = request.bbox
            
            # Validate bbox
            if west >= east or south >= north:
                raise HTTPException(
                    status_code=400,
                    detail="Invalid bbox: west must be < east and south must be < north"
                )
            
            bbox = (west, south, east, north)
            location_name = "Custom Location"
        else:
            # Default: Coorg region center with ~10km buffer
            # Center: approximately (12.42, 75.74)
            bbox = (75.69, 12.37, 75.79, 12.47)
            location_name = "Coorg, Karnataka"
        
        # Calculate time range
        end_date = datetime.now()
        start_date = end_date - timedelta(days=request.days_back)
        
        time_range = (
            start_date.strftime('%Y-%m-%d'),
            end_date.strftime('%Y-%m-%d')
        )
        
        logger.info(
            f"[SentinelTest] Starting fetch test for {location_name}. "
            f"bbox={bbox}, time_range={time_range}"
        )
        
        # Fetch Sentinel-2 bands
        result = await sentinel_hub_service.fetch_sentinel2_bands(
            bbox=bbox,
            time_range=time_range,
            bands=['B04', 'B08'],
            width=request.width,
            height=request.height,
            max_cloud_coverage=request.max_cloud_coverage
        )
        
        # Calculate band statistics
        band_stats = {}
        for band_name, band_array in result['bands'].items():
            # Filter out nodata values (0 typically indicates nodata in Sentinel-2)
            valid_pixels = band_array[band_array > 0]
            
            band_stats[band_name] = {
                "shape": list(band_array.shape),
                "dtype": str(band_array.dtype),
                "min": int(band_array.min()),
                "max": int(band_array.max()),
                "mean": float(band_array.mean()),
                "valid_pixels": int(len(valid_pixels)),
                "total_pixels": int(band_array.size),
                "valid_percentage": round(100 * len(valid_pixels) / band_array.size, 2)
            }
        
        logger.info(
            f"[SentinelTest] Test successful. Retrieved {len(result['bands'])} bands. "
            f"B04 valid: {band_stats['B04']['valid_percentage']}%, "
            f"B08 valid: {band_stats['B08']['valid_percentage']}%"
        )
        
        return SentinelTestResponse(
            success=True,
            message=f"Successfully retrieved Sentinel-2 bands for {location_name}",
            api_status="operational",
            acquisition_date=result.get('acquisition_date'),
            bands_retrieved=list(result['bands'].keys()),
            band_statistics=band_stats,
            metadata={
                "location": location_name,
                "bbox": bbox,
                "time_range": time_range,
                "dimensions": result['metadata']['dimensions'],
                "crs": result['metadata']['crs'],
                "max_cloud_coverage": request.max_cloud_coverage
            }
        )
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[SentinelTest] Test failed: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"Sentinel Hub test failed: {str(e)}"
        )


@router.get("/health")
async def sentinel_test_health():
    """Health check for Sentinel test service"""
    return {
        "status": "ok",
        "service": "sentinel-hub-test",
        "description": "Copernicus Data Space Sentinel Hub Process API test endpoint"
    }
