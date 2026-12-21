"""
Test Madikeri with exact frontend parameters
"""
import requests
import json
from datetime import datetime, timedelta

lat = 12.4244
lon = 75.7382

earlier_date = '2022-06-04'
earlier_start = (datetime.strptime(earlier_date, '%Y-%m-%d') - timedelta(days=30)).isoformat()
earlier_end = (datetime.strptime(earlier_date, '%Y-%m-%d') + timedelta(days=30)).isoformat()

print('MADIKERI FRONTEND REQUEST (Earlier Date)')
print('='*80)

payload = {
    'latitude': lat,
    'longitude': lon,
    'startDate': earlier_start,
    'endDate': earlier_end,
    'maxCloudCover': 20,
    'limit': 10
}

print(f'Request: {json.dumps(payload, indent=2)}')
print()

response = requests.post('http://localhost:8000/satellite/search', json=payload, timeout=30)
result = response.json()

print(f'Success: {result.get("success")}')
print(f'Count: {result.get("count")}')

if result.get('products'):
    print(f'\nProducts:')
    for p in result['products'][:5]:
        print(f"  - {p['id']} ({p['acquisitionDate'][:10]}, {p['cloudCover']:.1f}% cloud)")
