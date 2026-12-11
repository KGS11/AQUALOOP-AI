# AquaLoop AI — Verification & Test Report

**Test Date:** 2026-12-11
**Environment:** Windows, Python `3.14.11` (`C:\Users\hp\Desktop\AquaLoop_AI\venv\Scripts\python.exe`), Node.js `v26.15.0`, npm `11.21.3`

## 1. Automated Unit & API Tests (`pytest`)
Command executed:
```powershell
.\venv\Scripts\python.exe -m pytest backend/tests/test_aqualoop.py -v
```
**Observed Result:** `6 passed in 2.29s`

| Test Case | Result | Verified Invariants |
| --- | --- | --- |
| `test_ml_cannot_override_hard_safety_rules` | PASSED | High TDS (1600 ppm) enforces `RED / REJECT` even when ML predicts low next-step TDS (150 ppm). |
| `test_missing_or_failed_required_sensor_never_green` | PASSED | Missing or implausible required TDS reading never yields `GREEN`. |
| `test_valve_interlocks_mutual_exclusion_and_overflow` | PASSED | At most one primary route valve open; retest valves mutually exclusive; reuse tank ≥ 92% triggers `OVERFLOW_PROTECTION`; physical relays stay `False`. |
| `test_filtration_vs_ro_and_retest` | PASSED | Filtration removes turbidity with 0% TDS removal; RO reduces TDS and generates permeate + concentrate; mandatory retest evaluates hard rules. |
| `test_mass_balance_consistency_and_missing_flow` | PASSED | Inflow = Outflow + ΔStorage within ±0.5 L tolerance; missing `flow_lpm` flagged and labelled `SIMULATED`. |
| `test_api_scenarios_dataset_upload_replay_and_mode_b` | PASSED | All 5 scenarios (including Retest PASS & Retest FAIL), CSV upload with missing optional columns (`ph`, `turbidity`, `flow`), replay controls (`next`/`prev`/`seek`), Mode B `/api/ingest`, SQLite persistence & CSV export, and single-source-of-truth state consistency. |

### Defects Found & Fixed During Testing
1. **Treatment state persistence on route switch**: Switching from `TREAT` to `REJECT` left `retest_result` non-idle for one step; fixed in `backend/simulation/treatment.py` so `decision_route != "TREAT"` immediately resets treatment to `IDLE`.
2. **Suspect sensor masking severe exceedance**: An abrupt TDS jump into the `RED` zone previously returned early as `AMBER` (`SUSPECT`); fixed in `backend/rules/safety_rules.py` so numeric threshold checks continue and escalate to `RED`.
3. **Cross-mode rate-of-change contamination**: Switching from `DATASET_SIMULATION` to `ESP32_LIVE` compared the first live packet against the previous dataset row; fixed in `backend/controller.py` to reset validator rate-of-change history on mode switch or scenario trigger.

## 2. Frontend TypeScript & Vite Production Build
Command executed:
```powershell
cd frontend
npm.cmd run build
```
**Observed Result:** `tsc && vite build` succeeded with 0 errors (`dist/index.html`, `dist/assets/index-*.css`, `dist/assets/index-*.js` built in 1.96s).

## 3. Known Environment Note
- `scikit-learn 1.10.0` is installed in `venv`, but importing `sklearn` on this Windows machine is blocked by an Application Control policy on `_isfinite.cp314-win_amd64.pyd`. The AI module (`backend/ai/trend_model.py`) detects this cleanly and uses exact closed-form `numpy` Ridge regression with time-ordered train/test validation and empirical 90% residual prediction intervals, transparently displaying the active engine in the UI.
