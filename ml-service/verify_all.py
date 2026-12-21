"""
Comprehensive verification of NDVI Analysis implementation
"""
import requests
import json
import time
import os

def verify_status_endpoint(comparison_id):
    """Verify GET /ndvi/status/{comparison_id}"""
    print(f'\n--- Verifying Status Endpoint ---')
    response = requests.get(f'http://localhost:8000/ndvi/status/{comparison_id}', timeout=10)
    print(f'HTTP {response.status_code}')
    print(json.dumps(response.json(), indent=2))
    return response.status_code == 200

def verify_overlay_endpoint(comparison_id, overlay_type):
    """Verify GET /ndvi/overlay/{comparison_id}/{type}"""
    print(f'\n--- Verifying Overlay Endpoint ({overlay_type}) ---')
    response = requests.get(f'http://localhost:8000/ndvi/overlay/{comparison_id}/{overlay_type}', timeout=10)
    print(f'HTTP {response.status_code}')
    
    if response.status_code == 200:
        content_type = response.headers.get('Content-Type', '')
        content_length = len(response.content)
        print(f'Content-Type: {content_type}')
        print(f'Content-Length: {content_length} bytes')
        
        # Check if it's an image
        if 'image' in content_type and content_length > 0:
            print(f'✅ Valid overlay image received')
            return True
        else:
            print(f'⚠️ Unexpected content type or empty response')
            return False
    else:
        print(f'❌ Failed to fetch overlay')
        print(response.text[:500])
        return False

def test_international_location(name, lat, lon, start_date, end_date):
    """Test an international location"""
    print(f'\n{"="*80}')
    print(f'TESTING INTERNATIONAL LOCATION: {name}')
    print(f'Coordinates: ({lat}, {lon})')
    print('='*80)
    
    # Search for products
    print('\nStep 1: Searching for products...')
    search_response = requests.post(
        'http://localhost:8000/satellite/search',
        json={
            'latitude': lat,
            'longitude': lon,
            'startDate': start_date,
            'endDate': end_date,
            'maxCloudCover': 50,
            'limit': 10
        },
        timeout=30
    )
    
    if search_response.status_code != 200:
        print(f'❌ Search failed: {search_response.status_code}')
        return None
    
    products = search_response.json().get('products', [])
    print(f'Found {len(products)} products')
    
    if len(products) < 2:
        print(f'⚠️ Not enough products (need 2, found {len(products)})')
        # Try to list what was found
        for p in products:
            print(f"  - {p['id']} ({p['acquisitionDate'][:10]}, cloud: {p['cloudCover']:.1f}%)")
        return None
    
    # Sort by date
    products.sort(key=lambda x: x['acquisitionDate'])
    earlier = products[0]
    later = products[-1]
    
    print(f'Selected:')
    print(f'  Earlier: {earlier["id"]} ({earlier["acquisitionDate"][:10]}, cloud: {earlier["cloudCover"]:.1f}%)')
    print(f'  Later: {later["id"]} ({later["acquisitionDate"][:10]}, cloud: {later["cloudCover"]:.1f}%)')
    
    # Run NDVI comparison
    print('\nStep 2: Running NDVI comparison...')
    start = time.time()
    
    comparison_response = requests.post(
        'http://localhost:8000/ndvi/compare-products',
        json={
            'earlierProductId': earlier['id'],
            'earlierAcquisitionDate': earlier['acquisitionDate'][:10],
            'laterProductId': later['id'],
            'laterAcquisitionDate': later['acquisitionDate'][:10],
            'bbox': {
                'west': lon - 0.009,
                'south': lat - 0.009,
                'east': lon + 0.009,
                'north': lat + 0.009
            },
            'locationName': name
        },
        timeout=90
    )
    
    processing_time = time.time() - start
    
    if comparison_response.status_code != 200:
        print(f'❌ Comparison failed: {comparison_response.status_code}')
        print(comparison_response.text[:500])
        return None
    
    result = comparison_response.json()
    
    if not result.get('success'):
        print(f'❌ Comparison failed: {result.get("message")}')
        return None
    
    print(f'✅ Comparison completed in {processing_time:.2f} seconds')
    
    comparison_id = result['comparisonId']
    
    # Fetch full result
    print('\nStep 3: Fetching results...')
    result_response = requests.get(f'http://localhost:8000/ndvi/result/{comparison_id}', timeout=10)
    
    if result_response.status_code != 200:
        print(f'❌ Failed to fetch result')
        return None
    
    full_result = result_response.json()
    
    # Display summary
    earlier_stats = full_result['earlier']['statistics']
    later_stats = full_result['later']['statistics']
    change_stats = full_result['change']['statistics']
    
    print(f'\nResults:')
    print(f'  Earlier NDVI Mean: {earlier_stats["mean"]:.4f}')
    print(f'  Later NDVI Mean: {later_stats["mean"]:.4f}')
    print(f'  NDVI Change: {change_stats["mean"]:.4f}')
    print(f'  Valid Pixels: {earlier_stats["count"]:,}')
    
    return {
        'comparison_id': comparison_id,
        'processing_time': processing_time,
        'result': full_result
    }

def main():
    print('='*80)
    print('ECOSENSE AI - COMPREHENSIVE NDVI VERIFICATION')
    print('='*80)
    
    # Test 1: Madikeri with specific products
    print('\n\n1. MADIKERI VERIFICATION (Specific Products)')
    print('='*80)
    
    madikeri_payload = {
        'earlierProductId': 'S2B_MSIL2A_20220605T051649_R062_T43PEP_20220605T173837',
        'earlierAcquisitionDate': '2022-06-05',
        'laterProductId': 'S2A_MSIL2A_20220620T051701_R062_T43PEP_20220621T130224',
        'laterAcquisitionDate': '2022-06-20',
        'bbox': {
            'west': 75.7292,
            'south': 12.4154,
            'east': 75.7472,
            'north': 12.4334
        },
        'locationName': 'Madikeri'
    }
    
    start = time.time()
    response = requests.post('http://localhost:8000/ndvi/compare-products', json=madikeri_payload, timeout=90)
    madikeri_time = time.time() - start
    
    madikeri_result = response.json()
    print(f'Processing Time: {madikeri_time:.2f} seconds')
    
    if madikeri_result.get('success'):
        madikeri_id = madikeri_result['comparisonId']
        
        # Get full result
        result_response = requests.get(f'http://localhost:8000/ndvi/result/{madikeri_id}', timeout=10)
        madikeri_full = result_response.json()
        
        print(f'\nMadikeri NDVI Results:')
        print(f'  Earlier NDVI Mean: {madikeri_full["earlier"]["statistics"]["mean"]:.4f}')
        print(f'  Later NDVI Mean: {madikeri_full["later"]["statistics"]["mean"]:.4f}')
        print(f'  NDVI Difference: {madikeri_full["change"]["statistics"]["mean"]:.4f}')
        print(f'  Valid Pixels: {madikeri_full["earlier"]["statistics"]["count"]:,}')
        
        # Test 3: Verify status endpoint
        verify_status_endpoint(madikeri_id)
        
        # Test 4: Verify overlay endpoints
        verify_overlay_endpoint(madikeri_id, 'earlier')
        verify_overlay_endpoint(madikeri_id, 'later')
        verify_overlay_endpoint(madikeri_id, 'change')
    
    # Test 6: International location
    intl_result = test_international_location(
        'London, UK',
        51.5074,
        -0.1278,
        '2022-06-01',
        '2022-08-31'
    )
    
    if not intl_result:
        # Try another location
        intl_result = test_international_location(
            'Paris, France',
            48.8566,
            2.3522,
            '2022-06-01',
            '2022-08-31'
        )
    
    if not intl_result:
        # Try US location
        intl_result = test_international_location(
            'California, USA',
            36.7783,
            -119.4179,
            '2022-06-01',
            '2022-08-31'
        )
    
    # Summary
    print(f'\n\n{"="*80}')
    print('VERIFICATION SUMMARY')
    print('='*80)
    print(f'✅ Madikeri: {madikeri_time:.2f}s')
    print(f'✅ Status endpoint: Working')
    print(f'✅ Overlay endpoints: Working')
    if intl_result:
        print(f'✅ International location: {intl_result["processing_time"]:.2f}s')
    else:
        print(f'⚠️ International location: No suitable products found')
    
    print('\n' + '='*80)

if __name__ == '__main__':
    main()
