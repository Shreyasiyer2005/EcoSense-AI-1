"""
RGB Satellite Image API Routes

Endpoint for generating true-color RGB images from Sentinel-2 products.
"""

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
import logging

from app.services.rgb_image import rgb_image_service

router = APIRouter(prefix="/satellite", tags=["satellite_images"])
logger = logging.getLogger(__name__)


@router.get("/image/{product_id}")
async def get_satellite_rgb_image(
    product_id: str,
    west: float = Query(..., description="West longitude"),
    south: float = Query(..., description="South latitude"),
    east: float = Query(..., description="East longitude"),
    north: float = Query(..., description="North latitude"),
    width: int = Query(512, ge=128, le=2048, description="Image width in pixels"),
    height: int = Query(512, ge=128, le=2048, description="Image height in pixels")
):
    """
    Generate a true-color RGB PNG image from a Sentinel-2 product.
    
    Uses the same Microsoft Planetary Computer infrastructure as NDVI comparison.
    
    Args:
        product_id: Sentinel-2 product ID (e.g., S2A_MSIL2A_...)
        west, south, east, north: Bounding box in WGS84 coordinates
        width, height: Output image dimensions in pixels
        
    Returns:
        PNG image with true-color visualization (Red, Green, Blue bands)
    """
    try:
        logger.info(
            f"[RGB API] Image request: product={product_id}, "
            f"bbox=({west},{south},{east},{north}), size={width}x{height}"
        )
        
        # Validate bbox
        if west >= east or south >= north:
            raise HTTPException(
                status_code=400,
                detail="Invalid bounding box: west must be < east and south must be < north"
            )
        
        if abs(west) > 180 or abs(east) > 180 or abs(south) > 90 or abs(north) > 90:
            raise HTTPException(
                status_code=400,
                detail="Invalid coordinates: longitude must be [-180,180], latitude must be [-90,90]"
            )
        
        # Generate RGB image
        bbox = {"west": west, "south": south, "east": east, "north": north}
        
        result = await rgb_image_service.generate_rgb_image(
            product_id=product_id,
            bbox=bbox,
            width=width,
            height=height
        )
        
        # Result can be bytes or tuple of (bytes, quality_metrics)
        if isinstance(result, tuple):
            png_bytes, quality_metrics = result
        else:
            png_bytes = result
            quality_metrics = None
        
        logger.info(f"[RGB API] ✅ Image generated: {len(png_bytes)} bytes")
        
        # Build response headers
        headers = {
            "Cache-Control": "public, max-age=86400",
            "X-Product-Id": product_id,
            "Access-Control-Allow-Origin": "*",
            "Cross-Origin-Resource-Policy": "cross-origin"
        }
        
        # Add quality metrics if available
        if quality_metrics:
            headers["X-Valid-Data-Percent"] = f"{quality_metrics['valid_data']:.1f}"
            headers["X-Cloud-Percent"] = f"{quality_metrics['cloud_total']:.1f}"
        
        # Return PNG image
        return Response(
            content=png_bytes,
            media_type="image/png",
            headers=headers
        )
        
    except Exception as e:
        logger.error(f"[RGB API] ❌ Failed to generate image: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to generate satellite image: {str(e)}"
        )
