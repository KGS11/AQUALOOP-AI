"""Comprehensive unit & API tests for AquaLoop AI acceptance criteria."""

from __future__ import annotations

import io
from fastapi.testclient import TestClient

from backend.config_loader import load_system_config, load_thresholds
from backend.decision.engine import make_decision
from backend.main import app
from backend.simulation.interlocks import PRIMARY_ROUTE_VALVES, RETEST_OUTLET_VALVES, apply_valve_interlocks, default_valves
from backend.simulation.mass_balance import init_tanks, step_mass_balance
from backend.simulation.treatment import run_treatment_step
from backend.state import AIAnalysisState, SensorReadingState, TreatmentState


def _sensor(key: str, val, health: str = "OK", hw: str = "PHYSICAL") -> SensorReadingState:
    return SensorReadingState(
        key=key,
        display_name=key,
        value=val,
        unit="",
        provenance="SYNTHETIC DEMO" if val is not None else "NOT AVAILABLE",
        health=health,
        hardware_type=hw,
        installed=(hw == "PHYSICAL" and val is not None),
    )


def test_ml_cannot_override_hard_safety_rules():
    cfg = load_thresholds()
    # High TDS violates hard rule -> RED
    sensors = {
        "tds_ppm": _sensor("tds_ppm", 1600.0, "OK"),
        "water_temp_c": _sensor("water_temp_c", 25.0, "OK"),
        "ph": _sensor("ph", 7.4, "OK", hw="PROPOSED_PHYSICAL"),
    }
    # Even if ML optimistically predicts very low next-step TDS, hard rule MUST win
    ai = AIAnalysisState(
        prediction_status="READY",
        predicted_tds_next=150.0,
        trend_slope_tds_per_step=-50.0,
        is_anomaly=False,
    )
    decision = make_decision(sensors, ai, cfg)
    assert decision.hard_rule_outcome == "RED"
    assert decision.outcome == "RED"
    assert decision.decision_code == "ROUTE_C_REJECT"
    assert decision.route == "REJECT"


def test_missing_or_failed_required_sensor_never_green():
    cfg = load_thresholds()
    ai = AIAnalysisState(prediction_status="INSUFFICIENT_DATA")

    # Missing required TDS -> HOLD_FOR_VALIDATION
    s_missing = {
        "tds_ppm": _sensor("tds_ppm", None, "FAILED"),
        "water_temp_c": _sensor("water_temp_c", 24.0, "OK"),
        "ph": _sensor("ph", 7.4, "OK", hw="PROPOSED_PHYSICAL"),
    }
    d1 = make_decision(s_missing, ai, cfg)
    assert d1.outcome == "HOLD"
    assert d1.decision_code == "HOLD_FOR_VALIDATION"

    # Failed required TDS (implausible spike) -> HOLD_FOR_VALIDATION
    s_failed = {
        "tds_ppm": _sensor("tds_ppm", 15000.0, "FAILED"),
        "water_temp_c": _sensor("water_temp_c", 24.0, "OK"),
        "ph": _sensor("ph", 7.4, "OK", hw="PROPOSED_PHYSICAL"),
    }
    d2 = make_decision(s_failed, ai, cfg)
    assert d2.outcome == "HOLD"
    assert d2.decision_code == "HOLD_FOR_VALIDATION"

    # Uncalibrated pH -> HOLD_FOR_VALIDATION (never GREEN)
    s_ok = {
        "tds_ppm": _sensor("tds_ppm", 310.0, "OK"),
        "water_temp_c": _sensor("water_temp_c", 24.0, "OK"),
        "ph": _sensor("ph", 7.4, "OK", hw="PROPOSED_PHYSICAL"),
    }
    d3 = make_decision(s_ok, ai, cfg, ph_calibrated=False)
    assert d3.outcome == "HOLD"
    assert d3.decision_code == "HOLD_FOR_VALIDATION"


def test_valve_interlocks_mutual_exclusion_and_overflow():
    sys_cfg = load_system_config()
    tanks = init_tanks(sys_cfg)
    valves = default_valves()

    for route in ("REUSE", "TREAT", "REJECT", "UNKNOWN_ROUTE"):
        valves, _ = apply_valve_interlocks(valves, route, "NONE", tanks, physical_relay_enabled=False)
        open_primary = [v for v in PRIMARY_ROUTE_VALVES if valves[v].state == "OPEN"]
        assert len(open_primary) <= 1
        assert all(not valves[v].physical_relay_enabled for v in valves)

    # Retest mutual exclusion
    valves, _ = apply_valve_interlocks(valves, "TREAT", "PASS", tanks)
    open_retest = [v for v in RETEST_OUTLET_VALVES if valves[v].state == "OPEN"]
    assert open_retest == ["retest_pass_valve"]

    # Overflow protection on reuse tank blocks reuse_valve
    tanks["reuse_tank"].level_pct = 95.0
    valves, events = apply_valve_interlocks(valves, "REUSE", "NONE", tanks)
    assert valves["reuse_valve"].state == "CLOSED"
    assert valves["reject_valve"].state == "OPEN"
    assert any(e.event == "OVERFLOW_PROTECTION" for e in events)


def test_filtration_vs_ro_and_retest():
    sys_cfg = load_system_config()
    th_cfg = load_thresholds()
    sensors = {
        "tds_ppm": _sensor("tds_ppm", 700.0, "OK"),
        "water_temp_c": _sensor("water_temp_c", 27.0, "OK"),
        "ph": _sensor("ph", 7.4, "OK", hw="PROPOSED_PHYSICAL"),
        "turbidity_ntu": _sensor("turbidity_ntu", 10.0, "OK", hw="VIRTUAL"),
    }
    tr, approved_l, rejected_l, conc_l = run_treatment_step(
        TreatmentState(), "TREAT", sensors, sys_cfg, th_cfg, inflow_l=10.0
    )
    # Scientific rule: particle filtration does NOT remove dissolved salts
    assert tr.post_filtration_tds_ppm == 700.0
    assert tr.post_filtration_turbidity_ntu < 10.0
    # RO removes TDS and splits permeate vs concentrate
    assert tr.post_ro_tds_ppm is not None and tr.post_ro_tds_ppm < 300.0
    assert tr.retest_result == "PASS"
    assert approved_l > 0 and conc_l > 0 and rejected_l == 0.0


def test_mass_balance_consistency_and_missing_flow():
    sys_cfg = load_system_config()
    tanks = init_tanks(sys_cfg)
    valves, _ = apply_valve_interlocks(default_valves(), "REUSE", "NONE", tanks)
    new_tanks, streams, mb, _ = step_mass_balance(
        tanks=tanks,
        valves=valves,
        measured_flow_lpm=None,  # Missing flow -> simulated baseline flagged
        approved_retest_l=0.0,
        rejected_retest_l=0.0,
        ro_concentrate_l=0.0,
        system_cfg=sys_cfg,
    )
    assert mb.balanced is True
    assert abs(mb.residual_l) <= mb.tolerance_l
    assert streams.flow_provenance == "SIMULATED"
    assert len(mb.missing_inputs) >= 1
    assert new_tanks["reuse_tank"].volume_l > tanks["reuse_tank"].volume_l


def test_api_scenarios_dataset_upload_replay_and_mode_b():
    with TestClient(app) as client:
        # Ensure pH is calibrated at start
        client.post("/api/calibration/ph", json={"buffers": ["pH 4.01", "pH 7.00", "pH 10.01"], "temp_compensation_enabled": True})

        # 1. All 7 Interactive Scenarios (A-G)
        r_a = client.post("/api/scenarios/good_water_quality").json()
        assert r_a["decision"]["decision_code"] == "ROUTE_A_REUSE"
        assert r_a["valves"]["reuse_valve"]["state"] == "OPEN"
        assert r_a["gateway"]["collection_tank_held"] is False

        r_b = client.post("/api/scenarios/ph_out_of_range").json()
        assert r_b["decision"]["decision_code"] == "ROUTE_B_TREAT"
        assert r_b["valves"]["treat_valve"]["state"] == "OPEN"

        r_c = client.post("/api/scenarios/high_tds_concentration").json()
        assert r_c["decision"]["decision_code"] == "ROUTE_C_REJECT"
        assert r_c["valves"]["reject_valve"]["state"] == "OPEN"
        assert r_c["treatment"]["retest_result"] == "NONE"

        r_d = client.post("/api/scenarios/sensor_failure").json()
        assert r_d["decision"]["decision_code"] == "HOLD_FOR_VALIDATION"
        assert r_d["sensors"]["ph"]["value"] is None
        assert r_d["gateway"]["collection_tank_held"] is True
        assert r_d["valves"]["reuse_valve"]["state"] == "CLOSED"
        assert r_d["valves"]["treat_valve"]["state"] == "CLOSED"
        assert r_d["valves"]["reject_valve"]["state"] == "CLOSED"

        r_e = client.post("/api/scenarios/temp_anomaly").json()
        assert r_e["decision"]["decision_code"] == "ROUTE_B_TREAT"

        r_f1 = client.post("/api/scenarios/retest_pass").json()
        assert r_f1["treatment"]["retest_result"] == "PASS"
        assert r_f1["valves"]["retest_pass_valve"]["state"] == "OPEN"

        r_f2 = client.post("/api/scenarios/retest_fail").json()
        assert r_f2["treatment"]["retest_result"] == "FAIL"
        assert r_f2["valves"]["retest_reject_valve"]["state"] == "OPEN"

        r_g = client.post("/api/scenarios/multiple_sensor_issues").json()
        assert r_g["decision"]["decision_code"] == "HOLD_FOR_VALIDATION"
        assert r_g["valves"]["reuse_valve"]["state"] == "CLOSED"
        assert r_g["valves"]["treat_valve"]["state"] == "CLOSED"
        assert r_g["valves"]["reject_valve"]["state"] == "CLOSED"

        # Test pH calibration invalidation -> HOLD_FOR_VALIDATION, then recalibrate -> AUTHORISED
        r_uncal = client.post("/api/calibration/ph/invalidate").json()
        assert r_uncal["decision"]["decision_code"] == "HOLD_FOR_VALIDATION"
        client.post("/api/calibration/ph", json={"buffers": ["pH 4.01", "pH 7.00", "pH 10.01"], "temp_compensation_enabled": True})

        # 2. CSV Upload WITH pH column + missing optional turbidity/flow
        csv_content = (
            "timestamp,tds_ppm,water_temp_c,ph,ambient_temp_c,relative_humidity_pct\n"
            "2026-12-11T09:00:00,320.0,24.2,7.4,25.0,51.0\n"
            "2026-12-11T09:05:00,640.0,29.0,7.8,25.5,52.0\n"
            "2026-12-11T09:10:00,1450.0,39.0,8.9,26.0,50.0\n"
        ).encode("utf-8")
        up = client.post(
            "/api/dataset/upload",
            files={"file": ("test_with_ph.csv", io.BytesIO(csv_content), "text/csv")},
        ).json()
        assert up["inspection"]["row_count"] == 3
        assert up["suggested_mapping"]["ph"] == "ph"
        assert up["suggested_mapping"]["turbidity_ntu"] is None

        applied = client.post(
            "/api/dataset/apply-mapping",
            json={"upload_id": up["upload_id"], "mapping": up["suggested_mapping"], "impute_missing": False},
        ).json()
        assert "turbidity_ntu" in applied["validation_report"]["missing_parameters"]
        assert applied["state"]["active_source"] == "HISTORICAL DATASET"
        assert applied["state"]["sensors"]["ph"]["value"] == 7.4
        assert applied["state"]["sensors"]["turbidity_ntu"]["value"] is None

        # Replay controls: next, prev, seek
        s_next = client.post("/api/replay/next").json()
        assert s_next["decision"]["decision_code"] == "ROUTE_B_TREAT"
        s_prev = client.post("/api/replay/prev").json()
        assert s_prev["decision"]["decision_code"] == "ROUTE_A_REUSE"
        s_seek = client.post("/api/replay/seek", json={"index": 2}).json()
        assert s_seek["decision"]["decision_code"] == "ROUTE_C_REJECT"

        # 3. Mode B ESP32 live ingest WITH analog pH & voltage (relays stay DISABLED)
        ing = client.post(
            "/api/ingest",
            json={"device_id": "esp32-test", "tds_ppm": 310.0, "water_temp_c": 24.0, "ph": 7.3, "ph_voltage_v": 1.60, "ambient_temp_c": 25.0, "relative_humidity_pct": 50.0},
        ).json()
        assert ing["accepted"] is True
        assert ing["decision"] == "GREEN"
        assert ing["physical_relay_control_enabled"] is False

        # 4. Single shared state vs SQLite decision log consistency + CSV export
        state_now = client.get("/api/state").json()
        logs = client.get("/api/logs?limit=1").json()["logs"]
        assert len(logs) == 1
        assert logs[0]["record_id"] == state_now["record_id"]
        assert logs[0]["decision"] == state_now["decision"]["outcome"]
        csv_resp = client.get("/api/logs/export.csv")
        assert csv_resp.status_code == 200
        assert "record_id" in csv_resp.text

        # 4. Interactive What-If endpoint (live slider & fault simulation)
        wi_ok = client.post("/api/what-if", json={"tds_ppm": 300.0, "ph": 7.4, "water_temp_c": 24.0}).json()
        assert wi_ok["decision"]["decision_code"] == "ROUTE_A_REUSE"
        assert wi_ok["valves"]["reuse_valve"]["state"] == "OPEN"

        wi_hold = client.post("/api/what-if", json={"tds_ppm": 300.0, "ph": None, "water_temp_c": 24.0}).json()
        assert wi_hold["decision"]["decision_code"] == "HOLD_FOR_VALIDATION"
        assert wi_hold["valves"]["reuse_valve"]["state"] == "CLOSED"

        # Restore synthetic demo dataset after test
        client.post("/api/replay/load-synthetic")
