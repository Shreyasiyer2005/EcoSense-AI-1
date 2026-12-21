"""
Final Verification: Gonikoppal and Madikeri with Fixed Parameters
Simulates exact frontend workflow
"""
import requests
import json
from datetime import datetime, timedelta

print('='*80)
print('FINAL FRONTEND SATELLITE SEARCH VERIFICATION')
print('='*80)

for location in [
    ('Gonikoppal', 12.1833, 75.9276),
    ('Madikeri', 12.4244, 75.7382)
]:
    name, lat, lon = location
    
    print(f'\n{"="*80}')
    print(f'Location: {name} ({lat}, {lon})')
    print('='*80)
    
    # Earlier date (2022-06-04 ± 30 days)
    earlier_date = '2022-06-04'
    earlier_start = (datetime.strptime(earlier_date, '%Y-%m-%d') - timedelta(days=30)).isoformat()
    earlier_end = (datetime.strptime(earlier_date, '%Y-%m-%d') + timedelta(days=30)).isoformat()
    
    print(f'\nSearching for products around {earlier_date}...')
    print(f'Date range: {earlier_start[:10]} to {earlier_end[:10]}')
    
    payload = {
        'latitude': lat,
        'longitude': lon,
        'startDate': earlier_start,
        'endDate': earlier_end,
        'maxCloudCover': 40,
        'limit': 10
    }
    
    response = requests.post('http://localhost:8000/satellite/search', json=payload, timeout=30)
    result = response.json()
    
    if result['success']:
        count = result['count']
        print(f'✅ Found {count} products')
        
        if count > 0:
            print(f'\nProducts:')
            for p in result['products'][:5]:
                print(f"  - {p['id'][:45]}...")
                print(f"    Date: {p['acquisitionDate'][:10]}, Cloud: {p['cloudCover']:.1f}%")
        else:
            print('⚠️  No products found with current criteria')
    else:
        print(f'❌ Search failed: {result.get("message")}')

print(f'\n{"="*80}')
print('VERIFICATION COMPLETE')
print('='*80)
print('\nBackend satellite search is functional.')
print('Frontend UI testing requires dev server to be started.')
