"""Transparent water mass-balance model and tank volume updater.

Separate streams modelled explicitly:
  - Circulating cooling water (closed loop)
  - Evaporation + drift losses (unrecoverable losses)
  - Cooling-tower blowdown (eligible stream for recovery decision)
  - Freshwater makeup (external input)
  - Reuse return / treatment permeate / RO concentrate / reject discharge
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from backend.state import MassBalanceState, StreamFlowsState, TankState, ValveState


def init_tanks(system_cfg: Dict[str, Any]) -> Dict[str, TankState]:
    tcfg = system_cfg.get("tanks", {})
    labels = {
        "cooling_basin": "Cooling Tower Basin",
        "collection_tank": "Blowdown Collection Tank",
        "treatment_tank": "Treatment Holding Tank",
        "reuse_tank": "Approved Reuse Storage Tank",
        "reject_tank": "Reject / Isolation Tank",
    }
    tanks: Dict[str, TankState] = {}
    for tid, label in labels.items():
        c = tcfg.get(tid, {})
        cap = float(c.get("capacity_l", 1000.0))
        vol = float(c.get("initial_l", cap * 0.35))
        pct = round((vol / cap) * 100.0, 1) if cap > 0 else 0.0
        tanks[tid] = TankState(id=tid, label=label, volume_l=round(vol, 2), capacity_l=cap, level_pct=pct, status="NORMAL")
    return tanks


def step_mass_balance(
    tanks: Dict[str, TankState],
    valves: Dict[str, ValveState],
    measured_flow_lpm: Optional[float],
    approved_retest_l: float,
    rejected_retest_l: float,
    ro_concentrate_l: float,
    system_cfg: Dict[str, Any],
) -> Tuple[Dict[str, TankState], StreamFlowsState, MassBalanceState, Dict[str, float]]:
    """
    Update tank volumes strictly via mass balance and verify:
      Inflow = Outflow + ΔStorage (within tolerance)
    """
    base = system_cfg.get("cooling_baseline", {})
    dt_min = float(system_cfg.get("system", {}).get("step_duration_minutes", 1.0))
    tol = float(base.get("mass_balance_tolerance_l", 0.5))

    circ_lpm = float(base.get("circulating_flow_lpm", 600.0))
    evap_lpm = float(base.get("evaporation_rate_lpm", 14.0))
    drift_lpm = float(base.get("drift_loss_lpm", 0.5))
    heat_kw = float(base.get("heat_load_kw", 450.0))

    missing_inputs: List[str] = []
    if measured_flow_lpm is not None and measured_flow_lpm >= 0:
        blowdown_lpm = float(measured_flow_lpm)
        flow_prov = "MEASURED"
    else:
        blowdown_lpm = float(base.get("blowdown_flow_lpm", 10.0))
        flow_prov = "SIMULATED"
        missing_inputs.append("flow_lpm (using configured simulated blowdown baseline)")

    blowdown_l = blowdown_lpm * dt_min
    evap_l = evap_lpm * dt_min
    drift_l = drift_lpm * dt_min

    # Route eligible blowdown based strictly on authoritative valve states
    direct_reuse_l = blowdown_l if valves["reuse_valve"].state == "OPEN" else 0.0
    to_treatment_l = blowdown_l if valves["treat_valve"].state == "OPEN" else 0.0
    direct_reject_l = blowdown_l if valves["reject_valve"].state == "OPEN" else 0.0

    # Any blowdown not routed (e.g., all valves closed due to overflow interlock) accumulates in collection tank
    routed_out_l = direct_reuse_l + to_treatment_l + direct_reject_l
    collection_delta_l = blowdown_l - routed_out_l

    # Approved reuse available to return as cooling makeup (up to blowdown + evap demand)
    total_reuse_in_l = direct_reuse_l + approved_retest_l
    new_tanks = {k: v.model_copy(deep=True) for k, v in tanks.items()}

    # Update collection tank
    prev_total_storage = sum(t.volume_l for t in tanks.values())
    new_tanks["collection_tank"].volume_l = _clamp(
        new_tanks["collection_tank"].volume_l + collection_delta_l, 0.0, new_tanks["collection_tank"].capacity_l
    )

    # Treatment holding tank receives to_treatment_l and discharges permeate + concentrate
    treat_out_l = approved_retest_l + rejected_retest_l + ro_concentrate_l
    treat_delta_l = to_treatment_l - treat_out_l
    new_tanks["treatment_tank"].volume_l = _clamp(
        new_tanks["treatment_tank"].volume_l + treat_delta_l, 0.0, new_tanks["treatment_tank"].capacity_l
    )

    # Reuse tank receives direct_reuse_l + approved_retest_l, supplies cooling makeup return (up to 60% of inflow so level visibly rises)
    reuse_return_l = round(min(total_reuse_in_l * 0.45, evap_l + drift_l + blowdown_l), 3)
    reuse_delta_l = total_reuse_in_l - reuse_return_l
    new_tanks["reuse_tank"].volume_l = _clamp(
        new_tanks["reuse_tank"].volume_l + reuse_delta_l, 0.0, new_tanks["reuse_tank"].capacity_l
    )

    # Reject tank receives direct_reject_l + rejected_retest_l + ro_concentrate_l
    total_reject_in_l = direct_reject_l + rejected_retest_l + ro_concentrate_l
    new_tanks["reject_tank"].volume_l = _clamp(
        new_tanks["reject_tank"].volume_l + total_reject_in_l, 0.0, new_tanks["reject_tank"].capacity_l
    )

    # Cooling basin: loses evap + drift + blowdown, gains reuse_return + freshwater makeup
    cooling_demand_l = evap_l + drift_l + blowdown_l
    freshwater_makeup_l = max(0.0, cooling_demand_l - reuse_return_l) if valves["makeup_valve"].state == "OPEN" else 0.0
    cooling_delta_l = (freshwater_makeup_l + reuse_return_l) - cooling_demand_l
    new_tanks["cooling_basin"].volume_l = _clamp(
        new_tanks["cooling_basin"].volume_l + cooling_delta_l, 0.0, new_tanks["cooling_basin"].capacity_l
    )

    # Recompute tank percentages and status
    for tid, t in new_tanks.items():
        t.volume_l = round(t.volume_l, 2)
        t.level_pct = round((t.volume_l / t.capacity_l) * 100.0, 1) if t.capacity_l > 0 else 0.0
        if t.level_pct >= 90.0:
            t.status = "HIGH_WARN"
        elif t.level_pct <= 12.0:
            t.status = "LOW_WARN"
        else:
            t.status = "NORMAL"

    # System-boundary mass balance check:
    # External Inflow = freshwater_makeup_l
    # External Outflow = evap_l + drift_l (reject stays stored in reject_tank until pumped out)
    # ΔStorage = new_total_storage - prev_total_storage
    new_total_storage = sum(t.volume_l for t in new_tanks.values())
    delta_storage = round(new_total_storage - prev_total_storage, 3)
    inflow_boundary = round(freshwater_makeup_l, 3)
    outflow_boundary = round(evap_l + drift_l, 3)
    residual = round(inflow_boundary - (outflow_boundary + delta_storage), 3)
    balanced = abs(residual) <= tol

    mb = MassBalanceState(
        inflow_l=inflow_boundary,
        outflow_l=outflow_boundary,
        delta_storage_l=delta_storage,
        residual_l=residual,
        tolerance_l=tol,
        balanced=balanced,
        missing_inputs=missing_inputs,
        formula="External Inflow (Freshwater Makeup) = External Outflow (Evaporation + Drift) + ΔStorage (all tanks)",
        status_text="Balanced within tolerance" if balanced else f"Imbalance detected (residual {residual:+.2f} L > ±{tol} L — e.g. tank saturation clamp)",
    )

    streams = StreamFlowsState(
        circulating_lpm=round(circ_lpm, 2),
        evaporation_lpm=round(evap_lpm, 2),
        drift_lpm=round(drift_lpm, 2),
        blowdown_lpm=round(blowdown_lpm, 2),
        freshwater_makeup_lpm=round(freshwater_makeup_l / dt_min, 2),
        reuse_return_lpm=round(reuse_return_l / dt_min, 2),
        treatment_in_lpm=round(to_treatment_l / dt_min, 2),
        ro_permeate_lpm=round(approved_retest_l / dt_min, 2),
        ro_concentrate_lpm=round(ro_concentrate_l / dt_min, 2),
        reject_in_lpm=round(total_reject_in_l / dt_min, 2),
        flow_provenance=flow_prov,
        heat_load_kw=heat_kw,
    )

    step_volumes = {
        "blowdown_l": blowdown_l,
        "evap_l": evap_l,
        "drift_l": drift_l,
        "freshwater_makeup_l": freshwater_makeup_l,
        "baseline_freshwater_l": evap_l + drift_l + blowdown_l,
        "direct_reuse_l": direct_reuse_l,
        "to_treatment_l": to_treatment_l,
        "approved_retest_l": approved_retest_l,
        "total_reject_l": total_reject_in_l,
    }

    return new_tanks, streams, mb, step_volumes


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))
