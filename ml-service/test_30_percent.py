import requests

for location in [('Madikeri', 12.4244, 75.7382), ('Gonikoppal', 12.1833, 75.9276)]:
    name, lat, lon = location
    r = requests.post('http://localhost:8000/satellite/search', json={
        'latitude': lat,
        'longitude': lon,
        'startDate': '2022-05-05T00:00:00',
        'endDate': '2022-07-04T00:00:00',
        'maxCloudCover': 30,
        'limit': 10
    }, timeout=30)
    
    result = r.json()
    print(f'{name}: {result["count"]} products')
    for p in result.get('products', [])[:3]:
        print(f'  - {p["acquisitionDate"][:10]}: {p["cloudCover"]:.1f}%')
    print()
