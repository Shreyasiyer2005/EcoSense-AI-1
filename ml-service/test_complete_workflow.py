"""
Complete end-to-end test of NDVI analysis workflow
Tests satellite search and NDVI comparison for multiple locations
"""
import requests
import json
import time

def test_location(name, lat, lon):
    """Test complete workflow for a location"""
    print(f"\n{'='*80}")
    print(f"Testing: {name}")
    print(f"Location: ({lat}, {lon})")
    print('='*80)
    
    # Step 1: Search for products
    print("\n1. Searching for Sentinel-2 products...")
    search_start = time.time()
    
    search_response = requests.post(
        "http://localhost:8000/satellite/search",
        json={
            "latitude": lat,
            "longitude": lon,
            "startDate": "2022-06-01",
            "endDate": "2022-07-31",
            "maxCloudCover": 50,
            "limit": 5
        },
        timeout=30
    )
    
    search_time = time.time() - search_start
    
    if search_response.status_code != 200:
        print(f"❌ Search failed: {search_response.status_code}")
        return False
    
    result = search_response.json()
    products = result.get('products', [])
    
    print(f"✅ Found {len(products)} products in {search_time:.2f}s")
    
    if len(products) < 2:
        print(f"⚠️  Not enough products for comparison (need 2, found {len(products)})")
        return False
    
    # Sort by date and select earliest and latest
    products.sort(key=lambda x: x['acquisitionDate'])
    earlier = products[0]
    later = products[-1]
    
    print(f"   Earlier: {earlier['id']} ({earlier['acquisitionDate'][:10]}, {earlier['cloudCover']:.1f}% cloud)")
    print(f"   Later: {later['id']} ({later['acquisitionDate'][:10]}, {later['cloudCover']:.1f}% cloud)")
    
    # Step 2: Run NDVI comparison
    print("\n2. Running NDVI comparison...")
    comparison_start = time.time()
    
    comparison_response = requests.post(
        "http://localhost:8000/ndvi/compare-products",
        json={
            "earlierProductId": earlier['id'],
            "earlierAcquisitionDate": earlier['acquisitionDate'][:10],
            "laterProductId": later['id'],
            "laterAcquisitionDate": later['acquisitionDate'][:10],
            "bbox": {
                "west": lon - 0.009,
                "south": lat - 0.009,
                "east": lon + 0.009,
                "north": lat + 0.009
            },
            "locationName": name
        },
        timeout=90
    )
    
    comparison_time = time.time() - comparison_start
    
    if comparison_response.status_code != 200:
        print(f"❌ Comparison failed: {comparison_response.status_code}")
        print(comparison_response.text)
        return False
    
    comp_result = comparison_response.json()
    
    if not comp_result.get('success'):
        print(f"❌ Comparison failed: {comp_result.get('message')}")
        return False
    
    print(f"✅ Comparison completed in {comparison_time:.2f}s")
    
    # Step 3: Fetch results
    print("\n3. Fetching results...")
    comparison_id = comp_result['comparisonId']
    
    result_response = requests.get(
        f"http://localhost:8000/ndvi/result/{comparison_id}",
        timeout=10
    )
    
    if result_response.status_code != 200:
        print(f"❌ Failed to fetch result: {result_response.status_code}")
        return False
    
    ndvi_result = result_response.json()
    
    # Display results
    earlier_stats = ndvi_result['earlier']['statistics']
    later_stats = ndvi_result['later']['statistics']
    change_stats = ndvi_result['change']['statistics']
    analysis = ndvi_result.get('analysis', {})
    
    print(f"\n   Earlier NDVI:")
    print(f"      Mean: {earlier_stats['mean']:.4f}")
    print(f"      Range: [{earlier_stats['min']:.4f}, {earlier_stats['max']:.4f}]")
    print(f"      Pixels: {earlier_stats['count']:,}")
    
    print(f"\n   Later NDVI:")
    print(f"      Mean: {later_stats['mean']:.4f}")
    print(f"      Range: [{later_stats['min']:.4f}, {later_stats['max']:.4f}]")
    print(f"      Pixels: {later_stats['count']:,}")
    
    print(f"\n   Change:")
    print(f"      Mean: {change_stats['mean']:.4f} ({'increase' if change_stats['mean'] > 0 else 'decrease'})")
    print(f"      Range: [{change_stats['min']:.4f}, {change_stats['max']:.4f}]")
    
    if analysis:
        total = analysis['total_pixels']
        loss = analysis['vegetation_loss']
        gain = analysis['vegetation_gain']
        stable = analysis['stable_vegetation']
        print(f"\n   Vegetation Analysis:")
        print(f"      Loss: {loss:,} pixels ({loss/total*100:.1f}%)")
        print(f"      Gain: {gain:,} pixels ({gain/total*100:.1f}%)")
        print(f"      Stable: {stable:,} pixels ({stable/total*100:.1f}%)")
    
    # Performance check
    total_time = search_time + comparison_time
    print(f"\n   Total Time: {total_time:.2f}s {'✅' if total_time < 30 else '⚠️ '}")
    
    print(f"\n✅ {name} test PASSED")
    return True

def main():
    """Run tests for multiple locations"""
    print("="*80)
    print("ECOSENSE AI - NDVI ANALYSIS COMPLETE WORKFLOW TEST")
    print("="*80)
    
    test_locations = [
        ("Madikeri, Coorg", 12.4244, 75.7382),
        ("Mysuru, Karnataka", 12.2958, 76.6394),
        ("Bengaluru, Karnataka", 12.9716, 77.5946),
    ]
    
    results = {}
    
    for name, lat, lon in test_locations:
        try:
            success = test_location(name, lat, lon)
            results[name] = success
        except Exception as e:
            print(f"\n❌ Error testing {name}: {e}")
            results[name] = False
    
    # Summary
    print(f"\n\n{'='*80}")
    print("TEST SUMMARY")
    print('='*80)
    
    passed = sum(1 for r in results.values() if r)
    total = len(results)
    
    for name, success in results.items():
        status = "✅ PASS" if success else "❌ FAIL"
        print(f"{status} - {name}")
    
    print(f"\nTotal: {passed}/{total} tests passed")
    
    if passed == total:
        print("\n🎉 ALL TESTS PASSED! NDVI Analysis is fully functional.")
    else:
        print(f"\n⚠️  {total - passed} test(s) failed")
    
    print('='*80)

if __name__ == "__main__":
    main()
