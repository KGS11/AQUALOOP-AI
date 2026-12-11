"""Water recovery analytics with transparent formulas, baseline assumptions, and SIMULATED/MEASURED labelling."""

from __future__ import annotations

from typing import Any, Dict

from backend.state import AnalyticsState


def update_analytics(
    prev: AnalyticsState,
    step_volumes: Dict[str, float],
    flow_provenance: str,
    system_cfg: Dict[str, Any],
) -> AnalyticsState:
    a = prev.model_copy(deep=True)
    blowdown = step_volumes["blowdown_l"]
    evap = step_volumes["evap_l"]
    fresh = step_volumes["freshwater_makeup_l"]
    base_fresh = step_volumes["baseline_freshwater_l"]
    direct_reuse = step_volumes["direct_reuse_l"]
    to_treat = step_volumes["to_treatment_l"]
    approved_retest = step_volumes["approved_retest_l"]
    rejected = step_volumes["total_reject_l"]

    a.total_collected_l = round(a.total_collected_l + blowdown, 2)
    a.total_blowdown_l = round(a.total_blowdown_l + blowdown, 2)
    a.evaporation_l = round(a.evaporation_l + evap, 2)
    a.total_freshwater_makeup_l = round(a.total_freshwater_makeup_l + fresh, 2)
    a.baseline_freshwater_l = round(a.baseline_freshwater_l + base_fresh, 2)
    a.routed_reuse_l = round(a.routed_reuse_l + direct_reuse, 2)
    a.routed_treatment_l = round(a.routed_treatment_l + to_treat, 2)
    a.approved_after_retest_l = round(a.approved_after_retest_l + approved_retest, 2)
    a.rejected_l = round(a.rejected_l + rejected, 2)

    total_reused = a.routed_reuse_l + a.approved_after_retest_l
    a.recovery_pct = round((total_reused / a.total_collected_l) * 100.0, 2) if a.total_collected_l > 0 else 0.0
    a.freshwater_saved_pct = (
        round(((a.baseline_freshwater_l - a.total_freshwater_makeup_l) / a.baseline_freshwater_l) * 100.0, 2)
        if a.baseline_freshwater_l > 0
        else 0.0
    )
    a.avoided_discharge_l = round(total_reused, 2)

    # Energy estimate ONLY if specific_energy_kwh_per_m3 is configured
    spec_energy = system_cfg.get("treatment", {}).get("specific_energy_kwh_per_m3")
    if spec_energy is not None:
        a.treatment_energy_kwh = round((a.routed_treatment_l / 1000.0) * float(spec_energy), 4)
        a.energy_status = f"SIMULATED ({spec_energy} kWh/m³ configured)"
    else:
        a.treatment_energy_kwh = None
        a.energy_status = "Inputs missing (configure specific_energy_kwh_per_m3)"

    a.provenance = "SIMULATED" if flow_provenance == "SIMULATED" else "MEASURED (flow) / SIMULATED (baseline)"
    return a
