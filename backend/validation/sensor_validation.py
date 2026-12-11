"""Sensor-data validation module: range, rate-of-change, stuck-value, missing, stale."""

from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
from typing import Any, Deque, Dict, List, Optional, Tuple

from backend.state import SensorReadingState

PHYSICAL_SENSORS = {"tds_ppm", "water_temp_c", "ambient_temp_c", "relative_humidity_pct"}
PROPOSED_PHYSICAL_SENSORS = {"ph"}
VIRTUAL_SENSORS = {"turbidity_ntu", "flow_lpm"}

SENSOR_META = {
    "tds_ppm": ("TDS (Dissolved Solids)", "ppm"),
    "water_temp_c": ("Water Temperature", "°C"),
    "ambient_temp_c": ("Ambient Temperature (Air)", "°C"),
    "relative_humidity_pct": ("Relative Humidity (Air)", "%"),
    "ph": ("Analog pH Probe (Proposed Physical)", "pH"),
    "turbidity_ntu": ("Turbidity (Virtual)", "NTU"),
    "flow_lpm": ("Blowdown Flow (Virtual)", "L/min"),
}


class SensorValidator:
    def __init__(self) -> None:
        self._history: Dict[str, Deque[float]] = {k: deque(maxlen=25) for k in SENSOR_META}
        self._last_timestamp: Optional[str] = None

    def reset(self) -> None:
        for q in self._history.values():
            q.clear()
        self._last_timestamp = None

    def validate_record(
        self,
        record: Dict[str, Any],
        thresholds_cfg: Dict[str, Any],
        mode: str = "DATASET_SIMULATION",
    ) -> Tuple[Dict[str, SensorReadingState], List[Dict[str, str]]]:
        values: Dict[str, Optional[float]] = record.get("values", {})
        imputed_fields = set(record.get("imputed_fields", []))
        provenance = str(record.get("provenance", "SYNTHETIC DEMO"))
        params_cfg = thresholds_cfg.get("parameters", {})
        stale_timeout = float(thresholds_cfg.get("policy", {}).get("stale_timeout_seconds", 300.0))

        alerts: List[Dict[str, str]] = []
        ts_str = str(record.get("timestamp", ""))
        is_stale = False
        if mode == "ESP32_LIVE" and ts_str:
            try:
                dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                age = (datetime.now(timezone.utc) - dt).total_seconds()
                if age > stale_timeout:
                    is_stale = True
                    alerts.append({
                        "severity": "WARN",
                        "code": "STALE_TIMESTAMP",
                        "message": f"ESP32 reading timestamp is stale ({int(age)}s old > {int(stale_timeout)}s limit).",
                    })
            except Exception:
                pass
        self._last_timestamp = ts_str

        sensors_out: Dict[str, SensorReadingState] = {}

        for key, (disp_name, unit) in SENSOR_META.items():
            raw_val = values.get(key)
            is_physical = key in PHYSICAL_SENSORS
            is_proposed_phys = key in PROPOSED_PHYSICAL_SENSORS
            hw_type = "PHYSICAL" if is_physical else ("PROPOSED_PHYSICAL" if is_proposed_phys else "VIRTUAL")
            p_cfg = params_cfg.get(key, {})
            required = bool(p_cfg.get("required_for_reuse", False))

            if raw_val is None:
                if is_physical or is_proposed_phys:
                    health = "FAILED" if required else "NOT_INSTALLED"
                    note = (
                        "Proposed analog pH probe disconnected or reading missing (never fabricated)."
                        if is_proposed_phys
                        else "Missing reading from physical sensor."
                    )
                    if required:
                        alerts.append({
                            "severity": "CRITICAL",
                            "code": f"MISSING_{key.upper()}",
                            "message": f"Required sensor '{disp_name}' disconnected or missing. Gateway holding water for validation.",
                        })
                else:
                    health = "NOT_INSTALLED"
                    note = "Not installed (virtual/optional sensor not present in data)."
                sensors_out[key] = SensorReadingState(
                    key=key,
                    display_name=disp_name,
                    value=None,
                    unit=unit,
                    provenance="NOT AVAILABLE",
                    health=health,
                    hardware_type=hw_type,
                    installed=False,
                    imputed=False,
                    note=note,
                )
                continue

            val = float(raw_val)
            health = "OK"
            notes: List[str] = []

            if is_stale:
                health = "SUSPECT"
                notes.append("Stale timestamp.")

            # 1. Plausibility range check
            pmin = p_cfg.get("plausible_min")
            pmax = p_cfg.get("plausible_max")
            if (pmin is not None and val < float(pmin)) or (pmax is not None and val > float(pmax)):
                health = "FAILED"
                notes.append(f"Out of plausible range [{pmin}, {pmax}] {unit}.")
                alerts.append({
                    "severity": "CRITICAL",
                    "code": f"RANGE_FAIL_{key.upper()}",
                    "message": f"{disp_name} reading ({val} {unit}) outside plausible range [{pmin}, {pmax}].",
                })

            # 2. Rate-of-change check
            hist = self._history[key]
            max_roc = p_cfg.get("max_rate_of_change_per_step")
            if health == "OK" and max_roc is not None and len(hist) > 0:
                delta = abs(val - hist[-1])
                if delta > float(max_roc):
                    health = "SUSPECT"
                    notes.append(f"Abrupt rate-of-change (Δ={delta:.1f} > {max_roc} {unit}/step).")
                    alerts.append({
                        "severity": "WARN",
                        "code": f"ROC_SUSPECT_{key.upper()}",
                        "message": f"{disp_name} jumped by {delta:.1f} {unit} in one step (suspect sensor spike).",
                    })

            # 3. Stuck-value check
            stuck_win = int(p_cfg.get("stuck_window", 8))
            if health == "OK" and len(hist) >= stuck_win - 1:
                recent = list(hist)[-(stuck_win - 1):]
                if all(abs(x - val) < 1e-6 for x in recent):
                    health = "SUSPECT"
                    notes.append(f"Stuck sensor value repeated for {stuck_win} consecutive steps.")
                    alerts.append({
                        "severity": "WARN",
                        "code": f"STUCK_{key.upper()}",
                        "message": f"{disp_name} appears stuck at {val} {unit} for {stuck_win} consecutive readings.",
                    })

            if key in imputed_fields:
                notes.append("Opt-in imputed value.")
                if health == "OK":
                    health = "SUSPECT"

            hist.append(val)

            sensors_out[key] = SensorReadingState(
                key=key,
                display_name=disp_name,
                value=round(val, 3),
                unit=unit,
                provenance=provenance if is_physical else (f"{provenance} (PROPOSED)" if is_proposed_phys else f"{provenance} (VIRTUAL)"),
                health=health,
                hardware_type=hw_type,
                installed=is_physical,  # Only confirmed owned hardware is marked physically installed
                imputed=(key in imputed_fields),
                note=" ".join(notes) if notes else (
                    "Owned physical sensor"
                    if is_physical
                    else ("Proposed additional physical analog pH sensor (simulated until hardware acquired)" if is_proposed_phys else "Virtual / dataset-supplied parameter")
                ),
            )

        return sensors_out, alerts
