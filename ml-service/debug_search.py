"""Debug: Why is Gonikoppal June 5 (11.7% cloud) not appearing?"""
import requests

# Test 1: Narrow window that should definitely include June 5
print('Test 1: June 1-10, 20% cloud')
r1 = requests.post('http://localhost:8000/satellite/search', json={
    'latitude': 12.1833,
    'longitude': 75.9276,
    'startDate': '2022-06-01',
    'endDate': '2022-06-10',
    'maxCloudCover': 20,
    'limit': 20
}, timeout=30)
print(f'  Count: {r1.json()["count"]}')

# Test 2: Exact frontend window
print('\nTest 2: May 5 - July 4, 40% cloud')
r2 = requests.post('http://localhost:8000/satellite/search', json={
    'latitude': 12.1833,
    'longitude': 75.9276,
    'startDate': '2022-05-05T00:00:00',
    'endDate': '2022-07-04T00:00:00',
    'maxCloudCover': 40,
    'limit': 20
}, timeout=30)
print(f'  Count: {r2.json()["count"]}')

# Test 3: Same but with simple dates
print('\nTest 3: May 5 - July 4 (simple), 40% cloud')
r3 = requests.post('http://localhost:8000/satellite/search', json={
    'latitude': 12.1833,
    'longitude': 75.9276,
    'startDate': '2022-05-05',
    'endDate': '2022-07-04',
    'maxCloudCover': 40,
    'limit': 20
}, timeout=30)
print(f'  Count: {r3.json()["count"]}')

for p in r3.json().get('products', []):
    print(f'    - {p["acquisitionDate"][:10]}: {p["cloudCover"]:.1f}%')
