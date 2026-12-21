"""
Sentinel Hub Process API Service

Fetches Sentinel-2 L2A band data using Copernicus Data Space Sentinel Hub API.
"""

import httpx
import logging
from typing import Dict, Any, List, Optional, Tuple
from datetime import datetime, timedelta
import numpy as np
from app.services.copernicus_auth import copernicus_auth_service

logger = logging.getLogger(__name__)


class SentinelHubService:
    """
    Service for fetching Sentinel-2 band data via Sentinel Hub Process API.
    
    Uses Copernicus Data Space Ecosystem's Sentinel Hub instance.
    """
    
    # Copernicus Data Space Sentinel Hub endpoint
    PROCESS_API_URL = "https://sh.dataspace.copernicus.eu/api/v1/process"
    
    def __init__(self):
        self.auth_service = copernicus_auth_service
        logger.info("[SentinelHub] Service initialized")
    
    def _build_evalscript(self, bands: List[str]) -> str:
        """
        Build evalscript for Sentinel Hub Process API.
        
        Args:
            bands: List of band names (e.g., ['B04', 'B08'])
            
        Returns:
            Evalscript string for Process API
        """
        # Construct sample array output
        sample_outputs = ",\n            ".join([f"{band}" for band in bands])
        
        evalscript = f"""
//VERSION=3
function setup() {{
    return {{
        input: [{{
            bands: {bands},
            units: "DN"
        }}],
        output: {{
            id: "default",
            bands: {len(bands)},
            sampleType: SampleType.UINT16
        }}
    }};
}}

function evaluatePixel(sample) {{
    return [{", ".join([f"sample.{band}" for band in bands])}];
}}
"""
        return evalscript
    
    def _build_process_request(
        self,
        bbox: Tuple[float, float, float, float],
        time_range: Tuple[str, str],
        bands: List[str],
        width: int = 512,
        height: int = 512,
        max_cloud_coverage: float = 50.0
    ) -> Dict[str, Any]:
        """
        Build Sentinel Hub Process API request payload.
        
        Args:
            bbox: Bounding box (west, south, east, north) in EPSG:4326
            time_range: (start_date, end_date) in ISO format (YYYY-MM-DD)
            bands: List of Sentinel-2 bands (e.g., ['B04', 'B08'])
            width: Output image width in pixels
            height: Output image height in pixels
            max_cloud_coverage: Maximum cloud coverage percentage (0-100)
            
        Returns:
            Process API request dictionary
        """
        west, south, east, north = bbox
        start_date, end_date = time_range
        
        request_payload = {
            "input": {
                "bounds": {
                    "bbox": [west, south, east, north],
                    "properties": {
                        "crs": "http://www.opengis.net/def/crs/EPSG/0/4326"
                    }
                },
                "data": [
                    {
                        "type": "sentinel-2-l2a",
                        "dataFilter": {
                            "timeRange": {
                                "from": f"{start_date}T00:00:00Z",
                                "to": f"{end_date}T23:59:59Z"
                            },
                            "maxCloudCoverage": max_cloud_coverage
                        }
                    }
                ]
            },
            "output": {
                "width": width,
                "height": height,
                "responses": [
                    {
                        "identifier": "default",
                        "format": {
                            "type": "image/tiff"
                        }
                    }
                ]
            },
            "evalscript": self._build_evalscript(bands)
        }
        
        return request_payload
    
    async def fetch_sentinel2_bands(
        self,
        bbox: Tuple[float, float, float, float],
        time_range: Tuple[str, str],
        bands: List[str] = ['B04', 'B08'],
        width: int = 512,
        height: int = 512,
        max_cloud_coverage: float = 50.0
    ) -> Dict[str, Any]:
        """
        Fetch Sentinel-2 band data for specified area and time range.
        
        Args:
            bbox: Bounding box (west, south, east, north) in degrees
            time_range: (start_date, end_date) in YYYY-MM-DD format
            bands: List of Sentinel-2 bands to fetch (default: B04=Red, B08=NIR)
            width: Output width in pixels
            height: Output height in pixels
            max_cloud_coverage: Maximum acceptable cloud coverage (0-100)
            
        Returns:
            Dictionary containing:
                - success: bool
                - bands: Dict mapping band name to numpy array
                - metadata: Request metadata (bbox, dates, dimensions)
                - acquisition_date: Actual satellite acquisition date (if available)
                
        Raises:
            httpx.HTTPError: If API request fails
        """
        logger.info(
            f"[SentinelHub] Fetching bands {bands} for bbox={bbox}, "
            f"time_range={time_range}, size={width}x{height}"
        )
        
        # Get access token
        access_token = await self.auth_service.get_access_token()
        
        # Build request
        request_payload = self._build_process_request(
            bbox=bbox,
            time_range=time_range,
            bands=bands,
            width=width,
            height=height,
            max_cloud_coverage=max_cloud_coverage
        )
        
        # Make Process API request
        async with httpx.AsyncClient(timeout=60.0) as client:
            try:
                response = await client.post(
                    self.PROCESS_API_URL,
                    json=request_payload,
                    headers={
                        'Authorization': f'Bearer {access_token}',
                        'Content-Type': 'application/json',
                        'Accept': 'image/tiff'
                    }
                )
                
                response.raise_for_status()
                
                # Parse GeoTIFF response
                tiff_data = response.content
                
                logger.info(
                    f"[SentinelHub] Process API request succeeded. "
                    f"Response size: {len(tiff_data)} bytes"
                )
                
                # Parse multi-band GeoTIFF using rasterio
                import rasterio
                from io import BytesIO
                
                band_arrays = {}
                
                with rasterio.open(BytesIO(tiff_data)) as src:
                    # Read all bands
                    for idx, band_name in enumerate(bands, start=1):
                        band_data = src.read(idx)
                        band_arrays[band_name] = band_data
                        
                        logger.info(
                            f"[SentinelHub] Band {band_name}: "
                            f"shape={band_data.shape}, "
                            f"dtype={band_data.dtype}, "
                            f"range=[{band_data.min()}, {band_data.max()}]"
                        )
                    
                    # Extract metadata
                    actual_bbox = src.bounds
                    crs = str(src.crs)
                    transform = src.transform
                    
                    # Try to extract acquisition date from metadata
                    acquisition_date = None
                    if 'TIFFTAG_DATETIME' in src.tags():
                        acquisition_date = src.tags()['TIFFTAG_DATETIME']
                
                result = {
                    "success": True,
                    "bands": band_arrays,
                    "metadata": {
                        "bbox": {
                            "west": bbox[0],
                            "south": bbox[1],
                            "east": bbox[2],
                            "north": bbox[3],
                            "actual": {
                                "left": actual_bbox.left,
                                "bottom": actual_bbox.bottom,
                                "right": actual_bbox.right,
                                "top": actual_bbox.top
                            }
                        },
                        "time_range": {
                            "start": time_range[0],
                            "end": time_range[1]
                        },
                        "dimensions": {
                            "width": width,
                            "height": height,
                            "actual_shape": band_arrays[bands[0]].shape
                        },
                        "crs": crs,
                        "transform": [float(x) for x in transform][:6],
                        "max_cloud_coverage": max_cloud_coverage,
                        "bands_retrieved": bands
                    },
                    "acquisition_date": acquisition_date
                }
                
                logger.info(
                    f"[SentinelHub] Successfully parsed {len(bands)} bands. "
                    f"Acquisition date: {acquisition_date or 'Unknown'}"
                )
                
                return result
                
            except httpx.HTTPStatusError as e:
                logger.error(
                    f"[SentinelHub] Process API request failed: "
                    f"{e.response.status_code} - {e.response.text[:500]}"
                )
                raise
            except Exception as e:
                logger.error(f"[SentinelHub] Unexpected error: {str(e)}")
                raise


# Singleton instance
sentinel_hub_service = SentinelHubService()
