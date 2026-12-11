"""Software safety interlocks for valves and tank protection."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, List, Tuple

from backend.state import InterlockEvent, TankState, ValveState

PRIMARY_ROUTE_VALVES = ("reuse_valve", "treat_valve", "reject_valve")
RETEST_OUTLET_VALVES = ("retest_pass_valve", "retest_reject_valve")


def default_valves() -> Dict[str, ValveState]:
    return {
        "reuse_valve": ValveState(id="reuse_valve", label="Path A: Direct Reuse Valve", state="CLOSED", route="REUSE"),
        "treat_valve": ValveState(id="treat_valve", label="Path B: Treatment Feed Valve", state="CLOSED", route="TREAT"),
        "reject_valve": ValveState(id="reject_valve", label="Path C: Reject/Isolate Valve", state="CLOSED", route="REJECT"),
        "retest_pass_valve": ValveState(id="retest_pass_valve", label="Retest Pass → Reuse Valve", state="CLOSED", route="RETEST_PASS"),
        "retest_reject_valve": ValveState(id="retest_reject_valve", label="Retest Fail → Reject Valve", state="CLOSED", route="RETEST_FAIL"),
        "makeup_valve": ValveState(id="makeup_valve", label="Freshwater Makeup Inlet Valve", state="OPEN", route="MAKEUP"),
    }


def apply_valve_interlocks(
    current_valves: Dict[str, ValveState],
    requested_route: str,
    retest_outcome: str,
    tanks: Dict[str, TankState],
    physical_relay_enabled: bool = False,
) -> Tuple[Dict[str, ValveState], List[InterlockEvent]]:
    """
    Enforce mutually exclusive valve interlocks and tank overflow/low-level protection.
    Invariants:
      1. At most ONE of (reuse_valve, treat_valve, reject_valve) may be OPEN.
      2. At most ONE of (retest_pass_valve, retest_reject_valve) may be OPEN.
      3. Uncertain route => fail-safe to reject/isolate (or all closed if reject tank full).
      4. Tank high-level interlocks prevent overflow.
    """
    now = datetime.now(timezone.utc).isoformat()
    events: List[InterlockEvent] = []
    valves = {k: v.model_copy(deep=True) for k, v in current_valves.items()}

    for v in valves.values():
        v.physical_relay_enabled = bool(physical_relay_enabled)

    # HOLD_FOR_VALIDATION: keep water safely isolated inside the Collection Tank (ALL primary valves CLOSED)
    if requested_route == "HOLD":
        for vid in PRIMARY_ROUTE_VALVES:
            valves[vid].state = "CLOSED"
        for vid in RETEST_OUTLET_VALVES:
            valves[vid].state = "CLOSED"
        valves["makeup_valve"].state = "CLOSED" if tanks["cooling_basin"].level_pct >= 95.0 else "OPEN"
        events.append(InterlockEvent(
            timestamp=now,
            event="GATEWAY_HOLD_FOR_VALIDATION",
            details="Decision Gateway returned HOLD_FOR_VALIDATION: all primary routing valves CLOSED; water isolated in Collection Tank.",
        ))
        return valves, events

    # Determine target primary valve
    route_map = {"REUSE": "reuse_valve", "TREAT": "treat_valve", "REJECT": "reject_valve"}
    target_primary = route_map.get(requested_route)
    if target_primary is None:
        events.append(InterlockEvent(
            timestamp=now,
            event="FAIL_SAFE_ISOLATE",
            details=f"Uncertain requested route '{requested_route}'; fail-safe directed to reject_valve.",
        ))
        target_primary = "reject_valve"

    # Tank overflow protection
    if target_primary == "reuse_valve" and tanks["reuse_tank"].level_pct >= 92.0:
        events.append(InterlockEvent(
            timestamp=now,
            event="OVERFLOW_PROTECTION",
            details="Reuse tank >= 92% full; reuse_valve blocked and flow diverted to reject_valve.",
        ))
        target_primary = "reject_valve"
    elif target_primary == "treat_valve" and tanks["treatment_tank"].level_pct >= 90.0:
        events.append(InterlockEvent(
            timestamp=now,
            event="OVERFLOW_PROTECTION",
            details="Treatment holding tank >= 90% full; treat_valve blocked and diverted to reject_valve.",
        ))
        target_primary = "reject_valve"

    # Safe close-before-open transition logging
    prev_open = [vid for vid in PRIMARY_ROUTE_VALVES if valves[vid].state == "OPEN"]
    if prev_open and prev_open != [target_primary]:
        events.append(InterlockEvent(
            timestamp=now,
            event="SAFE_ROUTE_TRANSITION",
            details=f"Closed {', '.join(prev_open)} before opening {target_primary} (mutual-exclusion interlock).",
        ))

    # Enforce mutual exclusion on primary valves
    for vid in PRIMARY_ROUTE_VALVES:
        valves[vid].state = "OPEN" if vid == target_primary else "CLOSED"

    # Tank overflow on reject tank closes all primary valves (fail-safe hold)
    if target_primary == "reject_valve" and tanks["reject_tank"].level_pct >= 95.0:
        valves["reject_valve"].state = "CLOSED"
        events.append(InterlockEvent(
            timestamp=now,
            event="REJECT_TANK_FULL_HOLD",
            details="Reject tank >= 95% full; all primary outlet valves closed (fail-safe hold).",
        ))

    # Retest outlet mutual exclusion
    if retest_outcome == "PASS" and tanks["reuse_tank"].level_pct < 92.0:
        valves["retest_pass_valve"].state = "OPEN"
        valves["retest_reject_valve"].state = "CLOSED"
    elif retest_outcome == "FAIL":
        valves["retest_pass_valve"].state = "CLOSED"
        valves["retest_reject_valve"].state = "OPEN"
    else:
        valves["retest_pass_valve"].state = "CLOSED"
        valves["retest_reject_valve"].state = "CLOSED"

    # Makeup valve stays open unless cooling basin is near full
    valves["makeup_valve"].state = "CLOSED" if tanks["cooling_basin"].level_pct >= 95.0 else "OPEN"

    # Final assertion check (never allow incompatible valves open simultaneously)
    open_primary = [vid for vid in PRIMARY_ROUTE_VALVES if valves[vid].state == "OPEN"]
    if len(open_primary) > 1:
        for vid in PRIMARY_ROUTE_VALVES:
            valves[vid].state = "CLOSED"
        events.append(InterlockEvent(
            timestamp=now,
            event="INTERLOCK_FAULT_SHUTDOWN",
            details="Multiple primary valves detected open; forced all primary valves CLOSED.",
        ))

    open_retest = [vid for vid in RETEST_OUTLET_VALVES if valves[vid].state == "OPEN"]
    if len(open_retest) > 1:
        for vid in RETEST_OUTLET_VALVES:
            valves[vid].state = "CLOSED"
        events.append(InterlockEvent(
            timestamp=now,
            event="INTERLOCK_RETEST_SHUTDOWN",
            details="Both retest outlet valves detected open; forced CLOSED.",
        ))

    return valves, events
