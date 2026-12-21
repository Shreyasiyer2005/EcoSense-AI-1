"""
Yearly NDVI trend: one point per year for the SAME month (so seasons are compared fairly).
Each call handles ONE year, so the page can fill the chart progressively.
Nothing is estimated: if no usable scene exists, the year is reported as insufficient data.
"""
import asyncio
import calendar
import logging
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Optional, Dict, Any

import numpy as np
from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services.sentinel_search import sentinel_search_service

router = APIRouter(prefix="/trend", tags=["trend"])
logger = logging.getLogger(__name__)
_POOL = ThreadPoolExecutor(6)
_CACHE: Dict[str, Dict[str, Any]] = {}


class TrendBBox(BaseModel):
    west: float
    south: float
    east: float
    north: float


class TrendPointRequest(BaseModel):
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    year: int = Field(..., ge=2015, le=2100)
    month: int = Field(..., ge=1, le=12)
    bbox: Optional[TrendBBox] = None


def _mean_ndvi(product: Dict[str, Any], bbox: Dict[str, float]) -> Optional[Dict[str, float]]:
    """Mean NDVI of cloud-free pixels inside the area (reads small overview versions of the bands)."""
    import rasterio
    from rasterio.env import Env
    from rasterio.windows import from_bounds, Window
    from rasterio.warp import transform_bounds, Resampling
    import planetary_computer as pc
    import httpx

    pid = product["id"]
    m0 = re.search(r"MSIL2A_(\d{8})", pid)
    offset0 = 1000.0 if (m0 and m0.group(1) >= "20220125") else 0.0
    # FAST PATH: Microsoft's data API reads the three bands on its servers and returns one tiny file
    try:
        import math
        from rasterio.io import MemoryFile
        lat = (bbox["south"] + bbox["north"]) / 2.0
        wm = (bbox["east"] - bbox["west"]) * 111320.0 * math.cos(math.radians(lat))
        hm = (bbox["north"] - bbox["south"]) * 110540.0
        k = 160.0 / max(wm, hm, 1.0)
        wpx, hpx = max(16, int(wm * k)), max(16, int(hm * k))
        url = (f"https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/"
               f"{bbox['west']},{bbox['south']},{bbox['east']},{bbox['north']}/{wpx}x{hpx}.tif")
        params = [("collection", "sentinel-2-l2a"), ("item", pid), ("asset_as_band", "true"), ("resampling", "nearest"),
                  ("assets", "B04"), ("assets", "B08"), ("assets", "SCL")]
        rr = httpx.get(url, params=params, timeout=40)
        if rr.status_code == 200 and len(rr.content) > 500:
            with MemoryFile(rr.content) as mf:
                with mf.open() as ds:
                    a = ds.read().astype("float32")
            if a.shape[0] >= 3:
                r = np.where(a[0] > 0, a[0] - offset0, np.nan)
                n = np.where(a[1] > 0, a[1] - offset0, np.nan)
                s_ = a[2]
                good = (~np.isnan(r)) & (~np.isnan(n)) & ~np.isin(s_, [0, 1, 3, 8, 9, 10, 11]) & ((r + n) > 0)
                frac = float(good.mean())
                if good.sum() < 20:
                    return {"valid": frac * 100, "ndvi": None}
                nd = (n[good] - r[good]) / (n[good] + r[good])
                return {"valid": frac * 100, "ndvi": float(np.clip(nd, -1, 1).mean())}
    except Exception as e:
        logger.warning(f"[Trend] fast path failed ({type(e).__name__}: {e}) - using local download")

    item = httpx.get(f"https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-2-l2a/items/{pid}", timeout=30).json()
    assets = pc.sign(item)["assets"]
    m = re.search(r"MSIL2A_(\d{8})", pid)
    offset = 1000.0 if (m and m.group(1) >= "20220125") else 0.0
    out_shape = None

    def read(url, shape=None):
        nonlocal out_shape
        with Env(GDAL_HTTP_TIMEOUT="10", GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
            with rasterio.open(url) as src:
                b = transform_bounds("EPSG:4326", src.crs, bbox["west"], bbox["south"], bbox["east"], bbox["north"])
                w = from_bounds(*b, transform=src.transform)
                c0, r0 = max(0, int(w.col_off)), max(0, int(w.row_off))
                win = Window(c0, r0, min(int(w.width), src.width - c0), min(int(w.height), src.height - r0))
                if win.width <= 0 or win.height <= 0:
                    return None
                if shape is None:
                    f = max(1, int(max(win.width, win.height) / 160))   # ~160 px across is plenty for a mean
                    shape = (max(1, int(win.height) // f), max(1, int(win.width) // f))
                    out_shape = shape
                return src.read(1, window=win, out_shape=shape, resampling=Resampling.nearest, masked=True)

    red = read(assets["B04"]["href"])
    if red is None:
        return None
    nir = read(assets["B08"]["href"], out_shape)
    scl = read(assets["SCL"]["href"], out_shape)
    r = np.ma.filled(red.astype("float32"), np.nan) - offset
    n = np.ma.filled(nir.astype("float32"), np.nan) - offset
    s = np.ma.filled(scl.astype("float32"), 0)
    good = (~np.isnan(r)) & (~np.isnan(n)) & ~np.isin(s, [0, 1, 3, 8, 9, 10, 11]) & ((r + n) > 0)
    frac = float(good.mean())
    if good.sum() < 20:
        return {"valid": frac * 100, "ndvi": None}
    ndvi = (n[good] - r[good]) / (n[good] + r[good])
    return {"valid": frac * 100, "ndvi": float(np.clip(ndvi, -1, 1).mean())}


@router.post("/point")
async def trend_point(req: TrendPointRequest):
    now = datetime.utcnow()
    if (req.year, req.month) > (now.year, now.month):
        return {"success": True, "year": req.year, "ndvi": None, "reason": "In the future"}
    bb = req.bbox.dict() if req.bbox else {
        "west": req.longitude - 0.04, "south": req.latitude - 0.04,
        "east": req.longitude + 0.04, "north": req.latitude + 0.04}
    key = f"{round(req.latitude,3)}|{round(req.longitude,3)}|{req.year}|{req.month}|{round(bb['east']-bb['west'],3)}"
    if key in _CACHE:
        return _CACHE[key]

    last = calendar.monthrange(req.year, req.month)[1]
    res = await sentinel_search_service.search_products(
        latitude=req.latitude, longitude=req.longitude,
        start_date=f"{req.year}-{req.month:02d}-01", end_date=f"{req.year}-{req.month:02d}-{last:02d}",
        max_cloud_cover=60.0, limit=8, aoi=[bb['west'], bb['south'], bb['east'], bb['north']])
    prods = res.get("products", []) if res.get("success") else []
    usable = [p for p in prods if (p.get("validCoverage") is None or p["validCoverage"] >= 90)]
    usable.sort(key=lambda p: p.get("cloudCover", 100))
    out: Dict[str, Any] = {"success": True, "year": req.year, "ndvi": None, "reason": "No clear satellite scene this month"}
    loop = asyncio.get_running_loop()
    for p in usable[:3]:
        try:
            r = await asyncio.wait_for(loop.run_in_executor(_POOL, _mean_ndvi, p, bb), timeout=60)
        except Exception as e:
            logger.warning(f"[Trend] {p['id']} failed: {e}")
            continue
        if r and r["ndvi"] is not None and r["valid"] >= 50:
            out = {"success": True, "year": req.year, "ndvi": round(r["ndvi"], 3),
                   "date": p["acquisitionDate"][:10], "product_id": p["id"], "cloud": p.get("cloudCover"), "valid": round(r["valid"], 1)}
            break
    # cache real results always; cache "no data" only when the search itself worked
    if out["ndvi"] is not None or res.get("success"):
        _CACHE[key] = out
    return out
