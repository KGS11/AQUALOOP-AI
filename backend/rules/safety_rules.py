"""Hard safety rules — FINAL AUTHORITY over water routing decisions."""

from __future__ import annotations

from typing import Any, Dict, List, Tuple
from backend.state import RuleEvaluation, SensorReadingState

SEVERITY_ORDER = {"GREEN": 0, "AMBER": 1, "RED": 2, "HOLD": 3}


def _escalate(current: str, candidate: str) -> str:
    return candidate if SEVERITY_ORDER[candidate] > SEVERITY_ORDER[current] else current


def evaluate_hard_rules(
    sensors: Dict[str, SensorReadingState],
    thresholds_cfg: Dict[str, Any],
    ph_calibrated: bool = True,
) -> Tuple[str, List[RuleEvaluation]]:
    """
    STAGE 4 — HARD SAFETY EVALUATION (Final Authority).
    Invariants:
      - Missing REQUIRED parameter => HOLD (HOLD_FOR_VALIDATION, NEVER GREEN).
      - FAILED/disconnected required sensor => HOLD (HOLD_FOR_VALIDATION, NEVER GREEN).
      - Uncalibrated required pH sensor => HOLD (HOLD_FOR_VALIDATION, NEVER GREEN).
      - SUSPECT required sensor => NEVER GREEN (at least AMBER).
      - Severe exceedance (> treat_max or < treat_min) => RED (ROUTE_C_REJECT).
      - Moderate exceedance (> reuse_max or < reuse_min) => AMBER (ROUTE_B_TREAT).
    """
    params_cfg = thresholds_cfg.get("parameters", {})
    policy = thresholds_cfg.get("policy", {})
    suspect_action = str(policy.get("suspect_sensor_action", "AMBER")).upper()
    if suspect_action == "GREEN":
        suspect_action = "AMBER"

    outcome = "GREEN"
    results: List[RuleEvaluation] = []

    # Check pH calibration requirement
    ph_cfg = params_cfg.get("ph", {})
    if bool(ph_cfg.get("required_for_reuse", False)) and bool(ph_cfg.get("require_calibration_for_reuse", True)) and not ph_calibrated:
        outcome = _escalate(outcome, "HOLD")
        results.append(RuleEvaluation(
            rule_id="rule_ph_calibration",
            parameter="ph",
            status="FAIL",
            measured=sensors["ph"].value if "ph" in sensors else None,
            limit_text="3-point buffer calibration (pH 4/7/10)",
            required=True,
            reason="Analog pH sensor calibration is incomplete/uncalibrated; gateway holds water for validation.",
        ))

    for param_key, p_cfg in params_cfg.items():
        if param_key in ("ambient_temp_c", "relative_humidity_pct", "flow_lpm"):
            # Ambient DHT11 & flow sensors do not govern water-quality pass/fail unless marked required
            if not bool(p_cfg.get("required_for_reuse", False)):
                continue

        required = bool(p_cfg.get("required_for_reuse", False))
        sensor = sensors.get(param_key)
        reuse_min = p_cfg.get("reuse_min")
        reuse_max = p_cfg.get("reuse_max")
        treat_min = p_cfg.get("treat_min")
        treat_max = p_cfg.get("treat_max")
        unit = p_cfg.get("unit", "")
        limit_parts = []
        if reuse_min is not None:
            limit_parts.append(f"min {reuse_min}")
        if reuse_max is not None:
            limit_parts.append(f"reuse ≤ {reuse_max}")
        if treat_max is not None:
            limit_parts.append(f"treat ≤ {treat_max}")
        limit_text = (", ".join(limit_parts) + f" {unit}").strip()

        # 1. Missing sensor / value
        if sensor is None or sensor.value is None:
            if required:
                outcome = _escalate(outcome, "HOLD")
                results.append(RuleEvaluation(
                    rule_id=f"rule_{param_key}_missing",
                    parameter=param_key,
                    status="MISSING_REQUIRED",
                    measured=None,
                    limit_text=limit_text,
                    required=True,
                    reason="Required parameter missing/disconnected; gateway enforces HOLD_FOR_VALIDATION (never GREEN).",
                ))
            else:
                results.append(RuleEvaluation(
                    rule_id=f"rule_{param_key}_optional",
                    parameter=param_key,
                    status="MISSING_OPTIONAL",
                    measured=None,
                    limit_text=limit_text,
                    required=False,
                    reason="Optional virtual parameter not available.",
                ))
            continue

        val = float(sensor.value)

        # 2. Failed or suspect sensor health
        if sensor.health == "FAILED":
            if required:
                outcome = _escalate(outcome, "HOLD")
                results.append(RuleEvaluation(
                    rule_id=f"rule_{param_key}_health",
                    parameter=param_key,
                    status="FAIL",
                    measured=val,
                    limit_text=limit_text,
                    required=True,
                    reason=f"Required sensor FAILED validation ({sensor.note}); gateway enforces HOLD_FOR_VALIDATION.",
                ))
                continue
            else:
                outcome = _escalate(outcome, "AMBER")
                results.append(RuleEvaluation(
                    rule_id=f"rule_{param_key}_health",
                    parameter=param_key,
                    status="WARN",
                    measured=val,
                    limit_text=limit_text,
                    required=False,
                    reason=f"Optional sensor FAILED validation ({sensor.note}).",
                ))
                continue

        if sensor.health == "SUSPECT" and required:
            outcome = _escalate(outcome, suspect_action)
            results.append(RuleEvaluation(
                rule_id=f"rule_{param_key}_suspect",
                parameter=param_key,
                status="WARN",
                measured=val,
                limit_text=limit_text,
                required=True,
                reason=f"Required sensor marked SUSPECT ({sensor.note}); hold/retest required.",
            ))
            # Continue evaluating numeric limits so a severe exceedance still escalates to RED!

        # 3. Severe exceedance (RED)
        if (treat_max is not None and val > float(treat_max)) or (treat_min is not None and val < float(treat_min)):
            outcome = _escalate(outcome, "RED")
            results.append(RuleEvaluation(
                rule_id=f"rule_{param_key}_severe",
                parameter=param_key,
                status="FAIL",
                measured=val,
                limit_text=limit_text,
                required=required,
                reason=f"Value {val} {unit} exceeds illustrative treatment/isolation limit ({limit_text}).",
            ))
            continue

        # 4. Moderate exceedance (AMBER - treat & retest)
        if (reuse_max is not None and val > float(reuse_max)) or (reuse_min is not None and val < float(reuse_min)):
            outcome = _escalate(outcome, "AMBER")
            results.append(RuleEvaluation(
                rule_id=f"rule_{param_key}_moderate",
                parameter=param_key,
                status="WARN",
                measured=val,
                limit_text=limit_text,
                required=required,
                reason=f"Value {val} {unit} outside illustrative direct-reuse range ({limit_text}); treatment & retest required.",
            ))
            continue

        # 5. Pass
        results.append(RuleEvaluation(
            rule_id=f"rule_{param_key}_pass",
            parameter=param_key,
            status="PASS",
            measured=val,
            limit_text=limit_text,
            required=required,
            reason=f"Within illustrative demo reuse limit ({limit_text}).",
        ))

    return outcome, results
