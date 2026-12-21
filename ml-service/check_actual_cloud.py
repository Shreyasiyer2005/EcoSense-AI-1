import requests

# Check what products exist with 100% cloud tolerance
response = requests.post('http://localhost:8000/satellite/search', json={
    'latitude': 12.4244,
    'longitude': 75.7382,
    'startDate': '2022-05-05',
    'endDate': '2022-07-04',
    'maxCloudCover': 100,  # Accept everything
    'limit': 20
}, timeout=30)

result = response.json()
print(f'Madikeri May-July 2022: {result["count"]} total products')
print('\nCloud cover distribution:')
for p in result.get('products', []):
    print(f'  {p["acquisitionDate"][:10]}: {p["cloudCover"]:.1f}% cloud')
