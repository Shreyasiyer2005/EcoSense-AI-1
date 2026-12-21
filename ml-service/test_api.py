"""Test the NDVI comparison API endpoint"""
import requests
import json
import time

# Test data
payload = {
    "earlierProductId": "S2B_MSIL2A_20220605T051649_R062_T43PEP_20220605T173837",
    "earlierAcquisitionDate": "2022-06-05",
    "laterProductId": "S2A_MSIL2A_20220620T051701_R062_T43PEP_20220621T130224",
    "laterAcquisitionDate": "2022-06-20",
    "bbox": {
        "west": 75.7292,
        "south": 12.4154,
        "east": 75.7472,
        "north": 12.4334
    },
    "locationName": "Madikeri"
}

print("Testing NDVI comparison API...")
print(f"Payload: {json.dumps(payload, indent=2)}\n")

start = time.time()
try:
    response = requests.post(
        "http://localhost:8000/ndvi/compare-products",
        json=payload,
        timeout=60
    )
    duration = time.time() - start
    
    print(f"✅ Response received in {duration:.2f}s")
    print(f"Status Code: {response.status_code}")
    print(f"\nResponse:")
    print(json.dumps(response.json(), indent=2))
    
except requests.Timeout:
    duration = time.time() - start
    print(f"❌ Request timed out after {duration:.2f}s")
except Exception as e:
    duration = time.time() - start
    print(f"❌ Error after {duration:.2f}s: {e}")
