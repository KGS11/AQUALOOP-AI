"""Central AquaLoop AI Simulation Controller (Single Source of Truth)."""

from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional
import asyncio

from backend.ai.anomaly import detect_anomalies
from backend.ai.trend_model import predict_tds_trend
from backend.analytics.metrics import update_analytics
from backend.config_loader import (
    UPLOADS_DIR,
    load_system_config,
    load_thresholds,
    save_system_config,
    save_thresholds,
)
from backend.dataset.column_mapper import list_presets, save_preset, suggest_mapping
from backend.dataset.loader import inspect_dataframe, load_dataframe
from backend.dataset.validator import validate_and_prepare
from backend.db.repository import DecisionRepository
from backend.decision.engine import make_decision
from backend.simulation.interlocks import apply_valve_interlocks, default_valves
from backend.simulation.mass_balance import init_tanks, step_mass_balance
from backend.simulation.routing import derive_pumps
from backend.simulation.scenarios import build_scenario_record, list_scenarios
from backend.simulation.treatment import run_treatment_step
from backend.sources.dataset_replay import DatasetReplaySource
from backend.sources.esp32_live import Esp32LiveSource
from backend.sources.synthetic import SyntheticSource
from backend.state import (
    AIAnalysisState,
    AlertItem,
    AnalyticsState,
    DecisionGatewayState,
    HistoryPoint,
    PhSensorStatus,
    SimulationState,
    StateBroadcaster,
    TreatmentState,
)
from backend.validation.sensor_validation import SensorValidator


class AquaLoopController:
    def __init__(self) -> None:
        self.thresholds_cfg = load_thresholds()
        self.system_cfg = load_system_config()
        self.broadcaster = StateBroadcaster()
        self.repo = DecisionRepository()
        self.validator = SensorValidator()

        self.replay_source: DatasetReplaySource = SyntheticSource(self.thresholds_cfg, seed=42)
        self.esp32_source = Esp32LiveSource(on_mqtt_record=self._on_mqtt_record_threadsafe)
        self.last_validation_report: Dict[str, Any] = dict(self.replay_source.validation_report)
        self._uploaded_files: Dict[str, Path] = {}

        self._valid_tds_history: List[float] = []
        self._param_history: Dict[str, List[float]] = {
            "tds_ppm": [],
            "water_temp_c": [],
            "ph": [],
            "turbidity_ntu": [],
        }

        self.state = self._build_initial_state()
        self._replay_task: Optional[asyncio.Task[Any]] = None
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._lock = asyncio.Lock()

        # Process the very first synthetic record so the UI immediately shows live valid state
        first = self.replay_source.next_reading()
        if first is not None:
            self._process_record_sync(first)

    def _build_initial_state(self) -> SimulationState:
        tanks = init_tanks(self.system_cfg)
        valves = default_valves()
        st = SimulationState(
            mode=self.system_cfg.get("system", {}).get("mode", "DATASET_SIMULATION"),
            active_source=self.replay_source.provenance,
            valves=valves,
            tanks=tanks,
            thresholds_label=self.thresholds_cfg.get("metadata", {}).get(
                "label", "ILLUSTRATIVE DEMO THRESHOLDS — NOT AN INDUSTRY STANDARD"
            ),
        )
        st.replay.total_records = self.replay_source.total
        st.replay.dataset_name = self.replay_source.dataset_name
        st.replay.provenance = self.replay_source.provenance
        st.replay.interval_ms = int(self.system_cfg.get("system", {}).get("replay_interval_ms", 1200))
        st.replay.speed = float(self.system_cfg.get("system", {}).get("replay_speed", 1.0))
        st.hardware_status.physical_relay_control_enabled = bool(
            self.system_cfg.get("hardware", {}).get("physical_relay_control_enabled", False)
        )
        st.hardware_status.mqtt_enabled = bool(
            self.system_cfg.get("hardware", {}).get("mqtt_enabled", False)
        )
        return st

    def attach_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop
        hw = self.system_cfg.get("hardware", {})
        if hw.get("mqtt_enabled", False):
            self.esp32_source.start_mqtt(
                host=str(hw.get("mqtt_broker_host", "127.0.0.1")),
                port=int(hw.get("mqtt_broker_port", 1883)),
                topic=str(hw.get("mqtt_topic", "aqualoop/+/telemetry")),
            )

    def shutdown(self) -> None:
        if self._replay_task and not self._replay_task.done():
            self._replay_task.cancel()
        self.esp32_source.stop_mqtt()

    def _on_mqtt_record_threadsafe(self, rec: Dict[str, Any]) -> None:
        if self._loop and self.state.mode == "ESP32_LIVE":
            asyncio.run_coroutine_threadsafe(self.process_live_record(rec), self._loop)

    def _process_record_sync(
        self,
        record: Dict[str, Any],
        force_retest_fail_override: Optional[bool] = None,
        scenario_id: Optional[str] = None,
    ) -> SimulationState:
        now_iso = datetime.now(timezone.utc).isoformat()
        self.state.version += 1
        self.state.updated_at = now_iso
        self.state.step_index += 1
        self.state.record_id = str(record.get("record_id", f"step_{self.state.step_index}"))
        self.state.water_source_label = str(record.get("water_source", "Cooling Tower Blowdown"))
        self.state.active_source = str(record.get("provenance", "SYNTHETIC DEMO"))
        self.state.active_scenario = scenario_id

        # 1. Sensor validation
        sensors, val_alerts = self.validator.validate_record(
            record=record,
            thresholds_cfg=self.thresholds_cfg,
            mode=self.state.mode,
        )
        self.state.sensors = sensors

        for a in val_alerts:
            self.state.alerts.insert(0, AlertItem(timestamp=now_iso, **a))
        self.state.alerts = self.state.alerts[:30]

        # 2. Update valid parameter histories for AI trend & anomaly detection
        current_vals = {k: sensors[k].value for k in ("tds_ppm", "water_temp_c", "ph", "turbidity_ntu") if k in sensors}
        anom_res = detect_anomalies(current_vals, self._param_history)

        if sensors["tds_ppm"].value is not None and sensors["tds_ppm"].health in ("OK", "SUSPECT"):
            self._valid_tds_history.append(float(sensors["tds_ppm"].value))
            self._valid_tds_history = self._valid_tds_history[-200:]

        for k in ("tds_ppm", "water_temp_c", "ph", "turbidity_ntu"):
            s = sensors.get(k)
            if s is not None and s.value is not None and s.health != "FAILED":
                self._param_history[k].append(float(s.value))
                self._param_history[k] = self._param_history[k][-100:]

        pred_res = predict_tds_trend(self._valid_tds_history)
        ai_state = AIAnalysisState(
            **pred_res,
            is_anomaly=bool(anom_res["is_anomaly"]),
            anomaly_score=anom_res["anomaly_score"],
            anomaly_features=list(anom_res["anomaly_features"]),
            anomaly_explanation=str(anom_res["anomaly_explanation"]),
        )
        self.state.ai = ai_state

        if ai_state.is_anomaly:
            self.state.alerts.insert(0, AlertItem(
                timestamp=now_iso,
                severity="WARN",
                code="ANOMALY_DETECTED",
                message=ai_state.anomaly_explanation,
            ))
            self.state.alerts = self.state.alerts[:30]

        # 1b. Update Analog pH Sensor Status (analog voltage, calibration, connection, validity)
        ph_s = sensors.get("ph")
        ph_cfg = self.thresholds_cfg.get("parameters", {}).get("ph", {})
        ph_calibrated = self.state.ph_sensor.calibration_status == "CALIBRATED"
        raw_v = record.get("ph_voltage_v")
        if ph_s and ph_s.value is not None:
            # 3.3V-safe conditioned analog output estimate: ~1.65V at pH 7.0, ±0.177V/pH
            est_v = round(max(0.05, min(3.25, 1.65 + (7.0 - float(ph_s.value)) * 0.177)), 3)
            analog_v = float(raw_v) if raw_v is not None else est_v
            conn_st = "ESP32 LIVE" if self.state.mode == "ESP32_LIVE" else "CONNECTED (SIMULATED)"
            validity = "UNCALIBRATED" if not ph_calibrated else ("VALID" if ph_s.health == "OK" else ph_s.health)
        else:
            analog_v = None
            conn_st = "DISCONNECTED"
            validity = "DISCONNECTED"

        self.state.ph_sensor = PhSensorStatus(
            ownership="PROPOSED PHYSICAL (NOT YET ACQUIRED)",
            adc_pin=str(ph_cfg.get("adc_pin", self.state.ph_sensor.adc_pin)),
            analog_voltage_v=analog_v,
            calibration_status=self.state.ph_sensor.calibration_status,
            calibration_date=self.state.ph_sensor.calibration_date,
            calibration_buffers=self.state.ph_sensor.calibration_buffers,
            temp_compensation_enabled=self.state.ph_sensor.temp_compensation_enabled,
            connection_status=conn_st,
            reading_validity=validity,
            measurement_timestamp=str(record.get("timestamp", now_iso)),
        )

        # 3. Decision engine (5-Stage: Hard Safety Rules FIRST, ML caution only)
        decision = make_decision(sensors, ai_state, self.thresholds_cfg, ph_calibrated=ph_calibrated)
        self.state.decision = decision

        # 4. Treatment + mandatory post-treatment retest (if route == TREAT)
        sys_cfg_step = self.system_cfg
        if force_retest_fail_override is not None:
            sys_cfg_step = {
                **self.system_cfg,
                "treatment": {
                    **self.system_cfg.get("treatment", {}),
                    "force_retest_fail": force_retest_fail_override,
                },
            }

        flow_val = sensors["flow_lpm"].value if "flow_lpm" in sensors else None
        dt_min = float(self.system_cfg.get("system", {}).get("step_duration_minutes", 1.0))
        step_blowdown_l = (
            float(flow_val) if (flow_val is not None and flow_val >= 0)
            else float(self.system_cfg.get("cooling_baseline", {}).get("blowdown_flow_lpm", 10.0))
        ) * dt_min

        treat_state, approved_retest_l, rejected_retest_l, ro_concentrate_l = run_treatment_step(
            prev=self.state.treatment,
            decision_route=decision.route,
            sensors=sensors,
            system_cfg=sys_cfg_step,
            thresholds_cfg=self.thresholds_cfg,
            inflow_l=step_blowdown_l if decision.route == "TREAT" else 0.0,
        )
        self.state.treatment = treat_state

        # 5. Valve interlocks (derived strictly from decision + retest + tank levels)
        phys_relay_enabled = bool(self.system_cfg.get("hardware", {}).get("physical_relay_control_enabled", False))
        valves, ilock_events = apply_valve_interlocks(
            current_valves=self.state.valves,
            requested_route=decision.route,
            retest_outcome=treat_state.retest_result,
            tanks=self.state.tanks,
            physical_relay_enabled=phys_relay_enabled,
        )
        self.state.valves = valves
        if ilock_events:
            self.state.interlock_events = (ilock_events + self.state.interlock_events)[:40]

        # 5b. Populate structured Decision Gateway state (for 3D Gateway & prominent UI panel)
        has_failed_sensor = any(s.health == "FAILED" for s in sensors.values())
        has_suspect_sensor = any(s.health == "SUSPECT" for s in sensors.values())
        val_status = "FAILED" if has_failed_sensor else ("WARNING" if has_suspect_sensor else "PASSED")
        rules_status = (
            "BLOCKED" if decision.outcome == "HOLD"
            else ("FAILED" if decision.outcome == "RED" else ("WARNING" if decision.outcome == "AMBER" else "PASSED"))
        )
        self.state.gateway = DecisionGatewayState(
            sensor_data_received="YES",
            data_validation_status=val_status,
            historical_dataset_status=f"LOADED ({self.state.active_source})",
            ai_analysis_status="COMPLETED" if ai_state.prediction_status == "READY" else "WARMING UP (TREND ACTIVE)",
            safety_rules_status=rules_status,
            decision_code=decision.decision_code,
            decision_label=decision.decision_label,
            authorisation_status=decision.authorisation_status,
            explanation=decision.summary,
            collection_tank_held=(decision.decision_code == "HOLD_FOR_VALIDATION"),
            reuse_valve_status=f"{valves['reuse_valve'].state} – SIMULATED" if valves['reuse_valve'].state == "OPEN" else "CLOSED",
            treatment_valve_status=f"{valves['treat_valve'].state} – SIMULATED" if valves['treat_valve'].state == "OPEN" else "CLOSED",
            reject_valve_status=f"{valves['reject_valve'].state} – SIMULATED" if valves['reject_valve'].state == "OPEN" else "CLOSED",
            timestamp=now_iso,
        )

        # 6. Mass balance & tank volume update
        new_tanks, streams, mb, step_vols = step_mass_balance(
            tanks=self.state.tanks,
            valves=valves,
            measured_flow_lpm=flow_val,
            approved_retest_l=approved_retest_l,
            rejected_retest_l=rejected_retest_l,
            ro_concentrate_l=ro_concentrate_l,
            system_cfg=self.system_cfg,
        )
        self.state.tanks = new_tanks
        self.state.streams = streams
        self.state.mass_balance = mb
        self.state.pumps = derive_pumps(valves, streams)

        # 7. Analytics update
        self.state.analytics = update_analytics(
            prev=self.state.analytics,
            step_volumes=step_vols,
            flow_provenance=streams.flow_provenance,
            system_cfg=self.system_cfg,
        )

        # 8. Replay & hardware status sync
        self.state.replay.current_index = self.replay_source.index
        self.state.replay.total_records = self.replay_source.total
        self.state.replay.dataset_name = self.replay_source.dataset_name
        self.state.replay.provenance = self.replay_source.provenance
        self.state.hardware_status.physical_relay_control_enabled = phys_relay_enabled
        self.state.hardware_status.esp32_last_seen = self.esp32_source.last_seen
        self.state.hardware_status.esp32_device_id = self.esp32_source.last_device_id
        self.state.hardware_status.mqtt_connected = self.esp32_source.mqtt_connected

        # 9. History ring buffer
        self.state.history.append(HistoryPoint(
            step=self.state.step_index,
            timestamp=str(record.get("timestamp", now_iso)),
            tds_ppm=sensors["tds_ppm"].value,
            predicted_tds_ppm=ai_state.predicted_tds_next,
            water_temp_c=sensors["water_temp_c"].value,
            ambient_temp_c=sensors["ambient_temp_c"].value,
            relative_humidity_pct=sensors["relative_humidity_pct"].value,
            ph=sensors["ph"].value,
            turbidity_ntu=sensors["turbidity_ntu"].value,
            decision=decision.outcome,
            recovery_pct=self.state.analytics.recovery_pct,
            provenance=self.state.active_source,
        ))
        self.state.history = self.state.history[-120:]

        # 10. Persist decision log to SQLite
        self.repo.insert_log(
            timestamp=str(record.get("timestamp", now_iso)),
            record_id=self.state.record_id,
            mode=self.state.mode,
            provenance=self.state.active_source,
            sensors_dict={k: v.model_dump() for k, v in sensors.items()},
            rules_list=[r.model_dump() for r in decision.rules],
            ai_dict=ai_state.model_dump(),
            decision=decision.outcome,
            route=decision.route,
            explanation=decision.summary,
            valves_dict={k: v.model_dump() for k, v in valves.items()},
        )

        return self.state

    async def broadcast_state(self) -> None:
        await self.broadcaster.broadcast({"type": "state", "data": self.state.model_dump()})

    async def _replay_loop(self) -> None:
        while self.state.replay.status == "PLAYING" and self.state.mode == "DATASET_SIMULATION":
            delay_s = max(0.04, (self.state.replay.interval_ms / 1000.0) / max(0.1, self.state.replay.speed))
            await asyncio.sleep(delay_s)
            if self.state.replay.status != "PLAYING":
                break
            async with self._lock:
                rec = self.replay_source.next_reading()
                if rec is None:
                    self.state.replay.status = "COMPLETED"
                    await self.broadcast_state()
                    break
                self._process_record_sync(rec)
                await self.broadcast_state()

    async def replay_start(self) -> SimulationState:
        async with self._lock:
            self.state.mode = "DATASET_SIMULATION"
            if self.replay_source.index >= self.replay_source.total:
                self.replay_source.reset()
            self.state.replay.status = "PLAYING"
            await self.broadcast_state()
            if self._replay_task is None or self._replay_task.done():
                self._replay_task = asyncio.create_task(self._replay_loop())
            return self.state

    async def replay_pause(self) -> SimulationState:
        async with self._lock:
            self.state.replay.status = "PAUSED"
            await self.broadcast_state()
            return self.state

    async def replay_resume(self) -> SimulationState:
        return await self.replay_start()

    async def replay_reset(self) -> SimulationState:
        async with self._lock:
            self.state.replay.status = "PAUSED"
            self.replay_source.reset()
            self.validator.reset()
            self._valid_tds_history.clear()
            for v in self._param_history.values():
                v.clear()
            self.state = self._build_initial_state()
            first = self.replay_source.next_reading()
            if first is not None:
                self._process_record_sync(first)
            await self.broadcast_state()
            return self.state

    async def replay_next(self) -> SimulationState:
        async with self._lock:
            self.state.replay.status = "PAUSED"
            rec = self.replay_source.next_reading()
            if rec is not None:
                self._process_record_sync(rec)
            else:
                self.state.replay.status = "COMPLETED"
            await self.broadcast_state()
            return self.state

    async def replay_prev(self) -> SimulationState:
        async with self._lock:
            self.state.replay.status = "PAUSED"
            rec = self.replay_source.prev_reading()
            if rec is not None:
                self._process_record_sync(rec)
            await self.broadcast_state()
            return self.state

    async def replay_seek(self, index: int) -> SimulationState:
        async with self._lock:
            self.state.replay.status = "PAUSED"
            rec = self.replay_source.seek(index)
            if rec is not None:
                self._process_record_sync(rec)
            await self.broadcast_state()
            return self.state

    async def replay_speed(self, speed: float, interval_ms: Optional[int] = None) -> SimulationState:
        async with self._lock:
            self.state.replay.speed = max(0.25, min(50.0, float(speed)))
            if interval_ms is not None:
                self.state.replay.interval_ms = max(50, min(10000, int(interval_ms)))
            await self.broadcast_state()
            return self.state

    async def load_synthetic(self) -> SimulationState:
        async with self._lock:
            self.replay_source = SyntheticSource(self.thresholds_cfg, seed=42)
            self.last_validation_report = dict(self.replay_source.validation_report)
        return await self.replay_reset()

    def handle_upload(self, filename: str, content: bytes) -> Dict[str, Any]:
        UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
        safe_name = Path(filename).name
        upload_id = f"{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}_{safe_name}"
        dest = UPLOADS_DIR / upload_id
        dest.write_bytes(content)
        self._uploaded_files[upload_id] = dest

        df = load_dataframe(dest)
        inspection = inspect_dataframe(df, safe_name)
        suggested = suggest_mapping(inspection["columns"])
        return {
            "upload_id": upload_id,
            "inspection": inspection,
            "suggested_mapping": suggested,
            "presets": list_presets(),
        }

    async def apply_dataset_mapping(
        self, upload_id: str, mapping: Dict[str, Optional[str]], impute_missing: bool = False
    ) -> Dict[str, Any]:
        path = self._uploaded_files.get(upload_id) or (UPLOADS_DIR / upload_id)
        if not path.exists():
            raise FileNotFoundError(f"Uploaded file '{upload_id}' not found.")
        df = load_dataframe(path)
        records, report = validate_and_prepare(
            df=df,
            mapping=mapping,
            thresholds_cfg=self.thresholds_cfg,
            provenance="HISTORICAL DATASET",
            impute_missing=impute_missing,
        )
        async with self._lock:
            self.replay_source = DatasetReplaySource(
                records=records,
                dataset_name=path.name,
                provenance="HISTORICAL DATASET",
                validation_report=report,
            )
            self.last_validation_report = report
        await self.replay_reset()
        return {"validation_report": report, "record_count": len(records), "state": self.state.model_dump()}

    async def run_scenario(self, scenario_id: str) -> SimulationState:
        rec, force_fail = build_scenario_record(scenario_id)
        async with self._lock:
            self.state.replay.status = "PAUSED"
            self.state.mode = "DATASET_SIMULATION"
            self.validator.reset()
            self._process_record_sync(rec, force_retest_fail_override=force_fail, scenario_id=scenario_id)
            await self.broadcast_state()
            return self.state

    async def apply_what_if(
        self,
        tds_ppm: Optional[float],
        ph: Optional[float],
        water_temp_c: Optional[float],
        ambient_temp_c: Optional[float],
        relative_humidity_pct: Optional[float],
        force_retest_fail: bool = False,
    ) -> SimulationState:
        rec = {
            "record_id": f"whatif_{self.state.step_index + 1}",
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "values": {
                "tds_ppm": tds_ppm,
                "water_temp_c": water_temp_c,
                "ambient_temp_c": ambient_temp_c,
                "relative_humidity_pct": relative_humidity_pct,
                "ph": ph,
                "turbidity_ntu": 2.2 if (tds_ppm is not None and tds_ppm <= 450) else 8.5,
                "flow_lpm": 10.0,
            },
            "imputed_fields": [],
            "water_source": "Interactive What-If Simulation",
            "provenance": "SYNTHETIC DEMO",
        }
        async with self._lock:
            self.state.replay.status = "PAUSED"
            self.state.mode = "DATASET_SIMULATION"
            self.validator.reset()
            self._process_record_sync(rec, force_retest_fail_override=force_retest_fail, scenario_id="what_if")
            await self.broadcast_state()
            return self.state

    async def set_mode(self, mode: str) -> SimulationState:
        mode_u = mode.upper()
        if mode_u not in ("DATASET_SIMULATION", "ESP32_LIVE"):
            raise ValueError("Mode must be DATASET_SIMULATION or ESP32_LIVE.")
        async with self._lock:
            if self.state.mode != mode_u:
                self.validator.reset()
            self.state.mode = mode_u
            if mode_u == "ESP32_LIVE":
                self.state.replay.status = "PAUSED"
                self.state.active_source = "ESP32 LIVE"
            else:
                self.state.active_source = self.replay_source.provenance
            await self.broadcast_state()
            return self.state

    async def process_live_record(self, rec: Dict[str, Any]) -> SimulationState:
        async with self._lock:
            if self.state.mode != "ESP32_LIVE":
                self.validator.reset()
            self.state.mode = "ESP32_LIVE"
            self.state.replay.status = "PAUSED"
            self._process_record_sync(rec, scenario_id=None)
            await self.broadcast_state()
            return self.state

    async def ingest_esp32(self, payload: Dict[str, Any]) -> SimulationState:
        rec = self.esp32_source.ingest_payload(payload)
        return await self.process_live_record(rec)

    async def update_thresholds(self, new_cfg: Dict[str, Any]) -> Dict[str, Any]:
        saved = save_thresholds(new_cfg)
        async with self._lock:
            self.thresholds_cfg = saved
            self.state.thresholds_label = saved.get("metadata", {}).get(
                "label", "ILLUSTRATIVE DEMO THRESHOLDS — NOT AN INDUSTRY STANDARD"
            )
            await self.broadcast_state()
        return saved

    async def calibrate_ph(self, buffers: Optional[List[str]] = None, temp_comp: bool = True, adc_pin: Optional[str] = None) -> SimulationState:
        async with self._lock:
            self.state.ph_sensor.calibration_status = "CALIBRATED"
            self.state.ph_sensor.calibration_date = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
            if buffers:
                self.state.ph_sensor.calibration_buffers = buffers
            self.state.ph_sensor.temp_compensation_enabled = bool(temp_comp)
            if adc_pin:
                self.state.ph_sensor.adc_pin = adc_pin
                self.thresholds_cfg.setdefault("parameters", {}).setdefault("ph", {})["adc_pin"] = adc_pin
                save_thresholds(self.thresholds_cfg)
            await self.broadcast_state()
            return self.state

    async def invalidate_ph_calibration(self) -> SimulationState:
        async with self._lock:
            self.state.ph_sensor.calibration_status = "UNCALIBRATED"
            self.state.ph_sensor.reading_validity = "UNCALIBRATED"
            # Re-evaluate current record under uncalibrated state so gateway immediately holds!
            cur = self.replay_source.current_reading()
            if cur is not None:
                self._process_record_sync(cur, scenario_id="ph_uncalibrated_hold")
            await self.broadcast_state()
            return self.state

    async def update_system_config(self, new_cfg: Dict[str, Any], confirm_relay_enable: bool = False) -> Dict[str, Any]:
        # Safety: physical relays cannot be enabled unless explicit confirmation is passed
        hw = new_cfg.setdefault("hardware", {})
        if hw.get("physical_relay_control_enabled", False) and not confirm_relay_enable:
            hw["physical_relay_control_enabled"] = False
        save_system_config(new_cfg)
        async with self._lock:
            self.system_cfg = new_cfg
            self.state.hardware_status.physical_relay_control_enabled = bool(
                hw.get("physical_relay_control_enabled", False)
            )
            await self.broadcast_state()
        return new_cfg
