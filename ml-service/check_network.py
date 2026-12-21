"""Quick network check for EcoSense AI. Run:  python check_network.py   (ML server must be stopped first)"""
import time, sys
import httpx

def step(name, fn):
    t = time.time()
    try:
        r = fn()
        print(f"[OK]   {name}  ({time.time()-t:.1f}s)  {r}")
        return r
    except Exception as e:
        print(f"[FAIL] {name}  ({time.time()-t:.1f}s)  {type(e).__name__}: {str(e)[:200]}")
        return None

print("Testing... (each step can take up to 30 seconds)\n")
c = httpx.Client(timeout=30)
step("1. Microsoft STAC catalog", lambda: c.get("https://planetarycomputer.microsoft.com/api/stac/v1/").status_code)
body = {"collections": ["sentinel-2-l2a"], "bbox": [75.70, 12.40, 75.78, 12.45], "datetime": "2026-10-01/2026-12-20", "limit": 3}
res = step("2. STAC search (Madikeri)", lambda: c.post("https://planetarycomputer.microsoft.com/api/stac/v1/search", json=body).json())
if not res or not res.get("features"):
    print("\nNo scenes found -> cannot continue."); sys.exit()
item = res["features"][0]
print("   scene:", item["id"])
import planetary_computer as pc
signed = step("3. Sign the download link", lambda: pc.sign(item))
if not signed: sys.exit()
url = signed["assets"]["B04"]["href"]
def read():
    import rasterio
    from rasterio.env import Env
    with Env(GDAL_HTTP_TIMEOUT="25", GDAL_HTTP_MAX_RETRY="2"):
        with rasterio.open(url) as src:
            a = src.read(1, window=((2000, 2400), (2000, 2400)), out_shape=(100, 100))
            return f"read ok {a.shape}"
step("4. Read a small piece of a satellite band", read)
print("\nDone. Send me a screenshot of this window.")
