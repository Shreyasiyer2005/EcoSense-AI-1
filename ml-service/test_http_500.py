"""
Reproduce the HTTP 500 error with actual satellite products
Test complete workflow: search → select products → NDVI comparison
"""
import requests
import json
import time

def test_complete_workflow(location_name, lat, lon):
    print(f'\n{"="*80}')
    print(f'TESTING COMPLETE WORKFLOW: {location_name}')
    print(f'Coordinates: ({lat}, {lon})')
    print('='*80)
    
    # Step 1: Search for products
    print('\nStep 1: Searching for satellite products...')
    search_response = requests.post('http://localhost:8000/satellite/search', json={
        'latitude': lat,
        'longitude': lon,
        'startDate': '2022-05-01',
        'endDate': '2022-07-31',
        'maxCloudCover': 40,
        'limit': 10
    }, timeout=30)
    
    search_result = search_response.json()
    
    if not search_result.get('success') or search_result.get('count', 0) < 2:
        print(f'❌ Insufficient products: {search_result.get("count", 0)}')
        return False
    
    products = search_result['products']
    products.sort(key=lambda x: x['acquisitionDate'])
    
    earlier = products[0]
    later = products[-1]
    
    print(f'✅ Found {len(products)} products')
    print(f'  Earlier: {earlier["id"]} ({earlier["acquisitionDate"][:10]}, {earlier["cloudCover"]:.1f}% cloud)')
    print(f'  Later: {later["id"]} ({later["acquisitionDate"][:10]}, {later["cloudCover"]:.1f}% cloud)')
    
    # Step 2: Run NDVI comparison
    print('\nStep 2: Running NDVI comparison...')
    
    bbox = {
        'west': lon - 0.009,
        'south': lat - 0.009,
        'east': lon + 0.009,
        'north': lat + 0.009
    }
    
    comparison_payload = {
        'earlierProductId': earlier['id'],
        'earlierAcquisitionDate': earlier['acquisitionDate'][:10],
        'laterProductId': later['id'],
        'laterAcquisitionDate': later['acquisitionDate'][:10],
        'bbox': bbox,
        'locationName': location_name
    }
    
    print(f'\nComparison Request:')
    print(json.dumps(comparison_payload, indent=2))
    
    start = time.time()
    
    try:
        comparison_response = requests.post(
            'http://localhost:8000/ndvi/compare-products',
            json=comparison_payload,
            timeout=120
        )
        
        duration = time.time() - start
        
        print(f'\nResponse Status: {comparison_response.status_code}')
        print(f'Processing Time: {duration:.2f}s')
        
        if comparison_response.status_code == 500:
            print('\n❌ HTTP 500 ERROR')
            print('Response:')
            print(comparison_response.text[:1000])
            return False
        
        result = comparison_response.json()
        
        if result.get('success'):
            print(f'\n✅ Comparison successful!')
            print(f'Comparison ID: {result.get("comparisonId")}')
            return True
        else:
            print(f'\n❌ Comparison failed: {result.get("message")}')
            print(f'Error: {result.get("error")}')
            return False
            
    except requests.Timeout:
        print(f'\n❌ Request timed out after {time.time() - start:.2f}s')
        return False
    except Exception as e:
        print(f'\n❌ Exception: {e}')
        return False

# Test Gonikoppal (reproduce the error)
test_complete_workflow('Gonikoppal, India', 12.1833, 75.9276)
