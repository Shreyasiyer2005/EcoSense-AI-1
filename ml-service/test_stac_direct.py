"""Test STAC API directly bypassing our service"""
import httpx
import asyncio
import planetary_computer as pc

async def test_direct():
    # Gonikoppal
    lat = 12.1833
    lon = 75.9276
    
    bbox = [lon - 0.05, lat - 0.05, lon + 0.05, lat + 0.05]
    
    search_params = {
        "collections": ["sentinel-2-l2a"],
        "bbox": bbox,
        "datetime": "2022-05-05T00:00:00Z/2022-07-04T23:59:59Z",
        "limit": 20
    }
    
    print(f'Testing STAC API directly for Gonikoppal')
    print(f'BBox: {bbox}')
    print(f'Datetime: 2022-05-05 to 2022-07-04')
    print()
    
    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.post(
            "https://planetarycomputer.microsoft.com/api/stac/v1/search",
            json=search_params
        )
        
        print(f'Status: {response.status_code}')
        
        if response.status_code == 200:
            data = response.json()
            features = data.get('features', [])
            print(f'Features found: {len(features)}')
            
            for f in features[:5]:
                props = f.get('properties', {})
                print(f"  - {f['id']}")
                print(f"    Date: {props.get('datetime')[:10]}")
                print(f"    Cloud: {props.get('eo:cloud_cover', 100):.1f}%")
        else:
            print(f'Error: {response.text}')

asyncio.run(test_direct())
