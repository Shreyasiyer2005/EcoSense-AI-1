import requests
import json
import time

print('='*80)
print('2. MYSURU API RESPONSE VERIFICATION')
print('='*80)

# Search for products first
search_payload = {
    'latitude': 12.2958,
    'longitude': 76.6394,
    'startDate': '2022-06-01',
    'endDate': '2022-07-31',
    'maxCloudCover': 50,
    'limit': 5
}

search_response = requests.post('http://localhost:8000/satellite/search', json=search_payload, timeout=30)
products = search_response.json().get('products', [])
products.sort(key=lambda x: x['acquisitionDate'])

if len(products) >= 2:
    earlier = products[0]
    later = products[-1]
    
    print(f'Products found: {len(products)}')
    print(f'Earlier: {earlier["id"]} ({earlier["acquisitionDate"][:10]})')
    print(f'Later: {later["id"]} ({later["acquisitionDate"][:10]})')
    
    # Run comparison
    payload = {
        'earlierProductId': earlier['id'],
        'earlierAcquisitionDate': earlier['acquisitionDate'][:10],
        'laterProductId': later['id'],
        'laterAcquisitionDate': later['acquisitionDate'][:10],
        'bbox': {
            'west': 76.6304,
            'south': 12.2868,
            'east': 76.6484,
            'north': 12.3048
        },
        'locationName': 'Mysuru'
    }
    
    start = time.time()
    response = requests.post('http://localhost:8000/ndvi/compare-products', json=payload, timeout=90)
    processing_time = time.time() - start
    
    result = response.json()
    print(f'\nInitial Response (HTTP {response.status_code}):')
    print(json.dumps(result, indent=2))
    print(f'\nProcessing Time: {processing_time:.2f} seconds')
    
    if result.get('success'):
        comparison_id = result['comparisonId']
        result_response = requests.get(f'http://localhost:8000/ndvi/result/{comparison_id}', timeout=10)
        full_result = result_response.json()
        
        print(f'\nFull NDVI Result (HTTP {result_response.status_code}):')
        print(json.dumps(full_result, indent=2))
else:
    print('Not enough products found')
