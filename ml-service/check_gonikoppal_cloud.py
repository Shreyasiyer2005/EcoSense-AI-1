import requests

response = requests.post('http://localhost:8000/satellite/search', json={
    'latitude': 12.1833,
    'longitude': 75.9276,
    'startDate': '2022-05-05',
    'endDate': '2022-07-04',
    'maxCloudCover': 100,
    'limit': 20
}, timeout=30)

result = response.json()
print(f'Gonikoppal May-July 2022: {result["count"]} total products')
print('\nCloud cover distribution:')
for p in result.get('products', []):
    print(f'  {p["acquisitionDate"][:10]}: {p["cloudCover"]:.1f}% cloud - {p["id"][:35]}...')
