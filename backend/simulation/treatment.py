"""Treatment & mandatory post-treatment retest simulation.

Enforces scientific distinction:
  - Particle filtration reduces turbidity/particulates, NOT dissolved salts (0% TDS reduction).
  - Reverse Osmosis (RO) reduces dissolved solids (TDS) and splits into permeate + concentrate reject.
  - Mandatory RETEST runs the exact same configured hard safety rules on post-treatment water.
"""

from __future__ import annotations

from typing import Any, Dict, Tuple

from backend.rules.safety_rules import evaluate_hard_rules
from backend.state import SensorReadingState, TreatmentState


def run_treatment_step(
    prev: TreatmentState,
    decision_route: str,
    sensors: Dict[str, SensorReadingState],
    system_cfg: Dict[str, Any],
    thresholds_cfg: Dict[str, Any],
    inflow_l: float,
) -> Tuple[TreatmentState, float, float, float]:
    """
    Advance treatment state by one step.
    Returns: (new_treatment_state, approved_retest_l, rejected_retest_l, ro_concentrate_l)
    """
    t_cfg = system_cfg.get("treatment", {})
    filt_enabled = bool(t_cfg.get("filtration_enabled", True))
    ro_enabled = bool(t_cfg.get("ro_enabled", True))
    filt_turb_red = float(t_cfg.get("filtration_turbidity_reduction_pct", 80.0)) / 100.0
    # Scientific rule: ordinary particle filtration does NOT remove dissolved salts
    filt_tds_red = 0.0
    ro_tds_red = float(t_cfg.get("ro_tds_reduction_pct", 72.0)) / 100.0
    ro_recovery = max(0.2, min(0.95, float(t_cfg.get("ro_recovery_ratio", 0.75))))
    force_fail = bool(t_cfg.get("force_retest_fail", prev.force_retest_fail))

    approved_l = 0.0
    rejected_l = 0.0
    concentrate_l = 0.0

    if decision_route != "TREAT":
        return (
            TreatmentState(
                active=False,
                stage="IDLE",
                steps_remaining=0,
                filtration_enabled=filt_enabled,
                ro_enabled=ro_enabled,
                retest_result="NONE",
                retest_explanation="",
                force_retest_fail=force_fail,
            ),
            0.0,
            0.0,
            0.0,
        )

    tds_in = sensors["tds_ppm"].value if "tds_ppm" in sensors else None
    turb_in = sensors["turbidity_ntu"].value if "turbidity_ntu" in sensors else None

    # Stage 1: Filtration (particulates only; TDS unchanged)
    post_filt_tds = tds_in * (1.0 - filt_tds_red) if tds_in is not None else None
    post_filt_turb = (
        round(turb_in * (1.0 - filt_turb_red), 2)
        if (turb_in is not None and filt_enabled)
        else turb_in
    )

    # Stage 2: RO (dissolved solids reduction + permeate/concentrate split)
    if ro_enabled and post_filt_tds is not None:
        post_ro_tds = round(post_filt_tds * (1.0 - ro_tds_red), 1)
        permeate_l = round(inflow_l * ro_recovery, 2)
        concentrate_l = round(inflow_l * (1.0 - ro_recovery), 2)
    else:
        post_ro_tds = round(post_filt_tds, 1) if post_filt_tds is not None else None
        permeate_l = round(inflow_l, 2)
        concentrate_l = 0.0

    # If force_retest_fail demo toggle is set, simulate insufficient desalination (e.g. fouled RO membrane)
    if force_fail and post_ro_tds is not None:
        reuse_max = float(thresholds_cfg.get("parameters", {}).get("tds_ppm", {}).get("reuse_max", 450.0))
        post_ro_tds = round(max(post_ro_tds, reuse_max + 140.0), 1)

    # Stage 3: Mandatory Post-Treatment Retest using the SAME hard safety rules
    retest_sensors = {k: v.model_copy(deep=True) for k, v in sensors.items()}
    if "tds_ppm" in retest_sensors and post_ro_tds is not None:
        retest_sensors["tds_ppm"].value = post_ro_tds
        retest_sensors["tds_ppm"].health = "OK"
    if "turbidity_ntu" in retest_sensors and post_filt_turb is not None:
        retest_sensors["turbidity_ntu"].value = post_filt_turb
        retest_sensors["turbidity_ntu"].health = "OK"

    retest_outcome, retest_rules = evaluate_hard_rules(retest_sensors, thresholds_cfg)
    if force_fail:
        retest_outcome = "RED"

    if retest_outcome == "GREEN":
        stage = "COMPLETED_PASS"
        retest_result = "PASS"
        approved_l = permeate_l
        retest_expl = (
            f"Retest PASSED: post-RO TDS={post_ro_tds} ppm meets illustrative reuse limits. "
            f"{permeate_l:.1f} L routed to approved reuse storage; {concentrate_l:.1f} L RO concentrate isolated."
        )
    else:
        stage = "COMPLETED_FAIL"
        retest_result = "FAIL"
        rejected_l = permeate_l
        failed_reasons = [r.reason for r in retest_rules if r.status in ("FAIL", "WARN", "MISSING_REQUIRED")]
        retest_expl = (
            f"Retest FAILED (outcome={retest_outcome}): post-treatment water ({post_ro_tds} ppm TDS) "
            f"did NOT satisfy reuse rules ({'; '.join(failed_reasons) or 'demo fail condition'}). "
            f"Diverted {permeate_l:.1f} L + {concentrate_l:.1f} L concentrate to Reject/Isolate tank."
        )

    state = TreatmentState(
        active=(decision_route == "TREAT"),
        stage=stage,
        steps_remaining=0,
        filtration_enabled=filt_enabled,
        ro_enabled=ro_enabled,
        input_tds_ppm=tds_in,
        post_filtration_tds_ppm=round(post_filt_tds, 1) if post_filt_tds is not None else None,
        post_ro_tds_ppm=post_ro_tds,
        input_turbidity_ntu=turb_in,
        post_filtration_turbidity_ntu=post_filt_turb,
        permeate_l=permeate_l,
        concentrate_reject_l=concentrate_l,
        retest_result=retest_result,
        retest_explanation=retest_expl,
        force_retest_fail=force_fail,
    )
    return state, approved_l, rejected_l, concentrate_l
