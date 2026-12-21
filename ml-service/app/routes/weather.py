"""
Weather Data API Routes

Endpoints for fetching real-time environmental data using Open-Meteo API.
"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from typing import Optional
import logging

from app.services.weather import weather_service

router = APIRouter(prefix="/weather", tags=["weather"])
logger = logging.getLogger(__name__)


class WeatherRequest(BaseModel):
    """Request model for environmental weather data"""
    latitude: float = Field(..., ge=-90, le=90, description="Location latitude in degrees")
    longitude: float = Field(..., ge=-180, le=180, description="Location longitude in degrees")
    location_name: Optional[str] = Field(None, description="Optional location name")


class WeatherResponse(BaseModel):
    """Response model for environmental weather data"""
    success: bool
    location: dict
    data: Optional[dict] = None
    timestamp: Optional[str] = None
    data_source: Optional[str] = None
    message: str
    error: Optional[str] = None


@router.post("/environmental", response_model=WeatherResponse)
async def get_environmental_data(request: WeatherRequest):
    """
    Get current environmental data for a location.
    
    This endpoint fetches:
    - Temperature (°C) - current
    - Rainfall (mm) - 7-day accumulation
    - Soil moisture (m³/m³) - 0-1cm depth
    
    Data source: Open-Meteo API (free, global coverage)
    """
    try:
        logger.info(
            f"[Weather API] Request received: "
            f"lat={request.latitude}, lon={request.longitude}, "
            f"name={request.location_name}"
        )
        
        result = await weather_service.get_environmental_data(
            latitude=request.latitude,
            longitude=request.longitude,
            location_name=request.location_name
        )
        
        if not result['success']:
            logger.warning(f"[Weather API] ⚠️ Request failed: {result.get('error')}")
        else:
            logger.info(f"[Weather API] ✅ Request successful")
        
        return WeatherResponse(**result)
        
    except Exception as e:
        logger.error(f"[Weather API] ❌ Unexpected error: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail=f"Failed to fetch environmental data: {str(e)}"
        )


@router.get("/health")
async def health_check():
    """Health check endpoint for weather service"""
    return {
        "status": "healthy",
        "service": "weather",
        "data_source": "Open-Meteo API",
        "api_key_required": False
    }
