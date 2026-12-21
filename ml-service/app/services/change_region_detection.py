"""
Change Region Detection with Bounding Boxes

Detects connected regions of vegetation change from NDVI comparison masks.
Generates bounding boxes around significant change areas.
"""

import numpy as np
from scipy import ndimage
from typing import List, Dict, Any, Tuple
import logging

logger = logging.getLogger(__name__)


class ChangeRegionDetector:
    """
    Detects and analyzes spatially connected change regions.
    
    Identifies:
    - Vegetation loss regions (NDVI decrease > threshold)
    - Vegetation gain regions (NDVI increase > threshold)
    - Generates bounding boxes around detected regions
    """
    
    def __init__(self):
        self.min_region_pixels = 250  # 4 hectares at 10 m  # Minimum pixels for a valid region (removes noise)
        self.change_threshold = 0.15  # NDVI change threshold
    
    def detect_change_regions(
        self,
        ndvi_change: np.ndarray,
        bbox_geographic: Dict[str, float],
        resolution_meters: int = 10
    ) -> Dict[str, Any]:
        """
        Detect connected change regions and generate bounding boxes.
        
        Args:
            ndvi_change: 2D array of NDVI change values (later - earlier)
            bbox_geographic: Geographic bbox {west, south, east, north}
            resolution_meters: Pixel resolution in meters
            
        Returns:
            Dictionary containing detected regions with bounding boxes
        """
        logger.info("[ChangeRegions] Starting change region detection")
        
        # Create binary masks for significant changes
        self.min_region_pixels = max(40, int(250 * (10.0 / max(resolution_meters, 1)) ** 2))
        loss_mask = ndvi_change < -self.change_threshold  # Vegetation loss
        gain_mask = ndvi_change > self.change_threshold   # Vegetation gain
        
        # Remove invalid pixels (NaN)
        valid_mask = ~np.isnan(ndvi_change)
        loss_mask = loss_mask & valid_mask
        gain_mask = gain_mask & valid_mask
        
        # Detect connected regions
        loss_regions = self._detect_connected_regions(loss_mask, "loss", ndvi_change)
        gain_regions = self._detect_connected_regions(gain_mask, "gain", ndvi_change)
        
        # Generate bounding boxes
        loss_boxes = self._generate_bounding_boxes(
            loss_regions, bbox_geographic, ndvi_change.shape, resolution_meters, "loss"
        )
        gain_boxes = self._generate_bounding_boxes(
            gain_regions, bbox_geographic, ndvi_change.shape, resolution_meters, "gain"
        )
        
        logger.info(f"[ChangeRegions] Detected {len(loss_boxes)} loss regions, {len(gain_boxes)} gain regions")
        
        return {
            "success": True,
            "vegetation_loss": {
                "count": len(loss_boxes),
                "regions": loss_boxes
            },
            "vegetation_gain": {
                "count": len(gain_boxes),
                "regions": gain_boxes
            },
            "metadata": {
                "change_threshold": self.change_threshold,
                "min_region_pixels": self.min_region_pixels,
                "resolution_meters": resolution_meters
            }
        }
    
    def _detect_connected_regions(
        self,
        binary_mask: np.ndarray,
        region_type: str,
        ndvi_change: np.ndarray
    ) -> List[Dict[str, Any]]:
        """
        Detect connected components in binary mask.
        
        Uses scipy.ndimage.label for connected component analysis.
        """
        # Label connected components (8-connectivity)
        # Join nearby fragments into one area so we do not draw hundreds of tiny boxes
        binary_mask = ndimage.binary_closing(binary_mask, structure=np.ones((3,3)), iterations=1)
        labeled_array, num_features = ndimage.label(binary_mask, structure=np.ones((3,3)))
        
        if num_features == 0:
            return []

        # Sizes of ALL components in one pass (the old loop re-scanned the whole picture once per component)
        sizes = np.bincount(labeled_array.ravel(), minlength=num_features + 1)
        keep = np.where(sizes[1:] >= self.min_region_pixels)[0] + 1
        if len(keep) > 2000:                       # only the biggest ones can end up among the 30 shown
            keep = keep[np.argsort(-sizes[keep])[:2000]]
        slices = ndimage.find_objects(labeled_array)

        regions = []
        for region_id in keep:
            sl = slices[int(region_id) - 1]
            if sl is None:
                continue
            sub = labeled_array[sl] == region_id
            region_changes = ndvi_change[sl][sub]
            regions.append({
                "region_id": int(region_id),
                "pixel_count": int(sizes[region_id]),
                "bbox_pixels": {
                    "min_row": int(sl[0].start), "max_row": int(sl[0].stop - 1),
                    "min_col": int(sl[1].start), "max_col": int(sl[1].stop - 1)
                },
                "mean_change": float(np.mean(region_changes)),
                "std_change": float(np.std(region_changes))
            })

        # Merge boxes that overlap or nearly touch, so there are no boxes drawn inside/over each other
        regions = self._merge_boxes(regions, pad=6)
        regions.sort(key=lambda r: r["pixel_count"], reverse=True)
        regions = regions[:30]  # show only the 25 biggest areas
        logger.info(f"[ChangeRegions] Found {len(regions)} significant {region_type} regions")
        return regions
    
    @staticmethod
    def _merge_boxes(regions: List[Dict[str, Any]], pad: int) -> List[Dict[str, Any]]:
        """Union boxes that overlap (within `pad` pixels), repeated until nothing more merges. Vectorised."""
        from scipy.sparse import csr_matrix
        from scipy.sparse.csgraph import connected_components
        while len(regions) > 1:
            b = np.array([[r["bbox_pixels"]["min_row"], r["bbox_pixels"]["max_row"],
                           r["bbox_pixels"]["min_col"], r["bbox_pixels"]["max_col"]] for r in regions])
            ov = ((b[:, 0, None] - pad <= b[None, :, 1]) & (b[None, :, 0] - pad <= b[:, None, 1]) &
                  (b[:, 2, None] - pad <= b[None, :, 3]) & (b[None, :, 2] - pad <= b[:, None, 3]))
            n_comp, lab = connected_components(csr_matrix(ov), directed=False)
            if n_comp == len(regions):
                break
            out = []
            for c in range(n_comp):
                idx = np.where(lab == c)[0]
                if len(idx) == 1:
                    out.append(regions[idx[0]])
                    continue
                grp = [regions[i] for i in idx]
                n = sum(g["pixel_count"] for g in grp)
                out.append({
                    "region_id": grp[0]["region_id"],
                    "pixel_count": n,
                    "bbox_pixels": {
                        "min_row": int(b[idx, 0].min()), "max_row": int(b[idx, 1].max()),
                        "min_col": int(b[idx, 2].min()), "max_col": int(b[idx, 3].max())},
                    "mean_change": sum(g["mean_change"] * g["pixel_count"] for g in grp) / n,
                    "std_change": max(g["std_change"] for g in grp),
                })
            regions = out
        return regions

    def _generate_bounding_boxes(
        self,
        regions: List[Dict[str, Any]],
        bbox_geographic: Dict[str, float],
        array_shape: Tuple[int, int],
        resolution_meters: int,
        region_type: str
    ) -> List[Dict[str, Any]]:
        """
        Convert pixel bounding boxes to geographic coordinates.
        
        Maps pixel coordinates to WGS84 lat/lon bounding boxes.
        """
        height, width = array_shape
        
        # Geographic extent
        west = bbox_geographic["west"]
        south = bbox_geographic["south"]
        east = bbox_geographic["east"]
        north = bbox_geographic["north"]
        
        # Pixel size in degrees
        pixel_width_deg = (east - west) / width
        pixel_height_deg = (north - south) / height
        
        bounding_boxes = []
        
        for idx, region in enumerate(regions):
            bbox_px = region["bbox_pixels"]
            
            # Convert pixel bbox to geographic bbox
            # Note: row 0 is at top (north), so we invert row mapping
            box_west = west + bbox_px["min_col"] * pixel_width_deg
            box_east = west + (bbox_px["max_col"] + 1) * pixel_width_deg
            box_north = north - bbox_px["min_row"] * pixel_height_deg
            box_south = north - (bbox_px["max_row"] + 1) * pixel_height_deg
            
            # Calculate area in hectares
            # Approximate at center latitude
            center_lat = (box_north + box_south) / 2
            
            # Meters per degree longitude at this latitude
            meters_per_deg_lon = 111320 * np.cos(np.radians(center_lat))
            meters_per_deg_lat = 110540  # Constant for latitude
            
            width_meters = (box_east - box_west) * meters_per_deg_lon
            height_meters = (box_north - box_south) * meters_per_deg_lat
            
            area_hectares = (width_meters * height_meters) / 10000
            
            # Determine category and color
            category = "vegetation_loss" if region_type == "loss" else "vegetation_gain"
            color = "#FF3030" if region_type == "loss" else "#00E5FF"
            
            bounding_boxes.append({
                "id": f"{region_type}_{idx+1}",
                "category": category,
                "bbox": {
                    "west": box_west,
                    "south": box_south,
                    "east": box_east,
                    "north": box_north
                },
                "statistics": {
                    "area_hectares": float(area_hectares),
                    "pixel_count": region["pixel_count"],
                    "mean_ndvi_change": region["mean_change"],
                    "std_ndvi_change": region["std_change"]
                },
                "visualization": {
                    "color": color,
                    "label": f"{'Loss' if region_type == 'loss' else 'Gain'} #{idx+1}"
                }
            })
        
        return bounding_boxes


# Singleton instance
change_region_detector = ChangeRegionDetector()
