"""FastAPI backend for AquaLoop AI (REST + WebSocket single source of truth)."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any, Dict, Optional
import asyncio

from fastapi import FastAPI, File, Header, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel

from backend.controller import AquaLoopController
from backend.dataset.column_mapper import list_presets, save_preset
from backend.simulation.scenarios import list_scenarios

controller = AquaLoopController()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    controller.attach_loop(asyncio.get_running_loop())
    try:
        yield
    finally:
        controller.shutdown()


app = FastAPI(
    title="AquaLoop AI Backend",
    description="Adaptive Water Recovery Intelligence for Data Centre Cooling Systems (Hackathon Prototype)",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class SeekRequest(BaseModel):
    index: int


class SpeedRequest(BaseModel):
    speed: float = 1.0
    interval_ms: Optional[int] = None


class MappingApplyRequest(BaseModel):
    upload_id: str
    mapping: Dict[str, Optional[str]]
    impute_missing: bool = False


class PresetRequest(BaseModel):
    name: str
    mapping: Dict[str, Optional[str]]


class ModeRequest(BaseModel):
    mode: str


class IngestRequest(BaseModel):
    device_id: Optional[str] = "esp32-node-01"
    timestamp: Optional[str] = None
    tds_ppm: Optional[float] = None
    water_temp_c: Optional[float] = None
    ambient_temp_c: Optional[float] = None
    relative_humidity_pct: Optional[float] = None
    ph: Optional[float] = None
    ph_voltage_v: Optional[float] = None
    turbidity_ntu: Optional[float] = None
    flow_lpm: Optional[float] = None
    water_source: Optional[str] = None


class PhCalibrationRequest(BaseModel):
    buffers: list[str] = ["pH 4.01", "pH 7.00", "pH 10.01"]
    temp_compensation_enabled: bool = True
    adc_pin: Optional[str] = None


class WhatIfRequest(BaseModel):
    tds_ppm: Optional[float] = 320.0
    ph: Optional[float] = 7.4
    water_temp_c: Optional[float] = 24.5
    ambient_temp_c: Optional[float] = 25.0
    relative_humidity_pct: Optional[float] = 52.0
    force_retest_fail: bool = False


class SystemConfigUpdateRequest(BaseModel):
    config: Dict[str, Any]
    confirm_relay_enable: bool = False


@app.get("/api/health")
async def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "mode": controller.state.mode,
        "active_source": controller.state.active_source,
        "version": controller.state.version,
    }


@app.get("/api/state")
async def get_state() -> Dict[str, Any]:
    return controller.state.model_dump()


@app.websocket("/ws/state")
async def ws_state(websocket: WebSocket) -> None:
    await controller.broadcaster.connect(websocket)
    try:
        # Full snapshot immediately on connect
        await websocket.send_json({"type": "state", "data": controller.state.model_dump()})
        while True:
            # Keep connection alive; ignore client pings
            await websocket.receive_text()
    except WebSocketDisconnect:
        await controller.broadcaster.disconnect(websocket)
    except Exception:
        await controller.broadcaster.disconnect(websocket)


# --- Replay Endpoints ---
@app.post("/api/replay/start")
async def replay_start() -> Dict[str, Any]:
    return (await controller.replay_start()).model_dump()


@app.post("/api/replay/pause")
async def replay_pause() -> Dict[str, Any]:
    return (await controller.replay_pause()).model_dump()


@app.post("/api/replay/resume")
async def replay_resume() -> Dict[str, Any]:
    return (await controller.replay_resume()).model_dump()


@app.post("/api/replay/reset")
async def replay_reset() -> Dict[str, Any]:
    return (await controller.replay_reset()).model_dump()


@app.post("/api/replay/next")
async def replay_next() -> Dict[str, Any]:
    return (await controller.replay_next()).model_dump()


@app.post("/api/replay/prev")
async def replay_prev() -> Dict[str, Any]:
    return (await controller.replay_prev()).model_dump()


@app.post("/api/replay/seek")
async def replay_seek(req: SeekRequest) -> Dict[str, Any]:
    return (await controller.replay_seek(req.index)).model_dump()


@app.post("/api/replay/speed")
async def replay_speed(req: SpeedRequest) -> Dict[str, Any]:
    return (await controller.replay_speed(req.speed, req.interval_ms)).model_dump()


@app.post("/api/replay/load-synthetic")
async def load_synthetic() -> Dict[str, Any]:
    return (await controller.load_synthetic()).model_dump()


# --- Dataset Upload / Mapping / Validation ---
@app.post("/api/dataset/upload")
async def dataset_upload(file: UploadFile = File(...)) -> Dict[str, Any]:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename.")
    content = await file.read()
    try:
        return controller.handle_upload(file.filename, content)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/dataset/apply-mapping")
async def dataset_apply_mapping(req: MappingApplyRequest) -> Dict[str, Any]:
    try:
        return await controller.apply_dataset_mapping(req.upload_id, req.mapping, req.impute_missing)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/dataset/presets")
async def get_presets() -> Dict[str, Any]:
    return {"presets": list_presets()}


@app.post("/api/dataset/presets")
async def create_preset(req: PresetRequest) -> Dict[str, Any]:
    return save_preset(req.name, req.mapping)


@app.get("/api/dataset/validation-report")
async def get_validation_report() -> Dict[str, Any]:
    return controller.last_validation_report


# --- Scenarios ---
@app.get("/api/scenarios")
async def get_scenarios() -> Dict[str, Any]:
    return {"scenarios": list_scenarios()}


@app.post("/api/scenarios/{scenario_id}")
async def trigger_scenario(scenario_id: str) -> Dict[str, Any]:
    try:
        return (await controller.run_scenario(scenario_id)).model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/what-if")
async def what_if_simulation(req: WhatIfRequest) -> Dict[str, Any]:
    return (
        await controller.apply_what_if(
            tds_ppm=req.tds_ppm,
            ph=req.ph,
            water_temp_c=req.water_temp_c,
            ambient_temp_c=req.ambient_temp_c,
            relative_humidity_pct=req.relative_humidity_pct,
            force_retest_fail=req.force_retest_fail,
        )
    ).model_dump()


# --- Operating Mode & ESP32 Live Ingest (Mode B) ---
@app.post("/api/mode")
async def change_mode(req: ModeRequest) -> Dict[str, Any]:
    try:
        return (await controller.set_mode(req.mode)).model_dump()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/ingest")
async def ingest_esp32(
    req: IngestRequest,
    x_api_token: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    expected_token = str(controller.system_cfg.get("hardware", {}).get("api_token", "")).strip()
    if expected_token and x_api_token != expected_token:
        raise HTTPException(status_code=401, detail="Invalid or missing X-API-Token.")
    state = await controller.ingest_esp32(req.model_dump())
    return {
        "accepted": True,
        "decision": state.decision.outcome,
        "route": state.decision.route,
        "physical_relay_control_enabled": state.hardware_status.physical_relay_control_enabled,
        "record_id": state.record_id,
    }


# --- Configuration Editors ---
@app.get("/api/config/thresholds")
async def get_thresholds() -> Dict[str, Any]:
    return controller.thresholds_cfg


@app.put("/api/config/thresholds")
async def put_thresholds(cfg: Dict[str, Any]) -> Dict[str, Any]:
    return await controller.update_thresholds(cfg)


@app.get("/api/config/system")
async def get_system_config() -> Dict[str, Any]:
    return controller.system_cfg


@app.put("/api/config/system")
async def put_system_config(req: SystemConfigUpdateRequest) -> Dict[str, Any]:
    return await controller.update_system_config(req.config, req.confirm_relay_enable)


# --- pH Calibration Endpoints (pH 4 / pH 7 / pH 10 Buffers) ---
@app.post("/api/calibration/ph")
async def calibrate_ph(req: PhCalibrationRequest) -> Dict[str, Any]:
    return (await controller.calibrate_ph(req.buffers, req.temp_compensation_enabled, req.adc_pin)).model_dump()


@app.post("/api/calibration/ph/invalidate")
async def invalidate_ph_cal() -> Dict[str, Any]:
    return (await controller.invalidate_ph_calibration()).model_dump()


# --- Decision Logs (SQLite) ---
@app.get("/api/logs")
async def get_logs(limit: int = 100, decision: str = "") -> Dict[str, Any]:
    return {"logs": controller.repo.fetch_logs(limit=limit, decision_filter=decision)}


@app.get("/api/logs/export.csv")
async def export_logs_csv(limit: int = 1000) -> PlainTextResponse:
    csv_text = controller.repo.export_csv(limit=limit)
    return PlainTextResponse(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=aqualoop_decision_logs.csv"},
    )
