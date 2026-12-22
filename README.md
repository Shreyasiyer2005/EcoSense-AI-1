# EcoSense AI

**Intelligent Ecosystem Monitoring Dashboard** built on free Sentinel-2 satellite imagery.

**Live demo:** https://ecosenseai-project.github.io/EcoSense-AI-1/
*(The backend runs on a free plan. The first load can take about a minute while the services wake up.)*

---

## What it does

EcoSense AI lets anyone pick **any place in the world** and see how its vegetation and land have changed since 2022, with no GIS software and no paid data.

- **Explore (3D globe):** Cesium globe with terrain, 3D buildings, an NDVI layer and a land-cover layer. One layer is shown at a time, with the values for the selected area in the legend.
- **Analyze:** pick a place and two date ranges, then get
  - side-by-side satellite images
  - NDVI (vegetation health) for both dates
  - change detection map (loss and gain areas, total hectares)
  - spectral land-cover classification
  - environmental impact and vegetation summaries
  - graphs: yearly NDVI trend, land-cover share, weather
- **AI Assistant:** answers questions about the results currently on screen.
- **Installable app:** works on phones and can be added to the home screen (PWA).

## Honest notes about the methods

- **Land cover is a rule-based spectral classification (NDVI, NDWI, NDBI and thresholds). It is not a trained machine-learning model.**
- **Drought and fire risk is a rule-based indicator, not a prediction.**
- When data is missing, the app shows **"Insufficient Data"** instead of inventing numbers.
- Sentinel-2 is 10 m resolution, so single trees or small buildings cannot be detected. Clouds can hide the ground, and different seasons change NDVI.

## Data sources (all free)

- **Sentinel-2 L2A** imagery through the Microsoft Planetary Computer (STAC and Data API)
- **Open-Meteo** for weather and climate data
- **OpenStreetMap** for place search and 3D buildings
- **Cesium ion** for terrain and base imagery

## Tech stack

| Part | Technology |
|---|---|
| Frontend | React, Vite, TypeScript, Tailwind CSS, Cesium, Leaflet, Three.js |
| Backend | Node.js, Express, TypeScript |
| ML / analysis service | Python, FastAPI, Rasterio, NumPy, SciPy |
| Hosting | GitHub Pages (website), Render free plan (backend and ML) |

## Architecture

```
Browser (React app)
   |-- Backend (Node/Express)  : places, assistant, health
   |-- ML service (FastAPI)    : NDVI, change detection, land cover, trends, weather
                                   |-- Microsoft Planetary Computer (Sentinel-2)
                                   |-- Open-Meteo
```

## Run it on your laptop

You need Node.js 18+ and Python 3.10+. Use three terminals.

```bash
# 1) ML service (port 8011)
cd ml-service
python -m venv venv
venv\Scripts\activate          # Windows
pip install -r requirements.txt
python main.py

# 2) Backend (port 5001)
cd backend
npm install
npm run dev

# 3) Frontend (port 3012)
cd frontend
npm install
npm run dev
```

Open http://localhost:3012/EcoSense-AI-1/

Optional: copy `frontend/.env.example` to `frontend/.env` and add your own Cesium ion token (free) for the 3D terrain. Never commit `.env` files.

## Deployment

- Website: GitHub Pages, built by `.github/workflows/deploy.yml`
- Backend and ML service: Render, described in `render.yaml`
- Keys and addresses are stored as GitHub secrets and Render settings, not in the code.

## Limitations and future work

- Free hosting sleeps after inactivity, so the first request is slow.
- Land cover is rule-based. A trained model (for example U-Net) needs labelled data.
- Only two dates are compared at a time. Longer time series are a future addition.
- No user accounts or saved reports yet.

## License

MIT
