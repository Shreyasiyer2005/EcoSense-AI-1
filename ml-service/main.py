"""
EcoSense AI ML Service - start file.

Run with:   python main.py
The real application lives in app/main.py (it has ALL routes: satellite search,
RGB images, NDVI comparison, land cover, weather ...). This file only starts it.
Port: set PORT in ml-service/.env (default 8001).
"""
import os
import sys

from dotenv import load_dotenv

load_dotenv()
sys.path.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), "app"))

# Re-export so "uvicorn main:app" also works
from app.main import app  # noqa: E402,F401

if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", 8011))
    print(f"Starting EcoSense AI ML Service on port {port}")
    uvicorn.run("app.main:app", host="0.0.0.0", port=port, reload=(os.getenv("ENVIRONMENT") != "production"), log_level="info")
