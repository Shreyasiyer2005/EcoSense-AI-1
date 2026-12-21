"""
Open-Meteo Weather Data Service

Fetches real-time weather and environmental data using Open-Meteo API (free, no key required).
Provides temperature, precipitation, and soil moisture data for any global location.
Implements retry logic for reliability.
"""

import httpx
import logging
from typing import Dict, Any, Optional
from datetime import datetime, timedelta
import asyncio

logger = logging.getLogger(__name__)


class WeatherService:
    """
    Service for fetching weather and environmental data from Open-Meteo API.
    
    Open-Meteo provides free weather data with no API key requirement.
    Coverage: Global
    Data: Temperature, precipitation, soil moisture, and more
    """
    
    def __init__(self):
        self.base_url = "https://api.open-meteo.com/v1/forecast"
        self.archive_url = "https://archive-api.open-meteo.com/v1/archive"
        logger.info("[Weather] Service initialized with Open-Meteo API")
    
    async def get_environmental_data(
        self,
        latitude: float,
        longitude: float,
        location_name: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Fetch current environmental data for a location.
        
        Implements retry logic for improved reliability:
        - 1 retry on timeout/connection error
        - 15s timeout per attempt
        - Total max time: ~30s (but frontend has 20s timeout)
        
        Args:
            latitude: Location latitude (-90 to 90)
            longitude: Location longitude (-180 to 180)
            location_name: Optional location name for logging
            
        Returns:
            Dictionary containing environmental parameters or error info
        """
        loc_name = location_name or f"{latitude:.4f}, {longitude:.4f}"
        logger.info(f"[Weather] Fetching environmental data for {loc_name}")

        # 10-minute cache of successful answers (weather does not change that fast)
        import time as _time
        key = (round(latitude, 2), round(longitude, 2))
        cache = getattr(self, "_cache", None)
        if cache is None:
            cache = self._cache = {}
        hit = cache.get(key)
        if hit and _time.time() - hit[0] < 600:
            logger.info("[Weather] Cache hit")
            return hit[1]
        
        # Retry configuration
        max_attempts = 3
        timeout_seconds = 8.0
        
        for attempt in range(1, max_attempts + 1):
            try:
                # Open-Meteo forecast API (current + recent data)
                params = {
                    "latitude": latitude,
                    "longitude": longitude,
                    "current": "temperature_2m,precipitation,soil_moisture_0_to_1cm",
                    "hourly": "precipitation",
                    "past_days": 30,  # past 30 days (the last 7 are used for the weekly total)
                    "forecast_days": 1,
                    "timezone": "auto"
                }
                
                if attempt > 1:
                    # simpler request on retries (some networks are slow with the soil-moisture field)
                    params["current"] = "temperature_2m,precipitation"
                async with httpx.AsyncClient(timeout=timeout_seconds) as client:
                    logger.info(f"[Weather] Attempt {attempt}/{max_attempts}: Requesting data from Open-Meteo API...")
                    response = await client.get(self.base_url, params=params)
                    response.raise_for_status()
                    data = response.json()
                
                logger.info(f"[Weather] ✅ API response received for {loc_name}")
                
                # Extract current values
                current = data.get("current", {})
                hourly = data.get("hourly", {})
                
                # Temperature (°C)
                temperature = current.get("temperature_2m")
                if temperature is not None:
                    logger.info(f"[Weather] Temperature: {temperature}°C")
                
                # Current precipitation (mm)
                current_precipitation = current.get("precipitation", 0.0)
                
                # Calculate 7-day rainfall accumulation (mm)
                rainfall_7day = 0.0
                rainfall_30day = 0.0
                if hourly and "precipitation" in hourly:
                    # Sum all hourly precipitation values from past 7 days
                    precip_values = hourly["precipitation"]
                    clean = [p if p is not None else 0.0 for p in precip_values]
                    # hourly list ends at the end of today; use the 7*24 hours up to the end of today
                    rainfall_7day = float(sum(clean[-(7 * 24):]))
                    rainfall_30day = float(sum(clean))
                    logger.info(f"[Weather] 7-day rainfall: {rainfall_7day:.1f} mm, 30-day: {rainfall_30day:.1f} mm")
                
                # Soil moisture (0-1cm depth, m³/m³)
                soil_moisture = current.get("soil_moisture_0_to_1cm")
                if soil_moisture is not None:
                    logger.info(f"[Weather] Soil moisture: {soil_moisture:.3f} m³/m³")
                
                # Build result
                result = {
                    "success": True,
                    "location": {
                        "name": loc_name,
                        "latitude": latitude,
                        "longitude": longitude
                    },
                    "data": {
                        "temperature": temperature,  # °C
                        "temperature_unit": "°C",
                        "rainfall_7day": rainfall_7day,  # mm (past 7 days)
                        "rainfall_30day": rainfall_30day,  # mm (past 30 days)
                        "rainfall_unit": "mm",
                        "rainfall_period": "7-day accumulation",
                        "soil_moisture": soil_moisture,  # m³/m³
                        "soil_moisture_unit": "m³/m³",
                        "soil_moisture_depth": "0-1 cm"
                    },
                    "timestamp": current.get("time", datetime.utcnow().isoformat()),
                    "data_source": "Open-Meteo API",
                    "message": f"Environmental data retrieved for {loc_name}"
                }
                
                logger.info(f"[Weather] ✅ Environmental data processed successfully")
                cache[key] = (_time.time(), result)
                return result
                
            except (httpx.TimeoutException, httpx.ConnectError) as e:
                error_type = "timeout" if isinstance(e, httpx.TimeoutException) else "connection error"
                logger.warning(f"[Weather] ⚠️ Attempt {attempt}/{max_attempts} failed ({error_type})")
                
                if attempt < max_attempts:
                    logger.info(f"[Weather] Retrying in 1 second...")
                    await asyncio.sleep(1)
                    continue
                else:
                    error_msg = f"API request {error_type} after {max_attempts} attempts"
                    logger.error(f"[Weather] ❌ {error_msg}")
                    return {
                        "success": False,
                        "location": {
                            "name": loc_name,
                            "latitude": latitude,
                            "longitude": longitude
                        },
                        "message": f"Weather data request {error_type} for {loc_name}",
                        "error": error_msg
                    }
                
            except httpx.HTTPStatusError as e:
                error_msg = f"Open-Meteo API error: {e.response.status_code}"
                logger.error(f"[Weather] ❌ {error_msg}")
                return {
                    "success": False,
                    "location": {
                        "name": loc_name,
                        "latitude": latitude,
                        "longitude": longitude
                    },
                    "message": f"Failed to fetch weather data for {loc_name}",
                    "error": error_msg
                }
                
            except Exception as e:
                error_msg = str(e)
                logger.error(f"[Weather] ❌ Unexpected error: {error_msg}", exc_info=True)
                return {
                    "success": False,
                    "location": {
                        "name": loc_name,
                        "latitude": latitude,
                        "longitude": longitude
                    },
                    "message": f"Failed to process weather data for {loc_name}",
                    "error": error_msg
                }


# Singleton instance
weather_service = WeatherService()
