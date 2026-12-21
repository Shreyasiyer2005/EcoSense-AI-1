"""
Test NDVI comparison for multiple global locations
Verifies the system works worldwide across different continents and UTM zones
"""
import requests
import json
import time

def test_location(name, lat, lon, start_date, end_date):
    """Test complete workflow for a location"""
    print(f'\n{"="*80}')
    print(f'{name}')
    print(f'Coordinates: ({lat}, {lon})')
    print(f'Date Range: {start_date} to {end_date}')
    print('='*80)
    
    # Step 1: Search
    print('\n1. Searching for products...')
    search_response = requests.post('http://localhost:8000/satellite/search', json={
        'latitude': lat,
        'longitude': lon,
        'startDate': start_date,
        'endDate': end_date,
        'maxCloudCover': 50,  # Relaxed for global testing
        'limit': 10
    }, timeout=30)
    
    if search_response.status_code != 200:
        print(f'❌ Search failed: HTTP {search_response.status_code}')
        return {'success': False, 'error': 'search_failed'}
    
    search_result = search_response.json()
    
    if search_result.get('count', 0) < 2:
        print(f'⚠️  Only {search_result.get("count", 0)} products found (need 2)')
        return {'success': False, 'error': 'insufficient_products'}
    
    products = search_result['products']
    products.sort(key=lambda x: x['acquisitionDate'])
    
    earlier = products[0]
    later = products[-1]
    
    print(f'✅ Found {len(products)} products')
    print(f'  Earlier: {earlier["acquisitionDate"][:10]} ({earlier["cloudCover"]:.1f}% cloud)')
    print(f'  Later: {later["acquisitionDate"][:10]} ({later["cloudCover"]:.1f}% cloud)')
    
    # Step 2: NDVI Comparison
    print('\n2. Running NDVI comparison...')
    
    bbox = {
        'west': lon - 0.009,
        'south': lat - 0.009,
        'east': lon + 0.009,
        'north': lat + 0.009
    }
    
    start = time.time()
    
    try:
        comparison_response = requests.post('http://localhost:8000/ndvi/compare-products', json={
            'earlierProductId': earlier['id'],
            'earlierAcquisitionDate': earlier['acquisitionDate'][:10],
            'laterProductId': later['id'],
            'laterAcquisitionDate': later['acquisitionDate'][:10],
            'bbox': bbox,
            'locationName': name
        }, timeout=90)
        
        duration = time.time() - start
        
        if comparison_response.status_code != 200:
            print(f'❌ HTTP {comparison_response.status_code}')
            print(f'   Response: {comparison_response.text[:300]}')
            return {'success': False, 'error': f'http_{comparison_response.status_code}'}
        
        result = comparison_response.json()
        
        if not result.get('success'):
            print(f'❌ Comparison failed: {result.get("error")}')
            return {'success': False, 'error': result.get('error')}
        
        # Step 3: Get result
        print(f'✅ Comparison succeeded in {duration:.1f}s')
        
        comparison_id = result['comparisonId']
        result_response = requests.get(f'http://localhost:8000/ndvi/result/{comparison_id}', timeout=10)
        
        if result_response.status_code != 200:
            print(f'❌ Result fetch failed: HTTP {result_response.status_code}')
            return {'success': False, 'error': 'result_fetch_failed'}
        
        ndvi_result = result_response.json()
        
        earlier_stats = ndvi_result['earlier']['statistics']
        later_stats = ndvi_result['later']['statistics']
        change_stats = ndvi_result['change']['statistics']
        
        print(f'\n3. NDVI Results:')
        print(f'  Earlier NDVI: {earlier_stats["mean"]:.4f} ({earlier_stats["count"]:,} pixels)')
        print(f'  Later NDVI: {later_stats["mean"]:.4f} ({later_stats["count"]:,} pixels)')
        print(f'  Change: {change_stats["mean"]:.4f}')
        
        return {
            'success': True,
            'processing_time': duration,
            'earlier_ndvi': earlier_stats['mean'],
            'later_ndvi': later_stats['mean'],
            'change': change_stats['mean'],
            'pixels': earlier_stats['count']
        }
        
    except requests.Timeout:
        print(f'❌ Timeout after {time.time() - start:.1f}s')
        return {'success': False, 'error': 'timeout'}
    except Exception as e:
        print(f'❌ Exception: {e}')
        return {'success': False, 'error': str(e)}

# Test locations across different continents and UTM zones
test_locations = [
    # Asia
    ('Gonikoppal, India', 12.1833, 75.9276, '2022-05-01', '2022-07-31'),
    ('Mysuru, India', 12.2958, 76.6394, '2022-05-01', '2022-07-31'),
    ('Bengaluru, India', 12.9716, 77.5946, '2022-05-01', '2022-07-31'),
    
    # Europe
    ('London, UK', 51.5074, -0.1278, '2022-06-01', '2022-08-31'),
    ('Paris, France', 48.8566, 2.3522, '2022-06-01', '2022-08-31'),
    
    # Africa
    ('Nairobi, Kenya', -1.2921, 36.8219, '2022-06-01', '2022-08-31'),
    
    # North America
    ('Los Angeles, USA', 34.0522, -118.2437, '2022-06-01', '2022-08-31'),
    
    # South America
    ('São Paulo, Brazil', -23.5505, -46.6333, '2022-06-01', '2022-08-31'),
    
    # Australia
    ('Sydney, Australia', -33.8688, 151.2093, '2022-06-01', '2022-08-31'),
]

print('='*80)
print('GLOBAL NDVI COMPARISON TEST')
print('Testing locations across all continents')
print('='*80)

results = {}

for location_data in test_locations:
    name = location_data[0]
    result = test_location(*location_data)
    results[name] = result
    
    # Small delay between tests
    if result['success']:
        time.sleep(2)

# Summary
print(f'\n\n{"="*80}')
print('TEST SUMMARY')
print('='*80)

successful = sum(1 for r in results.values() if r['success'])
total = len(results)

for name, result in results.items():
    status = '✅ PASS' if result['success'] else '❌ FAIL'
    error = f" ({result.get('error')})" if not result['success'] else ''
    print(f'{status} - {name}{error}')

print(f'\nTotal: {successful}/{total} locations successful')
print(f'Success Rate: {successful/total*100:.1f}%')

if successful < total:
    print('\n⚠️  Some locations failed - review errors above')
else:
    print('\n🎉 ALL LOCATIONS PASSED - Global functionality confirmed!')

print('='*80)
