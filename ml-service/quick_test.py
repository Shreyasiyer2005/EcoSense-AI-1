import requests
r = requests.post('http://localhost:8000/satellite/search', json={
    'latitude': 12.1833,
    'longitude': 75.9276,
    'startDate': '2022-05-05',
    'endDate': '2022-07-04',
    'maxCloudCover': 40,
    'limit': 10
}, timeout=30)
print(f'Gonikoppal: {r.json()["count"]} products')
for p in r.json().get('products', []):
    print(f'  - {p["acquisitionDate"][:10]}: {p["cloudCover"]:.1f}%')
