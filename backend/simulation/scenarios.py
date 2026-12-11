"""Seeded, reproducible one-click demonstration scenarios (Section 13)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List


SCENARIOS: Dict[str, Dict[str, Any]] = {
    "good_water_quality": {
        "id": "good_water_quality",
        "title": "A. Normal / Reuse → ROUTE_A_REUSE",
        "description": "Valid TDS (310 ppm), calibrated pH (7.4), normal water temp (24.5°C). All rules pass → Reuse authorised.",
        "force_retest_fail": False,
        "record": {
            "record_id": "scenario_A_normal_reuse",
            "values": {
                "tds_ppm": 310.0,
                "water_temp_c": 24.5,
                "ambient_temp_c": 24.8,
                "relative_humidity_pct": 52.0,
                "ph": 7.4,
                "turbidity_ntu": 1.8,
                "flow_lpm": 10.5,
            },
            "water_source": "Scenario A: Normal Cooling Blowdown",
            "provenance": "SYNTHETIC DEMO",
        },
    },
    "ph_out_of_range": {
        "id": "ph_out_of_range",
        "title": "B. pH Out of Range → ROUTE_B_TREAT",
        "description": "Alkaline blowdown (pH 9.1, outside illustrative 6.5–8.5 reuse band) with normal TDS. Gateway blocks direct reuse → Treatment.",
        "force_retest_fail": False,
        "record": {
            "record_id": "scenario_B_ph_out_of_range",
            "values": {
                "tds_ppm": 340.0,
                "water_temp_c": 25.2,
                "ambient_temp_c": 25.0,
                "relative_humidity_pct": 53.0,
                "ph": 9.1,
                "turbidity_ntu": 2.4,
                "flow_lpm": 10.0,
            },
            "water_source": "Scenario B: High-pH Blowdown",
            "provenance": "SYNTHETIC DEMO",
        },
    },
    "moderate_water_quality": {
        "id": "moderate_water_quality",
        "title": "B2. Moderate Quality → ROUTE_B_TREAT",
        "description": "Elevated TDS (680 ppm) & turbidity (9.5 NTU) above direct-reuse limit. Routed to Filtration + RO + Retest.",
        "force_retest_fail": False,
        "record": {
            "record_id": "scenario_moderate_02",
            "values": {
                "tds_ppm": 680.0,
                "water_temp_c": 29.2,
                "ambient_temp_c": 26.1,
                "relative_humidity_pct": 55.0,
                "ph": 7.9,
                "turbidity_ntu": 9.5,
                "flow_lpm": 10.0,
            },
            "water_source": "Scenario B2: Moderate Blowdown",
            "provenance": "SYNTHETIC DEMO",
        },
    },
    "high_tds_concentration": {
        "id": "high_tds_concentration",
        "title": "C. High TDS → ROUTE_C_REJECT",
        "description": "Severe TDS concentration (1580 ppm) and high water temp (39.5°C). Hard rules block reuse → Reject / Isolate.",
        "force_retest_fail": False,
        "record": {
            "record_id": "scenario_C_high_tds",
            "values": {
                "tds_ppm": 1580.0,
                "water_temp_c": 39.5,
                "ambient_temp_c": 28.0,
                "relative_humidity_pct": 48.0,
                "ph": 8.9,
                "turbidity_ntu": 28.0,
                "flow_lpm": 9.8,
            },
            "water_source": "Scenario C: High-TDS Blowdown",
            "provenance": "SYNTHETIC DEMO",
        },
    },
    "sensor_failure": {
        "id": "sensor_failure",
        "title": "D. pH Sensor Failure → HOLD_FOR_VALIDATION",
        "description": "Analog pH probe disconnected/null. Gateway blocks reuse and holds water inside Collection Tank (all outlet valves CLOSED).",
        "force_retest_fail": False,
        "record": {
            "record_id": "scenario_D_ph_sensor_fail",
            "values": {
                "tds_ppm": 325.0,
                "water_temp_c": 25.0,
                "ambient_temp_c": 25.0,
                "relative_humidity_pct": 50.0,
                "ph": None,
                "turbidity_ntu": 2.0,
                "flow_lpm": 10.0,
            },
            "water_source": "Scenario D: Disconnected pH Probe",
            "provenance": "SYNTHETIC DEMO",
        },
    },
    "temp_anomaly": {
        "id": "temp_anomaly",
        "title": "E. Temperature Anomaly → ROUTE_B_TREAT",
        "description": "Elevated water temperature (41.5°C > 35°C reuse limit). Gateway issues thermal warning and routes away from direct reuse.",
        "force_retest_fail": False,
        "record": {
            "record_id": "scenario_E_temp_anomaly",
            "values": {
                "tds_ppm": 350.0,
                "water_temp_c": 41.5,
                "ambient_temp_c": 31.2,
                "relative_humidity_pct": 46.0,
                "ph": 7.5,
                "turbidity_ntu": 2.1,
                "flow_lpm": 10.0,
            },
            "water_source": "Scenario E: Thermal Anomaly",
            "provenance": "SYNTHETIC DEMO",
        },
    },
    "retest_pass": {
        "id": "retest_pass",
        "title": "F1. Post-Treatment Retest → PASS",
        "description": "Moderate blowdown (760 ppm TDS) treated by Filtration + RO → passes mandatory retest → Approved Reuse Tank.",
        "force_retest_fail": False,
        "record": {
            "record_id": "scenario_F1_retest_pass",
            "values": {
                "tds_ppm": 760.0,
                "water_temp_c": 28.5,
                "ambient_temp_c": 25.5,
                "relative_humidity_pct": 53.0,
                "ph": 7.7,
                "turbidity_ntu": 11.0,
                "flow_lpm": 10.2,
            },
            "water_source": "Scenario F1: Treatment → Retest PASS",
            "provenance": "SYNTHETIC DEMO",
        },
    },
    "retest_fail": {
        "id": "retest_fail",
        "title": "F2. Post-Treatment Retest → FAIL",
        "description": "Moderate blowdown (850 ppm TDS) enters treatment, but degraded RO fails mandatory retest → Reject Tank.",
        "force_retest_fail": True,
        "record": {
            "record_id": "scenario_F2_retest_fail",
            "values": {
                "tds_ppm": 850.0,
                "water_temp_c": 30.0,
                "ambient_temp_c": 26.0,
                "relative_humidity_pct": 54.0,
                "ph": 8.0,
                "turbidity_ntu": 12.5,
                "flow_lpm": 10.0,
            },
            "water_source": "Scenario F2: Treatment → Retest FAIL",
            "provenance": "SYNTHETIC DEMO",
        },
    },
    "multiple_sensor_issues": {
        "id": "multiple_sensor_issues",
        "title": "G. Multiple Sensor Issues → HOLD_FOR_VALIDATION",
        "description": "TDS implausible spike (15200 ppm) AND pH probe disconnected. Gateway holds water in Collection Tank and explains all faults.",
        "force_retest_fail": False,
        "record": {
            "record_id": "scenario_G_multi_fault",
            "values": {
                "tds_ppm": 15200.0,
                "water_temp_c": 26.0,
                "ambient_temp_c": 25.2,
                "relative_humidity_pct": 51.0,
                "ph": None,
                "turbidity_ntu": None,
                "flow_lpm": None,
            },
            "water_source": "Scenario G: Multiple Sensor Faults",
            "provenance": "SYNTHETIC DEMO",
        },
    },
}


def list_scenarios() -> List[Dict[str, str]]:
    return [
        {"id": s["id"], "title": s["title"], "description": s["description"]}
        for s in SCENARIOS.values()
    ]


def build_scenario_record(scenario_id: str) -> tuple[Dict[str, Any], bool]:
    if scenario_id not in SCENARIOS:
        raise KeyError(f"Unknown scenario: {scenario_id}")
    spec = SCENARIOS[scenario_id]
    rec = dict(spec["record"])
    rec["timestamp"] = datetime.now(timezone.utc).isoformat()
    rec["imputed_fields"] = []
    return rec, bool(spec.get("force_retest_fail", False))
