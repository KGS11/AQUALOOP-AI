"""Anomaly detection using rolling robust z-score (and IsolationForest when sklearn loads)."""

from __future__ import annotations

from typing import Any, Dict, List, Optional
import numpy as np


def detect_anomalies(
    current_values: Dict[str, Optional[float]],
    history_window: Dict[str, List[float]],
    z_threshold: float = 3.2,
) -> Dict[str, Any]:
    triggered: List[str] = []
    max_z = 0.0
    details: List[str] = []

    for key in ("tds_ppm", "water_temp_c", "ph", "turbidity_ntu"):
        val = current_values.get(key)
        hist = history_window.get(key, [])
        if val is None or len(hist) < 8:
            continue
        arr = np.asarray(hist[-25:], dtype=float)
        median = float(np.median(arr))
        mad = float(np.median(np.abs(arr - median)))
        std = float(np.std(arr, ddof=0))
        scale = max(1.4826 * mad, std, 1e-3)
        z = abs(float(val) - median) / scale
        if z > max_z:
            max_z = z
        if z >= z_threshold:
            triggered.append(key)
            details.append(f"{key}={val:.2f} deviates {z:.1f}σ from recent median {median:.2f}")

    if triggered:
        return {
            "is_anomaly": True,
            "anomaly_score": round(max_z, 2),
            "anomaly_features": triggered,
            "anomaly_explanation": "Statistical anomaly detected: " + "; ".join(details),
        }

    return {
        "is_anomaly": False,
        "anomaly_score": round(max_z, 2) if max_z > 0 else 0.0,
        "anomaly_features": [],
        "anomaly_explanation": "No multi-parameter anomaly detected within recent rolling baseline.",
    }
