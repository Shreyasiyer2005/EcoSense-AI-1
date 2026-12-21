"""
Direct test script to capture full traceback of NDVI comparison error
"""
import sys
import traceback
import asyncio
from app.services.ndvi_comparison import NDVIComparisonService

async def test_ndvi_comparison():
    """Test NDVI comparison with real products"""
    
    # Real products from Madikeri search results
    earlier_product = "S2B_MSIL2A_20220605T051649_R062_T43PEP_20220605T173837"
    earlier_date = "2022-06-05"
    later_product = "S2A_MSIL2A_20220620T051701_R062_T43PEP_20220621T130224"
    later_date = "2022-06-20"
    
    # Madikeri coordinates - create smaller 2km bbox
    latitude = 12.4244
    longitude = 75.7382
    # ~2km bbox (0.009 degrees ~ 1km)
    bbox = {
        "west": longitude - 0.009,
        "south": latitude - 0.009,
        "east": longitude + 0.009,
        "north": latitude + 0.009
    }
    
    print(f"Testing NDVI comparison:")
    print(f"  Earlier: {earlier_product} ({earlier_date})")
    print(f"  Later: {later_product} ({later_date})")
    print(f"  Location: ({latitude}, {longitude})")
    print(f"  BBox: {bbox}")
    print()
    
    try:
        service = NDVIComparisonService()
        print("Service initialized")
        
        # Start comparison (async)
        result = await service.start_comparison(
            earlier_product_id=earlier_product,
            earlier_date=earlier_date,
            later_product_id=later_product,
            later_date=later_date,
            bbox=bbox,
            location_name="Madikeri"
        )
        
        # Extract comparison ID from result
        if isinstance(result, dict):
            comparison_id = result.get('comparisonId')
            if not result.get('success'):
                print(f"\n❌ Comparison start failed: {result.get('error', 'Unknown error')}")
                return 1
        else:
            comparison_id = result
        
        print(f"\nComparison started with ID: {comparison_id}")
        
        # Wait for completion
        import time
        max_wait = 60
        waited = 0
        while waited < max_wait:
            status = service.get_status(comparison_id)
            print(f"Status: {status['status']} (waited {waited}s)")
            
            if status['status'] == 'completed':
                result = service.get_result(comparison_id)
                print("\n✅ SUCCESS!")
                print(f"Result keys: {list(result.keys())}")
                if 'earlier_ndvi' in result:
                    print(f"Earlier NDVI mean: {result['earlier_ndvi'].get('mean', 'N/A')}")
                if 'later_ndvi' in result:
                    print(f"Later NDVI mean: {result['later_ndvi'].get('mean', 'N/A')}")
                if 'change' in result:
                    print(f"Change: {result['change']}")
                break
            elif status['status'] == 'failed':
                print(f"\n❌ Comparison failed: {status.get('error', 'Unknown error')}")
                return 1
            
            time.sleep(2)
            waited += 2
        else:
            print(f"\n❌ Timeout after {max_wait}s")
            return 1
            
    except Exception as e:
        print("\n❌ ERROR!")
        print(f"Error type: {type(e).__name__}")
        print(f"Error message: {str(e)}")
        print("\n" + "="*80)
        print("FULL TRACEBACK:")
        print("="*80)
        traceback.print_exc()
        print("="*80)
        return 1
    
    return 0

if __name__ == "__main__":
    sys.exit(asyncio.run(test_ndvi_comparison()))
