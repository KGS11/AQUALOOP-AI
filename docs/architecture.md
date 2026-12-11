# AquaLoop AI — System Architecture

## Overview
AquaLoop AI is a student hackathon prototype implementing an intelligent decision-support and 3D digital-twin layer for data-centre cooling-water recovery.

```
Data Centre (Heat Load) -> Cooling Loop + Tower (Evap/Drift Loss + Eligible Blowdown)
  -> Blowdown Collection Tank -> Sensor Monitoring Station (Owned + Virtual)
  -> ESP32 / Dataset Replay -> Sensor Validation -> AI Trend + Anomaly Detection
  -> HARD SAFETY RULES (Final Authority) -> Decision Engine (GREEN / AMBER / RED)
  -> Interlocked Routing & Mass Balance:
       Path A (GREEN):  Direct Reuse -> Reuse Storage Tank -> Cooling Make-up
       Path B (AMBER):  Filtration (Turbidity only) -> RO (TDS reduction) -> Treatment Holding -> MANDATORY RETEST -> Reuse (PASS) or Reject (FAIL)
       Path C (RED):    Reject / Isolate Tank
```

## Single Source of Truth
- Backend (`backend/controller.py` + `backend/state.py`) owns one authoritative `SimulationState` Pydantic object.
- State snapshots are streamed over WebSocket (`/ws/state`) and exposed via REST (`/api/state`).
- The Three.js 3D Digital Twin and all 12 dashboard pages are pure renderers of `SimulationState`; the frontend contains **zero** decision or interlock logic.
- Valve states are derived strictly from the decision engine + software interlocks (`backend/simulation/interlocks.py`).
- Tank levels are updated strictly from the mass-balance model (`backend/simulation/mass_balance.py`).
