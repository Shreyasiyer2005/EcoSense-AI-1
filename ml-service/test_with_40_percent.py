import requests
from datetime import datetime, timedelta

for location in [('Madikeri', 12.4244, 75.7382), ('Gonikoppal', 12.1833, 75.9276)]:
    name, lat, lon = location
    
    earlier_date = '2022-06-04'
    earlier_start = (datetime.strptime(earlier_date, '%Y-%m-%d') - timedelta(days=30)).isoformat()
    earlier_end = (datetime.strptime(earlier_date, '%Y-%m-%d') + timedelta(days=30)).isoformat()
    
    r = requests.post('http://localhost:8000/satellite/search', json={
        'latitude': lat,
        'longitude': lon,
        'startDate': earlier_start,
        'endDate': earlier_end,
        'maxCloudCover': 40,
        'limit': 10
    }, timeout=30)
    
    result = r.json()
    print(f'{name}: {result["count"]} products')
    for p in result.get('products', [])[:3]:
        print(f'  - {p["acquisitionDate"][:10]}: {p["cloudCover"]:.1f}%')
    print()
