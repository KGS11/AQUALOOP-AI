"""Plain-language explanation builder for AI + rule decisions."""

from __future__ import annotations

from typing import List
from backend.state import AIAnalysisState, RuleEvaluation


def build_decision_explanation(
    final_outcome: str,
    route: str,
    hard_rule_outcome: str,
    rules: List[RuleEvaluation],
    ai: AIAnalysisState,
    ml_caution_applied: bool,
) -> tuple[str, List[str]]:
    bullets: List[str] = []

    failed = [r for r in rules if r.status == "FAIL"]
    missing_req = [r for r in rules if r.status == "MISSING_REQUIRED"]
    warns = [r for r in rules if r.status == "WARN"]
    missing_opt = [r for r in rules if r.status == "MISSING_OPTIONAL"]
    passed = [r for r in rules if r.status == "PASS"]

    if missing_req:
        bullets.append(
            "Safety block (missing required inputs): "
            + ", ".join(f"{r.parameter} ({r.reason})" for r in missing_req)
        )
    if failed:
        bullets.append(
            "Hard safety rules FAILED: "
            + "; ".join(f"{r.parameter}: {r.reason}" for r in failed)
        )
    if warns:
        bullets.append(
            "Borderline / treatment-required rules: "
            + "; ".join(f"{r.parameter}: {r.reason}" for r in warns)
        )
    if passed:
        bullets.append(
            "Passed illustrative rules: "
            + ", ".join(f"{r.parameter} ({r.measured})" for r in passed)
        )
    if missing_opt:
        bullets.append(
            "Optional virtual parameters not available: "
            + ", ".join(r.parameter for r in missing_opt)
            + " (displayed as 'Not available', never fabricated)."
        )

    if ai.prediction_status == "READY" and ai.predicted_tds_next is not None:
        bullets.append(
            f"TDS trend forecast ({ai.model_engine}): next={ai.predicted_tds_next} ppm "
            f"[90% interval: {ai.prediction_lower}–{ai.prediction_upper} ppm], "
            f"out-of-sample MAE={ai.validation_mae} ppm (n={ai.validation_samples})."
        )
    else:
        bullets.append("TDS trend forecast: insufficient valid history yet for out-of-sample model.")

    if ai.is_anomaly:
        bullets.append(ai.anomaly_explanation)
    if ml_caution_applied:
        bullets.append(f"ML caution applied (rules still hold final authority): {ai.ml_caution_reason}")

    if final_outcome == "GREEN":
        summary = f"GREEN — REUSE ({route}): All required parameters are valid and within illustrative demo reuse limits."
    elif final_outcome == "AMBER":
        summary = f"AMBER — TREAT & RETEST ({route}): Water routed to filtration/RO treatment and mandatory post-treatment retest before reuse approval."
    else:
        summary = f"RED — REJECT / ISOLATE ({route}): Hard safety rules or critical exceedance prevented reuse; water isolated to reject tank."

    return summary, bullets
