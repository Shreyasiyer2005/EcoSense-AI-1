"""
Land Cover Classification API Routes
Rule-based spectral classification (no trained model)
"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from typing import List, Dict, Any, Optional
import numpy as np
import httpx
import rasterio
from rasterio.windows import from_bounds, Window
from rasterio.warp import transform_bounds
from rasterio.env import Env
import planetary_computer as pc
from app.services.land_cover import land_cover_classifier
import logging
import asyncio

router = APIRouter(prefix="/land-cover", tags=["land-cover"])
logger = logging.getLogger(__name__)


class LandCoverRequest(BaseModel):
    """Request model for land cover classification"""
    blue: List[List[float]] = Field(..., description="Blue band (B02) as 2D array")
    green: List[List[float]] = Field(..., description="Green band (B03) as 2D array")
    red: List[List[float]] = Field(..., description="Red band (B04) as 2D array")
    nir: List[List[float]] = Field(..., description="NIR band (B08) as 2D array")
    swir1: List[List[float]] = Field(..., description="SWIR1 band (B11) as 2D array")
    swir2: List[List[float]] = Field(..., description="SWIR2 band (B12) as 2D array")
    nodata_value: Optional[float] = Field(None, description="No data value")
    bbox: Optional[Dict[str, float]] = Field(default=None, description="Bounding box {west, south, east, north} in EPSG:4326")
    resolution: Optional[int] = Field(default=20, description="Spatial resolution in meters (10 or 20)")


class LandCoverResponse(BaseModel):
    """Response model for land cover classification"""
    success: bool
    classification: List[List[int]] = Field(..., description="Classification mask (class IDs 1-7)")
    statistics: Dict[str, Any]
    classes: Dict[int, Dict[str, str]]
    message: str


@router.post("/classify", response_model=LandCoverResponse)
async def classify_land_cover(request: LandCoverRequest):
    """
    Classify land cover using rule-based spectral analysis.

    Returns 7-class classification:
    1. Water
    2. Dense Vegetation / Forest
    3. Moderate Vegetation / Cropland
    4. Sparse Vegetation / Grassland
    5. Bare Soil
    6. Built-up Area
    7. Barren Land

    NOTE: This uses spectral index thresholds, NOT a trained ML model.
    """
    try:
        # Convert to numpy arrays
        blue = np.array(request.blue, dtype=np.float32)
        green = np.array(request.green, dtype=np.float32)
        red = np.array(request.red, dtype=np.float32)
        nir = np.array(request.nir, dtype=np.float32)
        swir1 = np.array(request.swir1, dtype=np.float32)
        swir2 = np.array(request.swir2, dtype=np.float32)

        # Validate dimensions
        shape = blue.shape
        for band, name in [(green, "green"), (red, "red"), (nir, "nir"),
                           (swir1, "swir1"), (swir2, "swir2")]:
            if band.shape != shape:
                raise HTTPException(
                    status_code=400,
                    detail=f"{name} band shape {band.shape} doesn't match blue band {shape}"
                )

        # Classify
        classification, stats = land_cover_classifier.classify(
            blue=blue,
            green=green,
            red=red,
            nir=nir,
            swir1=swir1,
            swir2=swir2,
            nodata_value=request.nodata_value
        )

        # Get class info
        classes = land_cover_classifier.get_class_info()

        # Calculate area statistics if bbox provided
        area_stats = None
        if request.bbox:
            try:
                # Validate bbox has required fields
                required_fields = ['west', 'south', 'east', 'north']
                if all(field in request.bbox for field in required_fields):
                    area_stats = land_cover_classifier.calculate_area_statistics(
                        statistics=stats,
                        bbox=request.bbox,
                        resolution_meters=request.resolution or 20
                    )
                    logger.info(f"Area statistics calculated: {area_stats['total_area_hectares']:.2f} ha")
                else:
                    logger.warning(f"Bbox missing required fields: {request.bbox}")
            except Exception as e:
                logger.error(f"Area calculation failed: {str(e)}")
                # Don't fail the entire request, just log the error

        response_data = {
            "success": True,
            "classification": classification.tolist(),
            "statistics": stats,
            "classes": classes,
            "message": "Classification complete using rule-based spectral analysis (not a trained ML model)"
        }

        # Add area statistics if available
        if area_stats:
            response_data["statistics"]["area_statistics"] = area_stats

        return response_data

    except ValueError as e:
        logger.error(f"Validation error: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

    except Exception as e:
        logger.error(f"Classification error: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"Land cover classification failed: {str(e)}"
        )


@router.get("/classes")
async def get_classes():
    """Get land cover class definitions"""
    return {
        "success": True,
        "classes": land_cover_classifier.get_class_info(),
        "method": "rule-based spectral classification",
        "note": "This classifier uses spectral index thresholds, not a trained ML model."
    }



class LandCoverProductRequest(BaseModel):
    """Request for product-based land cover classification"""
    productId: str = Field(..., description="Sentinel-2 product ID")
    acquisitionDate: str = Field(..., description="Acquisition date (YYYY-MM-DD)")
    bbox: Dict[str, float] = Field(..., description="Bounding box {west, south, east, north}")
    resolution: Optional[int] = Field(20, description="Resolution in meters (10 or 20)")


class LandCoverProductResponse(BaseModel):
    """Response for product-based classification"""
    success: bool
    productId: str
    acquisitionDate: str
    classification: List[List[int]]
    statistics: Dict[str, Any]
    classes: Dict[int, Dict[str, str]]
    metadata: Dict[str, Any]
    message: str


@router.post("/classify-product", response_model=LandCoverProductResponse)
async def classify_land_cover_product(request: LandCoverProductRequest):
    """
    Classify land cover for a Sentinel-2 product using Microsoft Planetary Computer.
    
    Fetches all 6 required bands (B02, B03, B04, B08, B11, B12) and classifies.
    No credentials required - uses free Microsoft Planetary Computer API.
    """
    try:
        logger.info(f"[Land Cover] ===== CLASSIFICATION REQUEST START =====")
        logger.info(f"[Land Cover] Product: {request.productId}")
        logger.info(f"[Land Cover] Date: {request.acquisitionDate}")
        logger.info(f"[Land Cover] BBox: {request.bbox}")
        logger.info(f"[Land Cover] Resolution: {request.resolution}")
        
        # Fetch all 6 bands from Planetary Computer
        logger.info(f"[Land Cover] Step 1: Fetching multispectral bands...")
        bands_data = await _fetch_multispectral_bands(
            request.productId,
            request.bbox,
            request.resolution
        )
        logger.info(f"[Land Cover] Step 1 complete: All bands fetched")
        
        # Convert raw Sentinel-2 numbers (DN) to real reflectance (0-1).
        # Scenes processed with baseline 04.00 (acquired after 2022-01-25) carry a -1000 offset.
        offset = -1000.0 if str(request.acquisitionDate)[:10] >= "2022-01-25" else 0.0
        def _refl(arr):
            out = (arr.astype(np.float32) + offset) / 10000.0
            return np.clip(out, 0.0, 1.5)
        logger.info(f"[Land Cover] Step 2: Running classification (reflectance offset {offset})...")
        classification, stats = await asyncio.to_thread(
            land_cover_classifier.classify,
            blue=_refl(bands_data['B02']),
            green=_refl(bands_data['B03']),
            red=_refl(bands_data['B04']),
            nir=_refl(bands_data['B08']),
            swir1=_refl(bands_data['B11']),
            swir2=_refl(bands_data['B12']),
            nodata_value=None
        )
        logger.info(f"[Land Cover] Step 2 complete: Classification done")
        
        # Get class info
        classes = land_cover_classifier.get_class_info()
        
        # Calculate area statistics
        area_stats = None
        try:
            logger.info(f"[Land Cover] Step 3: Calculating area statistics...")
            area_stats = land_cover_classifier.calculate_area_statistics(
                statistics=stats,
                bbox=request.bbox,
                resolution_meters=request.resolution or 20
            )
            logger.info(f"[Land Cover] Step 3 complete: Area = {area_stats['total_area_hectares']:.2f} ha")
        except Exception as e:
            logger.warning(f"[Land Cover] Area calculation warning: {e}")
        
        response_stats = dict(stats)
        if area_stats:
            response_stats["area_statistics"] = area_stats
        
        logger.info(f"[Land Cover] ===== CLASSIFICATION SUCCESSFUL =====")
        
        return LandCoverProductResponse(
            success=True,
            productId=request.productId,
            acquisitionDate=request.acquisitionDate,
            classification=classification.tolist(),
            statistics=response_stats,
            classes=classes,
            metadata={
                "bbox": request.bbox,
                "dimensions": {
                    "width": classification.shape[1],
                    "height": classification.shape[0]
                },
                "resolution_meters": request.resolution,
                "method": "rule-based spectral classification",
                "source": "Microsoft Planetary Computer"
            },
            message="Classification complete using rule-based spectral analysis"
        )
        
    except asyncio.TimeoutError:
        logger.error(f"[Land Cover] ===== TIMEOUT ERROR =====")
        raise HTTPException(
            status_code=504,
            detail=f"Land cover classification timed out. Network or service may be slow."
        )
    except Exception as e:
        logger.error(f"[Land Cover] ===== ERROR ===== {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail=f"Land cover classification failed: {str(e)}"
        )


async def _fetch_multispectral_bands(
    product_id: str,
    bbox: Dict[str, float],
    resolution: int
) -> Dict[str, np.ndarray]:
    """
    Fetch 6 bands from Planetary Computer for land cover classification.
    Bands: B02 (Blue), B03 (Green), B04 (Red), B08 (NIR), B11 (SWIR1), B12 (SWIR2)
    
    Handles mixed resolution bands:
    - B02, B03, B04, B08: 10m native resolution
    - B11, B12: 20m native resolution
    
    Strategy: Use 20m resolution for all bands (downsampling 10m bands to match SWIR)
    This preserves geospatial alignment and avoids interpolation artifacts in SWIR bands.
    """
    logger.info(f"[Land Cover] Fetching bands from {product_id} at 20m resolution")

    # FAST PATH: Microsoft's data API cuts out the 6 bands on its servers (one small download)
    try:
        import math
        from app.services.lulc_location import lulc_location_service as _pc
        lat = (bbox["south"] + bbox["north"]) / 2.0
        w_m = (bbox["east"] - bbox["west"]) * 111320.0 * math.cos(math.radians(lat))
        h_m = (bbox["north"] - bbox["south"]) * 110540.0
        res = max(10, int(resolution or 20))
        wpx, hpx = int(round(w_m / res)), int(round(h_m / res))
        sc = min(1.0, 1000.0 / max(wpx, hpx, 1))
        wpx, hpx = max(16, int(wpx * sc)), max(16, int(hpx * sc))
        names = ['B02', 'B03', 'B04', 'B08', 'B11', 'B12']
        quick = await _pc._read_bands_fast(product_id, (bbox["west"], bbox["south"], bbox["east"], bbox["north"]),
                                           0, names, width=wpx, height=hpx, resampling='nearest')
        if quick is not None:
            for k in quick:
                quick[k] = np.where(quick[k] == 0, np.nan, quick[k]).astype(np.float32)
            logger.info(f"[Land Cover] Fast data API ok: {quick['B02'].shape}")
            return quick
    except Exception as e:
        logger.warning(f"[Land Cover] Fast data API failed ({type(e).__name__}: {e}) - using local download")
    
    try:
        # Get product from STAC
        logger.info(f"[Land Cover] Fetching STAC item from Planetary Computer...")
        async with httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=30.0)) as client:
            stac_url = "https://planetarycomputer.microsoft.com/api/stac/v1"
            response = await client.get(
                f"{stac_url}/collections/sentinel-2-l2a/items/{product_id}"
            )
            response.raise_for_status()
            item = response.json()
        logger.info(f"[Land Cover] STAC item retrieved successfully")
        
        # Sign assets
        signed_item = await asyncio.to_thread(pc.sign, item)
        
        # Get band URLs
        band_names = ['B02', 'B03', 'B04', 'B08', 'B11', 'B12']
        band_urls = {name: signed_item["assets"][name]["href"] for name in band_names}
        
        logger.info(f"[Land Cover] Fetching {len(band_names)} bands in parallel")
        
        # Fetch reference band (B11 at 20m) to get target shape
        bounds = (bbox["west"], bbox["south"], bbox["east"], bbox["north"])
        def _open_reference():
            with rasterio.open(band_urls['B11']) as src:
                bbox_in_src_crs = transform_bounds("EPSG:4326", src.crs, *bounds)
                window = from_bounds(*bbox_in_src_crs, transform=src.transform)
                clipped_window = Window(
                    col_off=max(0, int(window.col_off)),
                    row_off=max(0, int(window.row_off)),
                    width=min(int(window.width), src.width - max(0, int(window.col_off))),
                    height=min(int(window.height), src.height - max(0, int(window.row_off)))
                )
                return (clipped_window.height, clipped_window.width), src.crs, src.window_transform(clipped_window)

        target_shape, target_crs, target_transform = await asyncio.to_thread(_open_reference)
        
        logger.info(f"[Land Cover] Target shape: {target_shape}, CRS: {target_crs}")
        
        # Fetch all bands in parallel with resampling to target shape
        tasks = [
            _fetch_band_resampled(
                band_urls[name], 
                bbox, 
                name,
                target_shape,
                target_crs,
                target_transform
            ) 
            for name in band_names
        ]
        band_arrays = await asyncio.gather(*tasks)
        
        # Build result dict
        result = {name: array for name, array in zip(band_names, band_arrays)}
        
        # Verify all bands have same shape
        shapes = {name: arr.shape for name, arr in result.items()}
        logger.info(f"[Land Cover] Band shapes: {shapes}")
        
        if len(set(shapes.values())) > 1:
            raise ValueError(f"Band shape mismatch after resampling: {shapes}")
        
        logger.info(f"[Land Cover] All bands fetched and aligned: {result['B02'].shape}")
        
        return result
        
    except Exception as e:
        logger.error(f"[Land Cover] Band fetch error: {str(e)}")
        raise


def _fetch_band_resampled_sync(
    url: str,
    bbox: Dict[str, float],
    band_name: str,
    target_shape: tuple,
    target_crs,
    target_transform
) -> np.ndarray:
    """
    Fetch a single band from a COG URL and resample to target shape/CRS/transform.
    
    Uses rasterio's reproject function for proper geospatial resampling with
    pixel alignment preservation. Optimized for remote COG reading.
    """
    try:
        from rasterio.warp import reproject, Resampling
        from rasterio.env import Env
        
        bounds = (bbox["west"], bbox["south"], bbox["east"], bbox["north"])
        
        # Use rasterio environment with optimized settings for remote COGs
        with Env(
            GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',
            CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',
            GDAL_HTTP_TIMEOUT='30',
            GDAL_HTTP_MAX_RETRY='3',
            GDAL_HTTP_RETRY_DELAY='1'
        ):
            with rasterio.open(url) as src:
                # Reproject bbox to source CRS
                bbox_in_src_crs = transform_bounds(
                    "EPSG:4326",
                    src.crs,
                    bounds[0], bounds[1], bounds[2], bounds[3]
                )
                
                # Calculate window in source
                window = from_bounds(*bbox_in_src_crs, transform=src.transform)
                
                # Clip to raster bounds
                clipped_window = Window(
                    col_off=max(0, int(window.col_off)),
                    row_off=max(0, int(window.row_off)),
                    width=min(int(window.width), src.width - max(0, int(window.col_off))),
                    height=min(int(window.height), src.height - max(0, int(window.row_off)))
                )
                
                if clipped_window.width <= 0 or clipped_window.height <= 0:
                    raise ValueError(f"BBox does not intersect with {band_name} imagery")
                
                # Read source band with windowed reading (only fetches required data)
                source_array = src.read(1, window=clipped_window, masked=True)
                source_transform = src.window_transform(clipped_window)
                
                # Create destination array
                destination = np.zeros(target_shape, dtype=np.float32)
                
                # Reproject source to target shape/CRS/transform
                reproject(
                    source=source_array,
                    destination=destination,
                    src_transform=source_transform,
                    src_crs=src.crs,
                    dst_transform=target_transform,
                    dst_crs=target_crs,
                    resampling=Resampling.bilinear,
                    src_nodata=0,
                    dst_nodata=np.nan
                )
                
                # Handle masked values
                destination[destination == 0] = np.nan
        
        logger.info(f"[Land Cover] {band_name} resampled: {destination.shape}")
        return destination
        
    except Exception as e:
        logger.error(f"[Land Cover] Error fetching/resampling {band_name}: {str(e)}")
        raise


async def _fetch_band_resampled(url, bbox, band_name, target_shape, target_crs, target_transform):
    """Run the (blocking) raster read in a worker thread so the server stays responsive."""
    return await asyncio.to_thread(
        _fetch_band_resampled_sync, url, bbox, band_name, target_shape, target_crs, target_transform
    )
