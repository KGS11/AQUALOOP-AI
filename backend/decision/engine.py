"""Decision engine combining hard safety rules (final authority) + ML caution."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict

from backend.ai.explain import build_decision_explanation
from backend.rules.safety_rules import SEVERITY_ORDER, evaluate_hard_rules
from backend.state import AIAnalysisState, DecisionState, SensorReadingState

OUTCOME_TO_ROUTE = {
    "GREEN": "REUSE",
    "AMBER": "TREAT",
    "RED": "REJECT",
    "HOLD": "HOLD",
}

OUTCOME_TO_CODE = {
    "GREEN": "ROUTE_A_REUSE",
    "AMBER": "ROUTE_B_TREAT",
    "RED": "ROUTE_C_REJECT",
    "HOLD": "HOLD_FOR_VALIDATION",
}

OUTCOME_TO_LABEL = {
    "GREEN": "REUSE AUTHORISED",
    "AMBER": "TREATMENT & RETEST AUTHORISED",
    "RED": "REJECT / ISOLATE AUTHORISED",
    "HOLD": "HOLD FOR VALIDATION — WATER ISOLATED IN COLLECTION TANK",
}


def make_decision(
    sensors: Dict[str, SensorReadingState],
    ai: AIAnalysisState,
    thresholds_cfg: Dict[str, Any],
    ph_calibrated: bool = True,
) -> DecisionState:
    """
    5-Stage Decision Engine:
      Stage 4 (Hard Safety Rules) evaluates FIRST and has FINAL AUTHORITY.
      Stage 3 (AI Analysis) may ONLY add caution (never relax or override).
      Stage 5 returns one of: ROUTE_A_REUSE, ROUTE_B_TREAT, ROUTE_C_REJECT, HOLD_FOR_VALIDATION.
    """
    hard_outcome, rules = evaluate_hard_rules(sensors, thresholds_cfg, ph_calibrated=ph_calibrated)
    final_outcome = hard_outcome
    ml_caution_applied = False
    ai.ml_caution = False
    ai.ml_caution_reason = ""

    policy = thresholds_cfg.get("policy", {})
    tds_cfg = thresholds_cfg.get("parameters", {}).get("tds_ppm", {})
    reuse_max_tds = float(tds_cfg.get("reuse_max", 450.0))
    margin_pct = float(policy.get("ml_caution_margin_pct", 12.0))
    caution_threshold = reuse_max_tds * (1.0 - margin_pct / 100.0)

    # ML caution 1: Predicted TDS rising toward or above reuse limit
    if (
        ai.prediction_status == "READY"
        and ai.predicted_tds_next is not None
        and ai.trend_slope_tds_per_step is not None
        and ai.trend_slope_tds_per_step > 5.0
        and ai.predicted_tds_next >= caution_threshold
    ):
        ai.ml_caution = True
        ai.ml_caution_reason = (
            f"Predicted next-step TDS ({ai.predicted_tds_next} ppm, slope +{ai.trend_slope_tds_per_step}/step) "
            f"approaches illustrative reuse limit ({reuse_max_tds} ppm)."
        )
        if SEVERITY_ORDER["AMBER"] > SEVERITY_ORDER[final_outcome]:
            final_outcome = "AMBER"
            ml_caution_applied = True

    # ML caution 2: Anomaly detected
    if ai.is_anomaly:
        anom_action = str(policy.get("anomaly_action", "AMBER")).upper()
        if anom_action not in ("AMBER", "RED"):
            anom_action = "AMBER"
        ai.ml_caution = True
        ai.ml_caution_reason = (ai.ml_caution_reason + " " if ai.ml_caution_reason else "") + ai.anomaly_explanation
        if SEVERITY_ORDER[anom_action] > SEVERITY_ORDER[final_outcome]:
            final_outcome = anom_action
            ml_caution_applied = True

    # Safety invariant: ML can NEVER downgrade severity below hard_outcome
    if SEVERITY_ORDER[final_outcome] < SEVERITY_ORDER[hard_outcome]:
        final_outcome = hard_outcome

    route = OUTCOME_TO_ROUTE[final_outcome]
    decision_code = OUTCOME_TO_CODE[final_outcome]
    decision_label = OUTCOME_TO_LABEL[final_outcome]
    auth_status = "BLOCKED / HELD" if final_outcome == "HOLD" else "AUTHORISED"

    missing_measurements = [r.parameter for r in rules if r.status in ("MISSING_REQUIRED", "MISSING_OPTIONAL")]
    warnings = [r.reason for r in rules if r.status in ("WARN", "FAIL", "MISSING_REQUIRED")]
    if ai.is_anomaly:
        warnings.append(ai.anomaly_explanation)

    summary, bullets = build_decision_explanation(
        final_outcome=final_outcome,
        route=route,
        hard_rule_outcome=hard_outcome,
        rules=rules,
        ai=ai,
        ml_caution_applied=ml_caution_applied,
    )
    if final_outcome == "HOLD":
        summary = (
            "HOLD FOR VALIDATION (HOLD_FOR_VALIDATION): Missing/failed required sensor or incomplete calibration. "
            "Water remains isolated in the Collection Tank until valid data is confirmed."
        )

    return DecisionState(
        outcome=final_outcome,
        route=route,
        decision_code=decision_code,
        decision_label=decision_label,
        authorisation_status=auth_status,
        hard_rule_outcome=hard_outcome,
        ml_caution_applied=ml_caution_applied,
        summary=summary,
        explanation_bullets=bullets,
        missing_measurements=missing_measurements,
        warnings=warnings,
        rules=rules,
        timestamp=datetime.now(timezone.utc).isoformat(),
    )
