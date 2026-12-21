"""
Land Cover Classification with Background Job Processing

Provides async classification with job status tracking.
"""

from fastapi import APIRouter, HTTPException, BackgroundTasks
from pydantic import BaseModel, Field
from typing import Optional
import asyncio
import logging
import httpx
import planetary_computer as pc
import rasterio
from rasterio.windows import from_bounds, Window
from rasterio.warp import transform_bounds
import numpy as np

from app.services.job_manager import job_manager, JobStatus
from app.services.land_cover import land_cover_classifier

router = APIRouter(prefix="/land-cover", tags=["land-cover-jobs"])
logger = logging.getLogger(__name__)


class LandCoverJobRequest(BaseModel):
    """Request for land cover classification job"""
    productId: str = Field(..., description="Sentinel-2 product ID")
    bbox: dict = Field(..., description="Bounding box {west, south, east, north}")
    resolution: int = Field(20, description="Target resolution in meters")


class LandCoverJobResponse(BaseModel):
    """Response with job ID"""
    success: bool
    job_id: str
    message: str
    estimated_time: str = "30-120 seconds"


class JobStatusResponse(BaseModel):
    """Job status response"""
    job_id: str
    status: str
    progress: int
    stage: str
    created_at: str
    error: Optional[str] = None


class JobResultResponse(BaseModel):
    """Job result response"""
    success: bool
    job_id: str
    productId: str
    classification: list
    statistics: dict
    classes: dict
    metadata: dict


async def process_land_cover_classification(
    job_id: str,
    product_id: str,
    bbox: dict,
    resolution: int
):
    """Background task to process land cover classification"""
    try:
        logger.info(f"[LandCoverJob] Starting job {job_id} for product {product_id}")
        job_manager.update_job_status(job_id, JobStatus.PROCESSING, progress=10, stage="Fetching product metadata")
        
        # Get product from STAC
        stac_url = "https://planetarycomputer.microsoft.com/api/stac/v1"
        
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.get(f"{stac_url}/collections/sentinel-2-l2a/items/{product_id}")
            response.raise_for_status()
            item = response.json()
        
        signed_item = await asyncio.to_thread(pc.sign, item)
        
        job_manager.update_job_status(job_id, JobStatus.PROCESSING, progress=20, stage="Reading spectral bands")
        logger.info(f"[LandCoverJob] Reading bands for {product_id}")
        
        # Get band URLs (B02=Blue, B03=Green, B04=Red, B08=NIR, B11=SWIR1, B12=SWIR2)
        band_urls = {
            "blue": signed_item["assets"]["B02"]["href"],
            "green": signed_item["assets"]["B03"]["href"],
            "red": signed_item["assets"]["B04"]["href"],
            "nir": signed_item["assets"]["B08"]["href"],
            "swir1": signed_item["assets"]["B11"]["href"],
            "swir2": signed_item["assets"]["B12"]["href"]
        }
        
        bounds = (bbox["west"], bbox["south"], bbox["east"], bbox["north"])
        
        # Read all bands in parallel worker threads (keeps the server responsive)
        import asyncio
        import concurrent.futures

        def read_band(band_url):
            with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MULTIPLEX="YES",
                              GDAL_HTTP_MAX_RETRY="3", GDAL_HTTP_RETRY_DELAY="1"):
                with rasterio.open(band_url) as src:
                    bbox_in_src_crs = transform_bounds("EPSG:4326", src.crs, *bounds)
                    window = from_bounds(*bbox_in_src_crs, transform=src.transform)
                    clipped_window = Window(
                        col_off=max(0, int(window.col_off)),
                        row_off=max(0, int(window.row_off)),
                        width=min(int(window.width), src.width - max(0, int(window.col_off))),
                        height=min(int(window.height), src.height - max(0, int(window.row_off)))
                    )
                    return src.read(1, window=clipped_window).astype(np.float32)

        def read_all_bands():
            with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
                futs = {name: ex.submit(read_band, url) for name, url in band_urls.items()}
                return {name: f.result() for name, f in futs.items()}

        bands_data = await asyncio.to_thread(read_all_bands)
        job_manager.update_job_status(job_id, JobStatus.PROCESSING, progress=80, stage="Read all spectral bands")

        job_manager.update_job_status(job_id, JobStatus.PROCESSING, progress=85, stage="Classifying land cover")
        logger.info(f"[LandCoverJob] Classifying...")
        
        # Run classification
        classification_result = await asyncio.to_thread(
            land_cover_classifier.classify,
            blue=bands_data["blue"],
            green=bands_data["green"],
            red=bands_data["red"],
            nir=bands_data["nir"],
            swir1=bands_data["swir1"],
            swir2=bands_data["swir2"],
            bbox=bbox,
            resolution=resolution
        )
        
        job_manager.update_job_status(job_id, JobStatus.PROCESSING, progress=95, stage="Generating statistics")
        
        # Prepare result
        result = {
            "productId": product_id,
            "classification": classification_result["classification"],
            "statistics": classification_result["statistics"],
            "classes": classification_result["classes"],
            "metadata": {
                "bbox": bbox,
                "resolution": resolution,
                "dimensions": {
                    "width": bands_data["blue"].shape[1],
                    "height": bands_data["blue"].shape[0]
                }
            }
        }
        
        job_manager.set_job_result(job_id, result)
        job_manager.update_job_status(job_id, JobStatus.COMPLETED, progress=100, stage="Completed")
        
        logger.info(f"[LandCoverJob] ✅ Job {job_id} completed successfully")
        
    except Exception as e:
        error_msg = str(e)
        logger.error(f"[LandCoverJob] ❌ Job {job_id} failed: {error_msg}", exc_info=True)
        job_manager.update_job_status(job_id, JobStatus.FAILED, error=error_msg, stage="Failed")


@router.post("/classify-job", response_model=LandCoverJobResponse)
async def submit_land_cover_job(request: LandCoverJobRequest, background_tasks: BackgroundTasks):
    """
    Submit land cover classification as background job.
    Returns job ID immediately for status polling.
    """
    try:
        # Create job
        job_id = job_manager.create_job(
            job_type="land_cover_classification",
            metadata={
                "productId": request.productId,
                "bbox": request.bbox,
                "resolution": request.resolution
            }
        )
        
        # Submit background task
        background_tasks.add_task(
            process_land_cover_classification,
            job_id,
            request.productId,
            request.bbox,
            request.resolution
        )
        
        logger.info(f"[LandCoverJob] Submitted job {job_id}")
        
        return LandCoverJobResponse(
            success=True,
            job_id=job_id,
            message=f"Classification job submitted for product {request.productId}"
        )
        
    except Exception as e:
        logger.error(f"[LandCoverJob] Failed to submit job: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/job-status/{job_id}", response_model=JobStatusResponse)
async def get_job_status(job_id: str):
    """Get status of a land cover classification job"""
    job = job_manager.get_job(job_id)
    
    if not job:
        raise HTTPException(status_code=404, detail=f"Job {job_id} not found")
    
    return JobStatusResponse(
        job_id=job["id"],
        status=job["status"],
        progress=job["progress"],
        stage=job["stage"],
        created_at=job["created_at"].isoformat(),
        error=job.get("error")
    )


@router.get("/job-result/{job_id}", response_model=JobResultResponse)
async def get_job_result(job_id: str):
    """Get result of completed land cover classification job"""
    job = job_manager.get_job(job_id)
    
    if not job:
        raise HTTPException(status_code=404, detail=f"Job {job_id} not found")
    
    if job["status"] != JobStatus.COMPLETED:
        raise HTTPException(
            status_code=400, 
            detail=f"Job {job_id} not completed (status: {job['status']})"
        )
    
    result = job["result"]
    if not result:
        raise HTTPException(status_code=500, detail="Job completed but result missing")
    
    return JobResultResponse(
        success=True,
        job_id=job_id,
        **result
    )


@router.get("/jobs/stats")
async def get_jobs_stats():
    """Get job manager statistics"""
    return job_manager.get_stats()
