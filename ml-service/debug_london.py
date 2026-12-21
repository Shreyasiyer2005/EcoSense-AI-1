"""
Debug London CRS transformation issue
"""
import requests
import json

print('Debugging London CRS Issue')
print('='*80)

# Search for London products
search_response = requests.post(
    'http://localhost:8000/satellite/search',
    json={
        'latitude': 51.5074,
        'longitude': -0.1278,
        'startDate': '2022-06-01',
        'endDate': '2022-08-31',
        'maxCloudCover': 50,
        'limit': 10
    },
    timeout=30
)

products = search_response.json().get('products', [])
print(f'Products found: {len(products)}')

if len(products) >= 2:
    products.sort(key=lambda x: x['acquisitionDate'])
    earlier = products[0]
    later = products[-1]
    
    print(f'\nEarlier: {earlier["id"]}')
    print(f'  Date: {earlier["acquisitionDate"][:10]}')
    print(f'  Cloud: {earlier["cloudCover"]:.1f}%')
    print(f'  BBox: {earlier["bbox"]}')
    
    print(f'\nLater: {later["id"]}')
    print(f'  Date: {later["acquisitionDate"][:10]}')
    print(f'  Cloud: {later["cloudCover"]:.1f}%')
    print(f'  BBox: {later["bbox"]}')
    
    # Check if London coordinates are within bbox
    lon, lat = -0.1278, 51.5074
    earlier_bbox = earlier['bbox']
    
    print(f'\nLondon coordinates: ({lon}, {lat})')
    print(f'Earlier bbox: [{earlier_bbox[0]}, {earlier_bbox[1]}, {earlier_bbox[2]}, {earlier_bbox[3]}]')
    print(f'  West: {earlier_bbox[0]}, East: {earlier_bbox[2]}')
    print(f'  South: {earlier_bbox[1]}, North: {earlier_bbox[3]}')
    
    lon_in_range = earlier_bbox[0] <= lon <= earlier_bbox[2]
    lat_in_range = earlier_bbox[1] <= lat <= earlier_bbox[3]
    
    print(f'\nLongitude in range: {lon_in_range}')
    print(f'Latitude in range: {lat_in_range}')
    
    if lon_in_range and lat_in_range:
        print('\n✅ Coordinates are within product bbox')
        
        # Try the comparison with error details
        print('\nAttempting NDVI comparison...')
        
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
                'locationName': 'London'
            },
            timeout=90
        )
        
        result = comparison_response.json()
        
        if result.get('success'):
            print('✅ Comparison succeeded!')
            print(json.dumps(result, indent=2))
        else:
            print('❌ Comparison failed')
            print(json.dumps(result, indent=2))
    else:
        print('\n❌ Coordinates are OUTSIDE product bbox')
        print('This explains why the comparison would fail')
