"""
Test Gonikoppal with relaxed constraints
"""
import requests
import json
from datetime import datetime, timedelta

lat = 12.1833
lon = 75.9276

print('='*80)
print('GONIKOPPAL - RELAXED SEARCH')
print('='*80)

# Test 1: Higher cloud cover
print('\n1. Testing with 50% cloud cover limit...')
payload = {
    'latitude': lat,
    'longitude': lon,
    'startDate': '2022-05-05T00:00:00',
    'endDate': '2022-07-04T00:00:00',
    'maxCloudCover': 50,
    'limit': 20
}

response = requests.post('http://localhost:8000/satellite/search', json=payload, timeout=30)
result = response.json()
print(f'Found {result.get("count", 0)} products')

if result.get('products'):
    for p in result['products'][:5]:
        print(f"  - {p['id']} ({p['acquisitionDate'][:10]}, {p['cloudCover']:.1f}% cloud)")

# Test 2: Wider date range
print('\n2. Testing with wider date range (entire 2022)...')
payload2 = {
    'latitude': lat,
    'longitude': lon,
    'startDate': '2022-01-01T00:00:00',
    'endDate': '2022-12-31T00:00:00',
    'maxCloudCover': 50,
    'limit': 20
}

response2 = requests.post('http://localhost:8000/satellite/search', json=payload2, timeout=30)
result2 = response2.json()
print(f'Found {result2.get("count", 0)} products')

if result2.get('products'):
    for p in result2['products'][:5]:
        print(f"  - {p['id']} ({p['acquisitionDate'][:10]}, {p['cloudCover']:.1f}% cloud)")
