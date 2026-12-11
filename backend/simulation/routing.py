"""Pump state derivation directly from authoritative valve states and stream flows."""

from __future__ import annotations

from typing import Dict
from backend.state import PumpState, StreamFlowsState, ValveState


def derive_pumps(valves: Dict[str, ValveState], streams: StreamFlowsState) -> Dict[str, PumpState]:
    return {
        "circulating_pump": PumpState(
            id="circulating_pump",
            label="Cooling Loop Circulating Pump",
            running=True,
            flow_lpm=streams.circulating_lpm,
            hardware_type="VIRTUAL",
        ),
        "collection_pump": PumpState(
            id="collection_pump",
            label="Blowdown Collection Pump",
            running=streams.blowdown_lpm > 0,
            flow_lpm=streams.blowdown_lpm,
            hardware_type="VIRTUAL",
        ),
        "treatment_pump": PumpState(
            id="treatment_pump",
            label="Filtration / RO High-Pressure Feed Pump",
            running=(valves["treat_valve"].state == "OPEN"),
            flow_lpm=streams.treatment_in_lpm,
            hardware_type="VIRTUAL",
        ),
        "reuse_pump": PumpState(
            id="reuse_pump",
            label="Approved Reuse Transfer Pump",
            running=(valves["reuse_valve"].state == "OPEN" or valves["retest_pass_valve"].state == "OPEN"),
            flow_lpm=round(streams.reuse_return_lpm + streams.ro_permeate_lpm, 2),
            hardware_type="VIRTUAL",
        ),
        "reject_pump": PumpState(
            id="reject_pump",
            label="Reject / Isolate Transfer Pump",
            running=(valves["reject_valve"].state == "OPEN" or valves["retest_reject_valve"].state == "OPEN"),
            flow_lpm=streams.reject_in_lpm,
            hardware_type="VIRTUAL",
        ),
    }
