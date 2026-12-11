"""Heuristic column mapper and mapping preset persistence."""

from __future__ import annotations

from pathlib import Path
from typing import Dict, List, Optional
import json
import re

from backend.config_loader import PRESETS_DIR

STANDARD_FIELDS = [
    "timestamp",
    "tds_ppm",
    "water_temp_c",
    "ambient_temp_c",
    "relative_humidity_pct",
    "ph",
    "turbidity_ntu",
    "flow_lpm",
    "water_source",
]

HEURISTICS: Dict[str, List[str]] = {
    "timestamp": ["timestamp", "time", "datetime", "date_time", "date", "recorded_at"],
    "tds_ppm": ["tds_ppm", "tds", "total_dissolved_solids", "dissolved_solids", "ppm"],
    "water_temp_c": ["water_temp_c", "water_temp", "water_temperature", "w_temp", "temp_water", "temperature_c", "temp_c"],
    "ambient_temp_c": ["ambient_temp_c", "ambient_temp", "air_temp", "room_temp", "dht_temp"],
    "relative_humidity_pct": ["relative_humidity_pct", "relative_humidity", "humidity", "rh", "rh_pct", "dht_humidity"],
    "ph": ["ph", "ph_value", "water_ph"],
    "turbidity_ntu": ["turbidity_ntu", "turbidity", "ntu"],
    "flow_lpm": ["flow_lpm", "flow_rate", "flow", "lpm", "blowdown_flow"],
    "water_source": ["water_source", "source", "stream", "location", "sample_source"],
}


def _norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(name).strip().lower()).strip("_")


def suggest_mapping(columns: List[str]) -> Dict[str, Optional[str]]:
    norm_map = {_norm(c): c for c in columns}
    used = set()
    result: Dict[str, Optional[str]] = {f: None for f in STANDARD_FIELDS}

    # Exact normalized match first
    for field, patterns in HEURISTICS.items():
        for p in patterns:
            if p in norm_map and norm_map[p] not in used:
                result[field] = norm_map[p]
                used.add(norm_map[p])
                break

    # Substring fallback
    for field, patterns in HEURISTICS.items():
        if result[field] is not None:
            continue
        for p in patterns:
            for ncol, orig in norm_map.items():
                if orig not in used and p in ncol:
                    result[field] = orig
                    used.add(orig)
                    break
            if result[field] is not None:
                break

    return result


def list_presets() -> List[Dict[str, object]]:
    PRESETS_DIR.mkdir(parents=True, exist_ok=True)
    presets = []
    for p in sorted(PRESETS_DIR.glob("*.json")):
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            presets.append({"id": p.stem, "name": data.get("name", p.stem), "mapping": data.get("mapping", {})})
        except Exception:
            continue
    return presets


def save_preset(name: str, mapping: Dict[str, Optional[str]]) -> Dict[str, object]:
    PRESETS_DIR.mkdir(parents=True, exist_ok=True)
    safe_id = re.sub(r"[^a-z0-9_-]+", "_", name.strip().lower()).strip("_") or "custom_preset"
    path: Path = PRESETS_DIR / f"{safe_id}.json"
    payload = {"name": name.strip() or safe_id, "mapping": mapping}
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return {"id": safe_id, **payload}
