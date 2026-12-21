"""Test with EXACT frontend date format and parameters"""
import requests
from datetime import datetime, timedelta

lat = 12.1833
lon = 75.9276
earlier_date = '2022-06-04'

# Frontend creates dates using JavaScript toISOString()
earlier_start = (datetime.strptime(earlier_date, '%Y-%m-%d') - timedelta(days=30))
earlier_end = (datetime.strptime(earlier_date, '%Y-%m-%d') + timedelta(days=30))

# Frontend sends as ISO string
start_iso = earlier_start.isoformat()
end_iso = earlier_end.isoformat()

print(f'Gonikoppal - Testing exact frontend workflow')
print(f'Target date: {earlier_date}')
print(f'Search window: {start_iso} to {end_iso}')
print()

payload = {
    'latitude': lat,
    'longitude': lon,
    'startDate': start_iso,
    'endDate': end_iso,
    'maxCloudCover': 40,
    'limit': 10
}

response = requests.post('http://localhost:8000/satellite/search', json=payload, timeout=30)
result = response.json()

print(f'Success: {result["success"]}')
print(f'Count: {result["count"]}')

if result.get('products'):
    print('\nProducts:')
    for p in result['products']:
        print(f'  - {p["acquisitionDate"][:10]}: {p["cloudCover"]:.1f}% cloud')
else:
    print('\n❌ No products found')
    print(f'Error: {result.get("error")}')
    print(f'Message: {result.get("message")}')
