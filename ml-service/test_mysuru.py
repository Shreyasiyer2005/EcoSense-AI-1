"""Test NDVI comparison for Mysuru"""
import requests
import json
import time

# Mysuru coordinates
latitude = 12.2958
longitude = 76.6394

print("Step 1: Search for Sentinel-2 products in Mysuru...")
print(f"Location: ({latitude}, {longitude})")

# First search for products
search_payload = {
    "latitude": latitude,
    "longitude": longitude,
    "startDate": "2022-06-01",
    "endDate": "2022-07-31",
    "maxCloudCover": 50,  # Increased cloud cover tolerance
    "limit": 10
}

search_response = requests.post(
    "http://localhost:8000/satellite/search",
    json=search_payload,
    timeout=30
)

search_result = search_response.json()
print(f"\n✅ Found {len(search_result.get('products', []))} products")

if len(search_result.get('products', [])) >= 2:
    products = search_result['products']
    
    # Sort by date
    products.sort(key=lambda x: x['acquisitionDate'])
    
    earlier = products[0]
    later = products[-1]
    
    print(f"\nSelected products:")
    print(f"  Earlier: {earlier['id']} ({earlier['acquisitionDate'][:10]})")
    print(f"  Later: {later['id']} ({later['acquisitionDate'][:10]})")
    
    # Now run NDVI comparison
    print(f"\nStep 2: Running NDVI comparison...")
    
    comparison_payload = {
        "earlierProductId": earlier['id'],
        "earlierAcquisitionDate": earlier['acquisitionDate'][:10],
        "laterProductId": later['id'],
        "laterAcquisitionDate": later['acquisitionDate'][:10],
        "bbox": {
            "west": longitude - 0.009,
            "south": latitude - 0.009,
            "east": longitude + 0.009,
            "north": latitude + 0.009
        },
        "locationName": "Mysuru"
    }
    
    start = time.time()
    comparison_response = requests.post(
        "http://localhost:8000/ndvi/compare-products",
        json=comparison_payload,
        timeout=90
    )
    duration = time.time() - start
    
    comparison_result = comparison_response.json()
    
    if comparison_result.get('success'):
        print(f"✅ Comparison completed in {duration:.2f}s")
        
        comparison_id = comparison_result['comparisonId']
        
        # Fetch result
        result_response = requests.get(
            f"http://localhost:8000/ndvi/result/{comparison_id}",
            timeout=10
        )
        result = result_response.json()
        
        print(f"\n{'='*80}")
        print(f"NDVI COMPARISON - MYSURU")
        print('='*80)
        print(f"\nLocation: {result.get('location_name')}")
        
        earlier_stats = result['earlier']['statistics']
        later_stats = result['later']['statistics']
        change_stats = result['change']['statistics']
        
        print(f"\nEarlier NDVI Mean: {earlier_stats['mean']:.4f}")
        print(f"Later NDVI Mean: {later_stats['mean']:.4f}")
        print(f"Change: {change_stats['mean']:.4f} ({'increase' if change_stats['mean'] > 0 else 'decrease'})")
        
        analysis = result.get('analysis', {})
        if analysis:
            total = analysis['total_pixels']
            loss = analysis['vegetation_loss']
            gain = analysis['vegetation_gain']
            print(f"\nVegetation Loss: {loss:,} pixels ({loss/total*100:.1f}%)")
            print(f"Vegetation Gain: {gain:,} pixels ({gain/total*100:.1f}%)")
        
        print('='*80)
        print(f"\n✅ Mysuru test successful!")
    else:
        print(f"❌ Comparison failed: {comparison_result.get('message')}")
else:
    print(f"❌ Not enough products found for comparison (need 2, found {len(search_result.get('products', []))})")
