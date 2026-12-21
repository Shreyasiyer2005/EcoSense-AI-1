"""
Test the exact frontend request for Gonikoppal
"""
import requests
import json
from datetime import datetime, timedelta

# Gonikoppal coordinates
lat = 12.1833
lon = 75.9276

# Calculate date range (30 days before and after 2022-06-04)
earlier_date = '2022-06-04'
earlier_start = (datetime.strptime(earlier_date, '%Y-%m-%d') - timedelta(days=30)).isoformat()
earlier_end = (datetime.strptime(earlier_date, '%Y-%m-%d') + timedelta(days=30)).isoformat()

print('='*80)
print('REPRODUCING GONIKOPPAL FRONTEND REQUEST')
print('='*80)
print(f'Location: Gonikoppal ({lat}, {lon})')
print(f'Target Date: {earlier_date}')
print(f'Search Window: {earlier_start[:10]} to {earlier_end[:10]}')
print()

payload = {
    'latitude': lat,
    'longitude': lon,
    'startDate': earlier_start,
    'endDate': earlier_end,
    'maxCloudCover': 20,
    'limit': 10
}

print('Request Payload:')
print(json.dumps(payload, indent=2))
print()

try:
    response = requests.post('http://localhost:8000/satellite/search', json=payload, timeout=30)
    result = response.json()
    
    print(f'Response (HTTP {response.status_code}):')
    print(json.dumps(result, indent=2))
    
    if result.get('products'):
        print(f'\n✅ Found {len(result["products"])} products')
        for p in result['products'][:5]:
            print(f"  - {p['id']} ({p['acquisitionDate'][:10]}, {p['cloudCover']:.1f}% cloud)")
    else:
        print(f'\n❌ No products found')
        
except Exception as e:
    print(f'❌ Error: {e}')
