"""
Cloud Masking Service using Sentinel-2 SCL (Scene Classification Layer)

SCL values:
0 - No Data
1 - Saturated or Defective
2 - Dark Area Pixels
3 - Cloud Shadows
4 - Vegetation
5 - Not Vegetated
6 - Water
7 - Unclassified
8 - Cloud Medium Probability
9 - Cloud High Probability
10 - Thin Cirrus
11 - Snow or Ice
"""

import numpy as np
import logging

logger = logging.getLogger(__name__)


class CloudMaskingService:
    """Service for cloud and shadow masking using SCL band"""
    
    def __init__(self):
        # Define invalid pixel classes
        self.INVALID_CLASSES = {
            0,   # No Data
            1,   # Saturated/Defective
            3,   # Cloud Shadows
            8,   # Cloud Medium Probability
            9,   # Cloud High Probability
            10,  # Thin Cirrus
        }
        
        # Optionally mask snow/ice depending on use case
        self.SNOW_ICE = 11
        
        logger.info("[CloudMask] Service initialized")
    
    def create_cloud_mask(
        self,
        scl_array: np.ndarray,
        include_snow_ice: bool = True
    ) -> np.ndarray:
        """
        Create binary cloud mask from SCL band.
        
        Args:
            scl_array: Scene Classification Layer array
            include_snow_ice: Whether to mask snow/ice pixels
            
        Returns:
            Boolean mask array (True = invalid/cloudy, False = valid)
        """
        invalid_classes = self.INVALID_CLASSES.copy()
        if include_snow_ice:
            invalid_classes.add(self.SNOW_ICE)
        
        # Create mask where True = invalid pixel
        mask = np.isin(scl_array, list(invalid_classes))
        
        invalid_count = np.sum(mask)
        total_pixels = mask.size
        invalid_percent = (invalid_count / total_pixels * 100) if total_pixels > 0 else 0
        
        logger.info(f"[CloudMask] Created mask: {invalid_percent:.1f}% invalid pixels")
        
        return mask
    
    def apply_mask_to_band(
        self,
        band_array: np.ndarray,
        mask: np.ndarray,
        fill_value: float = 0.0
    ) -> np.ndarray:
        """
        Apply cloud mask to a spectral band.
        
        Args:
            band_array: Spectral band data
            mask: Boolean mask (True = invalid)
            fill_value: Value to use for masked pixels
            
        Returns:
            Masked band array
        """
        masked_band = band_array.copy()
        masked_band[mask] = fill_value
        return masked_band
    
    def calculate_valid_pixel_percentage(self, mask: np.ndarray) -> float:
        """Calculate percentage of valid (non-masked) pixels"""
        total = mask.size
        invalid = np.sum(mask)
        valid_percent = ((total - invalid) / total * 100) if total > 0 else 0
        return valid_percent
    
    def get_quality_metrics(self, scl_array: np.ndarray) -> dict:
        """
        Calculate detailed quality metrics from SCL.
        
        Returns dict with percentages for each class.
        """
        total_pixels = scl_array.size
        metrics = {}
        
        for class_id in range(12):
            count = np.sum(scl_array == class_id)
            percent = (count / total_pixels * 100) if total_pixels > 0 else 0
            metrics[class_id] = percent
        
        # Aggregate categories
        cloud_percent = sum(metrics.get(c, 0) for c in [8, 9, 10])
        shadow_percent = metrics.get(3, 0)
        valid_percent = sum(metrics.get(c, 0) for c in [4, 5, 6])  # Veg, Not-veg, Water
        
        return {
            'cloud_total': cloud_percent,
            'cloud_medium': metrics.get(8, 0),
            'cloud_high': metrics.get(9, 0),
            'cirrus': metrics.get(10, 0),
            'shadow': shadow_percent,
            'valid_data': valid_percent,
            'snow_ice': metrics.get(11, 0),
            'no_data': metrics.get(0, 0),
            'per_class': metrics
        }


# Singleton
cloud_masking_service = CloudMaskingService()
