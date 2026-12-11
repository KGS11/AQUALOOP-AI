"""Documented, seeded synthetic demo dataset generator (labelled SYNTHETIC DEMO)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List
import numpy as np
import pandas as pd

from backend.config_loader import SAMPLE_DIR
from backend.sources.dataset_replay import DatasetReplaySource


SYNTHETIC_CSV_PATH = SAMPLE_DIR / "synthetic_demo.csv"


def generate_synthetic_demo_csv(path: Path = SYNTHETIC_CSV_PATH, seed: int = 42) -> Path:
    """
    Generate a reproducible 96-step synthetic data-centre cooling blowdown dataset
    containing 5 labelled operating regimes:
      1. Good quality (rows 0-24) -> REUSE (GREEN)
      2. Rising / moderate TDS (rows 25-49) -> TREAT & RETEST (AMBER)
      3. High TDS exceedance (rows 50-69) -> REJECT / ISOLATE (RED)
      4. Sensor failure / missing / spike (rows 70-81) -> Alert, NEVER GREEN
      5. Recovery to good quality (rows 82-95) -> REUSE (GREEN)
    """
    rng = np.random.default_rng(seed)
    start = datetime(2026, 12, 11, 8, 0, 0, tzinfo=timezone.utc)
    rows: List[Dict[str, Any]] = []

    for i in range(96):
        ts = (start + timedelta(minutes=i * 5)).isoformat()
        ambient = round(float(25.0 + 1.5 * np.sin(i / 12.0) + rng.normal(0, 0.3)), 2)
        humidity = round(float(np.clip(52.0 + 5.0 * np.cos(i / 15.0) + rng.normal(0, 1.0), 30, 85)), 1)
        flow = round(float(np.clip(10.0 + rng.normal(0, 0.4), 8.0, 12.5)), 2)

        if i < 25:
            # Segment 1: Good quality
            tds = round(float(300.0 + 2.0 * i + rng.normal(0, 8.0)), 1)
            wtemp = round(float(24.5 + rng.normal(0, 0.5)), 2)
            ph = round(float(7.4 + rng.normal(0, 0.1)), 2)
            turb = round(float(max(0.5, 2.0 + rng.normal(0, 0.3))), 2)
            segment = "GOOD_QUALITY"
        elif i < 50:
            # Segment 2: Moderate / rising TDS -> Treat & Retest
            step = i - 25
            tds = round(float(475.0 + 14.0 * step + rng.normal(0, 12.0)), 1)
            wtemp = round(float(28.0 + 0.15 * step + rng.normal(0, 0.5)), 2)
            ph = round(float(7.8 + 0.02 * step + rng.normal(0, 0.1)), 2)
            turb = round(float(max(1.0, 6.5 + 0.2 * step + rng.normal(0, 0.6))), 2)
            segment = "MODERATE_QUALITY"
        elif i < 70:
            # Segment 3: High TDS exceedance -> Reject / Isolate
            step = i - 50
            tds = round(float(1280.0 + 18.0 * step + rng.normal(0, 20.0)), 1)
            wtemp = round(float(36.0 + 0.2 * step + rng.normal(0, 0.6)), 2)
            ph = round(float(8.9 + rng.normal(0, 0.15)), 2)
            turb = round(float(max(2.0, 28.0 + rng.normal(0, 2.0))), 2)
            segment = "HIGH_TDS_EXCEEDANCE"
        elif i < 82:
            # Segment 4: Sensor failures (missing values, implausible spike, stuck value)
            segment = "SENSOR_FAILURE"
            if i in (70, 71, 72):
                tds = None
                wtemp = round(float(26.0 + rng.normal(0, 0.4)), 2)
            elif i in (73, 74):
                tds = 14850.0  # Implausible spike (> 10000 ppm)
                wtemp = 26.5
            else:
                # Stuck value
                tds = 333.3
                wtemp = 25.0
            ph = round(float(7.5 + rng.normal(0, 0.1)), 2)
            turb = round(float(max(0.5, 2.5 + rng.normal(0, 0.4))), 2)
        else:
            # Segment 5: Recovery to good quality
            step = i - 82
            tds = round(float(340.0 - 3.0 * step + rng.normal(0, 6.0)), 1)
            wtemp = round(float(24.8 + rng.normal(0, 0.4)), 2)
            ph = round(float(7.35 + rng.normal(0, 0.08)), 2)
            turb = round(float(max(0.5, 1.8 + rng.normal(0, 0.25))), 2)
            segment = "RECOVERY_GOOD"

        rows.append({
            "timestamp": ts,
            "tds_ppm": tds,
            "water_temp_c": wtemp,
            "ambient_temp_c": ambient,
            "relative_humidity_pct": humidity,
            "ph": ph,
            "turbidity_ntu": turb,
            "flow_lpm": flow,
            "water_source": f"Cooling Tower Blowdown ({segment})",
        })

    path.parent.mkdir(parents=True, exist_ok=True)
    pd.DataFrame(rows).to_csv(path, index=False)
    return path


class SyntheticSource(DatasetReplaySource):
    """Auto-generated synthetic demo data source, clearly labelled SYNTHETIC DEMO."""

    def __init__(self, thresholds_cfg: Dict[str, Any], seed: int = 42) -> None:
        if not SYNTHETIC_CSV_PATH.exists():
            generate_synthetic_demo_csv(SYNTHETIC_CSV_PATH, seed=seed)
        df = pd.read_csv(SYNTHETIC_CSV_PATH)
        mapping = {
            "timestamp": "timestamp",
            "tds_ppm": "tds_ppm",
            "water_temp_c": "water_temp_c",
            "ambient_temp_c": "ambient_temp_c",
            "relative_humidity_pct": "relative_humidity_pct",
            "ph": "ph",
            "turbidity_ntu": "turbidity_ntu",
            "flow_lpm": "flow_lpm",
            "water_source": "water_source",
        }
        from backend.dataset.validator import validate_and_prepare

        records, report = validate_and_prepare(
            df=df,
            mapping=mapping,
            thresholds_cfg=thresholds_cfg,
            provenance="SYNTHETIC DEMO",
            impute_missing=False,
        )
        super().__init__(
            records=records,
            dataset_name="synthetic_demo.csv",
            provenance="SYNTHETIC DEMO",
            validation_report=report,
        )
        self.name = "synthetic_demo"
