"""Test fetching NDVI comparison result"""
import requests
import json

comparison_id = "6cbca25b-f06f-426a-aafa-6785b069beca"

print(f"Fetching result for comparison {comparison_id}...\n")

try:
    response = requests.get(
        f"http://localhost:8000/ndvi/result/{comparison_id}",
        timeout=10
    )
    
    print(f"Status Code: {response.status_code}")
    result = response.json()
    
    print(f"\n{'='*80}")
    print("NDVI COMPARISON RESULT")
    print('='*80)
    
    if result.get('success'):
        print(f"\nLocation: {result.get('location_name', 'Unknown')}")
        print(f"Comparison ID: {result.get('comparisonId', 'Unknown')}")
        
        # Earlier NDVI
        earlier = result.get('earlier', {})
        print(f"\nEarlier Image:")
        print(f"  Product ID: {earlier.get('product_id', 'Unknown')}")
        if 'statistics' in earlier:
            stats = earlier['statistics']
            print(f"  NDVI Mean: {stats.get('mean', 0):.4f}")
            print(f"  NDVI Median: {stats.get('median', 0):.4f}")
            print(f"  NDVI Std: {stats.get('std', 0):.4f}")
            print(f"  NDVI Range: [{stats.get('min', 0):.4f}, {stats.get('max', 0):.4f}]")
            print(f"  Valid Pixels: {stats.get('count', 0):,}")
        
        # Later NDVI
        later = result.get('later', {})
        print(f"\nLater Image:")
        print(f"  Product ID: {later.get('product_id', 'Unknown')}")
        if 'statistics' in later:
            stats = later['statistics']
            print(f"  NDVI Mean: {stats.get('mean', 0):.4f}")
            print(f"  NDVI Median: {stats.get('median', 0):.4f}")
            print(f"  NDVI Std: {stats.get('std', 0):.4f}")
            print(f"  NDVI Range: [{stats.get('min', 0):.4f}, {stats.get('max', 0):.4f}]")
            print(f"  Valid Pixels: {stats.get('count', 0):,}")
        
        # Change
        change = result.get('change', {})
        print(f"\nChange (Later - Earlier):")
        if 'statistics' in change:
            stats = change['statistics']
            print(f"  Mean Change: {stats.get('mean', 0):.4f} ({'increase' if stats.get('mean', 0) > 0 else 'decrease'})")
            print(f"  Median Change: {stats.get('median', 0):.4f}")
            print(f"  Std: {stats.get('std', 0):.4f}")
            print(f"  Range: [{stats.get('min', 0):.4f}, {stats.get('max', 0):.4f}]")
        
        # Analysis
        analysis = result.get('analysis', {})
        if analysis:
            print(f"\nVegetation Change Analysis:")
            total = analysis.get('total_pixels', 0)
            loss = analysis.get('vegetation_loss', 0)
            gain = analysis.get('vegetation_gain', 0)
            stable = analysis.get('stable_vegetation', 0)
            
            print(f"  Total Pixels: {total:,}")
            print(f"  Vegetation Loss: {loss:,} ({loss/total*100:.1f}%)")
            print(f"  Vegetation Gain: {gain:,} ({gain/total*100:.1f}%)")
            print(f"  Stable Vegetation: {stable:,} ({stable/total*100:.1f}%)")
        
        print(f"\n✅ NDVI comparison completed successfully!")
    else:
        print(f"\n❌ Error: {result.get('message', 'Unknown error')}")
    
    print('='*80)
    
except Exception as e:
    print(f"❌ Error: {e}")
