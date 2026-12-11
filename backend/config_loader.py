"""YAML configuration loader/saver for AquaLoop AI."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict
import copy
import yaml

PROJECT_ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = PROJECT_ROOT / "config"
DATA_DIR = PROJECT_ROOT / "data"
UPLOADS_DIR = DATA_DIR / "uploads"
SAMPLE_DIR = DATA_DIR / "sample"
PRESETS_DIR = CONFIG_DIR / "mapping_presets"
DB_PATH = DATA_DIR / "aqualoop.db"

THRESHOLDS_PATH = CONFIG_DIR / "thresholds.yaml"
SYSTEM_PATH = CONFIG_DIR / "system.yaml"


def load_yaml(path: Path) -> Dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def save_yaml(path: Path, data: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        yaml.safe_dump(data, f, sort_keys=False, allow_unicode=True)


def load_thresholds() -> Dict[str, Any]:
    return load_yaml(THRESHOLDS_PATH)


def save_thresholds(data: Dict[str, Any]) -> Dict[str, Any]:
    # Enforce illustrative disclaimer metadata so thresholds are never presented as standards
    out = copy.deepcopy(data)
    meta = out.setdefault("metadata", {})
    meta["label"] = "ILLUSTRATIVE DEMO THRESHOLDS — NOT AN INDUSTRY STANDARD"
    save_yaml(THRESHOLDS_PATH, out)
    return out


def load_system_config() -> Dict[str, Any]:
    return load_yaml(SYSTEM_PATH)


def save_system_config(data: Dict[str, Any]) -> Dict[str, Any]:
    save_yaml(SYSTEM_PATH, data)
    return data
