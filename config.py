"""Basic configuration for the AquaLoop AI project."""

import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
MODELS_DIR = BASE_DIR / "models"
ASSETS_DIR = BASE_DIR / "assets"
DATABASE_DIR = BASE_DIR / "database"
DATABASE_PATH = Path(os.getenv("AQUALOOP_DB_PATH", str(DATABASE_DIR / "aqualoop.db")))

APP_NAME = "AquaLoop AI"
APP_SUBTITLE = "Adaptive Water Recovery Intelligence for Data Centre Cooling Systems"
DEBUG = os.getenv("AQUALOOP_DEBUG", "false").lower() == "true"
