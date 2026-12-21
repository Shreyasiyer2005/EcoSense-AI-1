"""
Final test: Both Madikeri and Gonikoppal with 30% cloud cover
Simulates exact frontend workflow
"""
import requests
import json
from datetime import datetime, timedelta

def test_location(name, lat, lon):
    print(f'\n{"="*80}')
    print(f'TESTING: {name}')
    print('='*80)
    
    # Earlier date search (30 days before and after 2022-06-04)
    earlier_date = '2022-06-04'
    earlier_start = (datetime.strptime(earlier_date, '%Y-%m-%d') - timedelta(days=30)).isoformat()
    earlier_end = (datetime.strptime(earlier_date, '%Y-%m-%d') + timedelta(days=30)).isoformat()
    
    # Later date search (30 days before and after today, but use a fixed date for consistency)
    later_date = '2024-12-01'  
    later_start = (datetime.strptime(later_date, '%Y-%m-%d') - timedelta(days=30)).isoformat()
    later_end = (datetime.strptime(later_date, '%Y-%m-%d') + timedelta(days=30)).isoformat()
    
    print(f'\n1. Searching for earlier products (around {earlier_date})...')
    print(f'   Window: {earlier_start[:10]} to {earlier_end[:10]}')
    
    earlier_response = requests.post('http://localhost:8000/satellite/search', json={
        'latitude': lat,
        'longitude': lon,
        'startDate': earlier_start,
        'endDate': earlier_end,
        'maxCloudCover': 30,
        'limit': 10
    }, timeout=30)
    
    earlier_result = earlier_response.json()
    print(f'   Result: {earlier_result["count"]} products found')
    
    if earlier_result.get('products'):
        for p in earlier_result['products'][:3]:
            print(f'     - {p["id"][:30]}... ({p["acquisitionDate"][:10]}, {p["cloudCover"]:.1f}% cloud)')
    
    print(f'\n2. Searching for later products (around {later_date})...')
    print(f'   Window: {later_start[:10]} to {later_end[:10]}')
    
    later_response = requests.post('http://localhost:8000/satellite/search', json={
        'latitude': lat,
        'longitude': lon,
        'startDate': later_start,
        'endDate': later_end,
        'maxCloudCover': 30,
        'limit': 10
    }, timeout=30)
    
    later_result = later_response.json()
    print(f'   Result: {later_result["count"]} products found')
    
    if later_result.get('products'):
        for p in later_result['products'][:3]:
            print(f'     - {p["id"][:30]}... ({p["acquisitionDate"][:10]}, {p["cloudCover"]:.1f}% cloud)')
    
    # Check if we have enough products
    earlier_count = earlier_result.get('count', 0)
    later_count = later_result.get('count', 0)
    
    if earlier_count > 0 and later_count > 0:
        print(f'\n✅ {name}: PASS - Sufficient products for analysis')
        return True
    else:
        print(f'\n❌ {name}: FAIL - Insufficient products (earlier: {earlier_count}, later: {later_count})')
        return False

# Test both locations
print('='*80)
print('FRONTEND WORKFLOW SIMULATION - 30% CLOUD COVER')
print('='*80)

madikeri_pass = test_location('Madikeri', 12.4244, 75.7382)
gonikoppal_pass = test_location('Gonikoppal', 12.1833, 75.9276)

print(f'\n{"="*80}')
print('SUMMARY')
print('='*80)
print(f'Madikeri: {"✅ PASS" if madikeri_pass else "❌ FAIL"}')
print(f'Gonikoppal: {"✅ PASS" if gonikoppal_pass else "❌ FAIL"}')
print('='*80)
