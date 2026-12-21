import requests

r = requests.post('http://localhost:8000/satellite/search', json={
    'latitude': 12.1833,
    'longitude': 75.9276,
    'startDate': '2022-06-01',
    'endDate': '2022-06-10',
    'maxCloudCover': 50,
    'limit': 20
}, timeout=30)

result = r.json()
print(f'Count: {result["count"]}')
for p in result.get('products', []):
    print(f'{p["acquisitionDate"][:10]}: {p["cloudCover"]:.1f}% - {p["id"][:30]}...')
