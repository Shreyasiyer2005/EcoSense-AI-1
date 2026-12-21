"""
Location-based NDVI Calculation Service

Fetches Sentinel-2 data for a geographic location and calculates NDVI.
Generates color-coded PNG overlay for visualization in CesiumJS.
"""

import numpy as np
from typing import Dict, Any, Optional, Tuple
from datetime import datetime, timedelta
import logging
from io import BytesIO
from PIL import Image

from app.services.sentinel_hub import sentinel_hub_service
from app.services.ndvi import ndvi_processor

logger = logging.getLogger(__name__)


class NDVILocationService:
    """
    Service for calculating NDVI at specific geographic locations.
    
    Workflow:
    1. Fetch Sentinel-2 B04 (Red) and B08 (NIR) bands from Sentinel Hub
    2. Calculate NDVI using existing NDVIProcessor
    3. Generate color-coded PNG overlay with geographic bounds
    4. Return statistics, metadata, and overlay image
    """
    
    def __init__(self):
        self.sentinel_service = sentinel_hub_service
        self.ndvi_service = ndvi_processor
        logger.info("[NDVILocation] Service initialized")
    
    def _create_bbox_from_point(
        self,
        latitude: float,
        longitude: float,
        buffer_km: float = 5.0
    ) -> Tuple[float, float, float, float]:
        """
        Create a bounding box around a point.
        
        Args:
            latitude: Center latitude in degrees
            longitude: Center longitude in degrees
            buffer_km: Buffer distance in kilometers
            
        Returns:
            Tuple (west, south, east, north) in degrees
        """
        # Approximate conversion: 1 degree latitude ≈ 111 km
        # 1 degree longitude ≈ 111 km * cos(latitude)
        lat_buffer = buffer_km / 111.0
        lon_buffer = buffer_km / (111.0 * np.cos(np.radians(latitude)))
        
        west = longitude - lon_buffer
        south = latitude - lat_buffer
        east = longitude + lon_buffer
        north = latitude + lat_buffer
        
        return (west, south, east, north)
    
    def _generate_ndvi_colormap(self) -> Dict[str, Tuple[int, int, int, int]]:
        """
        Generate NDVI color mapping for visualization.
        
        NDVI ranges and colors:
        - Very Low (<0.2): Brown/Red - Bare soil, urban
        - Low (0.2-0.4): Yellow - Sparse vegetation
        - Moderate (0.4-0.6): Light Green - Moderate vegetation
        - Healthy (0.6-1.0): Dark Green - Dense, healthy vegetation
        - Water/Snow (<0): Blue
        
        Returns:
            Dictionary mapping category to RGBA tuple
        """
        return {
            'water_snow': (59, 130, 246, 180),      # Blue with transparency
            'very_low': (220, 38, 38, 200),         # Red
            'low': (234, 179, 8, 200),              # Yellow
            'moderate': (163, 230, 53, 200),        # Light green
            'healthy': (34, 197, 94, 220),          # Green
            'very_healthy': (5, 150, 105, 240),     # Dark green
            'nodata': (0, 0, 0, 0)                  # Transparent
        }
    
    def _classify_ndvi_pixel(self, ndvi_value: float, is_valid: bool) -> str:
        """
        Classify NDVI value into vegetation category.
        
        Args:
            ndvi_value: NDVI value (-1 to 1)
            is_valid: Whether pixel has valid data
            
        Returns:
            Category string
        """
        if not is_valid or not np.isfinite(ndvi_value):
            return 'nodata'
        
        if ndvi_value < 0.0:
            return 'water_snow'
        elif ndvi_value < 0.2:
            return 'very_low'
        elif ndvi_value < 0.4:
            return 'low'
        elif ndvi_value < 0.6:
            return 'moderate'
        elif ndvi_value < 0.8:
            return 'healthy'
        else:
            return 'very_healthy'
    
    def _generate_ndvi_overlay(
        self,
        ndvi_array: np.ndarray,
        valid_mask: np.ndarray
    ) -> BytesIO:
        """
        Generate color-coded PNG overlay from NDVI array.
        
        Args:
            ndvi_array: NDVI values (-1 to 1, NaN for invalid)
            valid_mask: Boolean mask of valid pixels
            
        Returns:
            BytesIO containing PNG image data
        """
        height, width = ndvi_array.shape
        colormap = self._generate_ndvi_colormap()
        
        # Create RGBA image
        rgba_image = np.zeros((height, width, 4), dtype=np.uint8)
        
        # Classify each pixel and assign color
        for category, color in colormap.items():
            if category == 'nodata':
                # Nodata pixels - transparent
                mask = ~valid_mask
                rgba_image[mask] = color
            elif category == 'water_snow':
                mask = valid_mask & (ndvi_array < 0.0)
                rgba_image[mask] = color
            elif category == 'very_low':
                mask = valid_mask & (ndvi_array >= 0.0) & (ndvi_array < 0.2)
                rgba_image[mask] = color
            elif category == 'low':
                mask = valid_mask & (ndvi_array >= 0.2) & (ndvi_array < 0.4)
                rgba_image[mask] = color
            elif category == 'moderate':
                mask = valid_mask & (ndvi_array >= 0.4) & (ndvi_array < 0.6)
                rgba_image[mask] = color
            elif category == 'healthy':
                mask = valid_mask & (ndvi_array >= 0.6) & (ndvi_array < 0.8)
                rgba_image[mask] = color
            elif category == 'very_healthy':
                mask = valid_mask & (ndvi_array >= 0.8)
                rgba_image[mask] = color
        
        # Convert to PIL Image
        pil_image = Image.fromarray(rgba_image, mode='RGBA')
        
        # Save to BytesIO
        output = BytesIO()
        pil_image.save(output, format='PNG', optimize=True)
        output.seek(0)
        
        logger.info(
            f"[NDVILocation] Generated overlay: {width}x{height} pixels, "
            f"{len(output.getvalue())} bytes"
        )
        
        return output
    
    async def calculate_location_ndvi(
        self,
        latitude: float,
        longitude: float,
        location_name: Optional[str] = None,
        buffer_km: float = 5.0,
        days_back: int = 30,
        max_cloud_coverage: float = 30.0,
        image_size: int = 512
    ) -> Dict[str, Any]:
        """
        Calculate NDVI for a geographic location.
        
        Args:
            latitude: Location latitude in degrees
            longitude: Location longitude in degrees
            location_name: Optional location name for logging
            buffer_km: Buffer around point in kilometers
            days_back: Number of days to look back for imagery
            max_cloud_coverage: Maximum cloud coverage percentage
            image_size: Output image size in pixels (width and height)
            
        Returns:
            Dictionary containing:
                - success: bool
                - ndvi_statistics: Dict with mean, min, max, std
                - location: Location metadata
                - overlay_image: BytesIO PNG image
                - overlay_bounds: Geographic bounds (west, south, east, north)
                - acquisition_info: Satellite acquisition metadata
                - message: Status message
                - error: Error message if failed
        """
        loc_name = location_name or f"({latitude:.4f}, {longitude:.4f})"
        
        logger.info(
            f"[NDVILocation] Starting NDVI calculation for {loc_name}. "
            f"Buffer: {buffer_km}km, Days back: {days_back}, "
            f"Max cloud: {max_cloud_coverage}%, Size: {image_size}px"
        )
        
        try:
            # Create bounding box
            bbox = self._create_bbox_from_point(latitude, longitude, buffer_km)
            west, south, east, north = bbox
            
            logger.info(
                f"[NDVILocation] Bounding box: "
                f"[{west:.4f}, {south:.4f}, {east:.4f}, {north:.4f}]"
            )
            
            # Calculate time range
            end_date = datetime.now()
            start_date = end_date - timedelta(days=days_back)
            time_range = (
                start_date.strftime('%Y-%m-%d'),
                end_date.strftime('%Y-%m-%d')
            )
            
            # Free Microsoft Planetary Computer data (no paid keys, small fast download)
            import asyncio
            from app.services.lulc_location import lulc_location_service as _pc
            product = await _pc.find_scene(latitude, longitude, bbox, days_back, max_cloud_coverage, end_date)
            if product is None:
                raise ValueError("No clear recent Sentinel-2 image found for this place")
            acq_date = str(product['acquisitionDate'])[:10]
            try:
                got = await asyncio.wait_for(_pc._read_bands(product['id'], bbox, 400, ['B04', 'B08']), timeout=150)
            except asyncio.TimeoutError:
                raise ValueError("The satellite data server is responding too slowly right now. Please try again in a minute.")
            off = 1000.0 if acq_date >= "2022-01-25" else 0.0
            def _dn(a):
                out = np.where(a > 0, np.maximum(a - off, 1.0), 0.0).astype(np.float32)
                return out
            b04_array = _dn(got['B04'])
            b08_array = _dn(got['B08'])
            sentinel_result = {'success': True, 'metadata': {'crs': 'EPSG:4326'}}
            time_range = (acq_date, acq_date)

            # Calculate NDVI using existing processor
            logger.info(f"[NDVILocation] Calculating NDVI...")
            ndvi_result = self.ndvi_service.calculate_ndvi(
                red_band=b04_array,
                nir_band=b08_array,
                red_nodata=0,
                nir_nodata=0,
                quality_mask=None,
                scale_input=True  # Sentinel-2 DN values need scaling
            )
            
            ndvi_array = ndvi_result['ndvi']
            valid_mask = ndvi_result['valid_mask']
            statistics = ndvi_result['statistics']
            
            logger.info(
                f"[NDVILocation] NDVI calculated: "
                f"mean={statistics['mean']:.3f}, "
                f"valid_pixels={statistics['count']}/{ndvi_array.size} "
                f"({100*statistics['count']/ndvi_array.size:.1f}%)"
            )
            
            # Check if sufficient valid data
            valid_percentage = 100 * statistics['count'] / ndvi_array.size
            if valid_percentage < 10:
                return {
                    'success': False,
                    'error': 'insufficient_data',
                    'message': (
                        f'Insufficient valid data for {loc_name}. '
                        f'Only {valid_percentage:.1f}% of pixels are valid. '
                        f'This may be due to clouds, missing data, or location outside coverage.'
                    ),
                    'location': {
                        'name': loc_name,
                        'latitude': latitude,
                        'longitude': longitude,
                        'bbox': bbox
                    }
                }
            
            # Generate overlay image
            logger.info(f"[NDVILocation] Generating PNG overlay...")
            overlay_image = self._generate_ndvi_overlay(ndvi_array, valid_mask)
            
            # Categorize vegetation
            categories = self.ndvi_service.categorize_vegetation_condition(
                ndvi_array,
                valid_mask
            )
            
            # Prepare response
            result = {
                'success': True,
                'ndvi_statistics': {
                    'mean': statistics['mean'],
                    'min': statistics['min'],
                    'max': statistics['max'],
                    'median': statistics['median'],
                    'std': statistics['std'],
                    'valid_pixels': statistics['count'],
                    'total_pixels': ndvi_array.size,
                    'valid_percentage': round(valid_percentage, 2)
                },
                'vegetation_categories': categories,
                'location': {
                    'name': loc_name,
                    'latitude': latitude,
                    'longitude': longitude,
                    'buffer_km': buffer_km,
                    'bbox': {
                        'west': west,
                        'south': south,
                        'east': east,
                        'north': north
                    }
                },
                'overlay_image': overlay_image,
                'overlay_bounds': {
                    'west': west,
                    'south': south,
                    'east': east,
                    'north': north
                },
                'acquisition_info': {
                    'time_range': time_range,
                    'days_searched': days_back,
                    'max_cloud_coverage': max_cloud_coverage,
                    'collection': 'Sentinel-2 L2A',
                    'bands_used': ['B04 (Red)', 'B08 (NIR)']
                },
                'processing_metadata': {
                    'image_size': f'{image_size}x{image_size}',
                    'crs': sentinel_result['metadata']['crs']
                },
                'message': (
                    f'NDVI calculated successfully for {loc_name}. '
                    f'Mean NDVI: {statistics["mean"]:.3f} '
                    f'({self.ndvi_service.interpret_ndvi(statistics["mean"])})'
                )
            }
            
            logger.info(
                f"[NDVILocation] ✓ NDVI calculation complete for {loc_name}. "
                f"Mean NDVI: {statistics['mean']:.3f}"
            )
            
            return result
            
        except Exception as e:
            logger.error(f"[NDVILocation] ✗ NDVI calculation failed for {loc_name}: {str(e)}")
            return {
                'success': False,
                'error': 'processing_error',
                'message': f'Failed to calculate NDVI for {loc_name}: {str(e)}',
                'location': {
                    'name': loc_name,
                    'latitude': latitude,
                    'longitude': longitude
                }
            }


# Singleton instance
ndvi_location_service = NDVILocationService()
