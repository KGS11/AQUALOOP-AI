"""Single Source of Truth: SimulationState and WebSocket broadcast manager."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import asyncio
from pydantic import BaseModel, Field


class SensorReadingState(BaseModel):
    key: str
    display_name: str
    value: Optional[float] = None
    unit: str
    provenance: str = "SYNTHETIC DEMO"  # HISTORICAL DATASET | SYNTHETIC DEMO | ESP32 LIVE | NOT AVAILABLE
    health: str = "NOT_INSTALLED"       # OK | SUSPECT | FAILED | NOT_INSTALLED
    hardware_type: str = "VIRTUAL"      # PHYSICAL | VIRTUAL
    installed: bool = False
    imputed: bool = False
    note: str = ""


class RuleEvaluation(BaseModel):
    rule_id: str
    parameter: str
    status: str  # PASS | WARN | FAIL | MISSING_REQUIRED | MISSING_OPTIONAL
    measured: Optional[float] = None
    limit_text: str = ""
    required: bool = False
    reason: str = ""


class AIAnalysisState(BaseModel):
    trend_mean_tds: Optional[float] = None
    trend_slope_tds_per_step: Optional[float] = None
    trend_volatility_tds: Optional[float] = None
    predicted_tds_next: Optional[float] = None
    prediction_lower: Optional[float] = None
    prediction_upper: Optional[float] = None
    prediction_status: str = "INSUFFICIENT_DATA"  # READY | INSUFFICIENT_DATA
    model_engine: str = "numpy_ridge_fallback"
    validation_mae: Optional[float] = None
    validation_rmse: Optional[float] = None
    validation_samples: int = 0
    is_anomaly: bool = False
    anomaly_score: Optional[float] = None
    anomaly_features: List[str] = Field(default_factory=list)
    anomaly_explanation: str = "No anomaly detected."
    ml_caution: bool = False
    ml_caution_reason: str = ""


class DecisionState(BaseModel):
    outcome: str = "AMBER"       # GREEN | AMBER | RED | HOLD
    route: str = "HOLD"          # REUSE | TREAT | REJECT | HOLD
    decision_code: str = "HOLD_FOR_VALIDATION"  # ROUTE_A_REUSE | ROUTE_B_TREAT | ROUTE_C_REJECT | HOLD_FOR_VALIDATION
    decision_label: str = "HOLD FOR VALIDATION — WATER ISOLATED"
    authorisation_status: str = "BLOCKED / HELD"  # AUTHORISED | BLOCKED / HELD
    hard_rule_outcome: str = "HOLD"
    ml_caution_applied: bool = False
    summary: str = "Awaiting valid sensor readings and gateway authorisation."
    explanation_bullets: List[str] = Field(default_factory=list)
    missing_measurements: List[str] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    rules: List[RuleEvaluation] = Field(default_factory=list)
    timestamp: str = ""


class PhSensorStatus(BaseModel):
    ownership: str = "PROPOSED PHYSICAL (NOT YET ACQUIRED)"
    adc_pin: str = "GPIO35 (ADC1_CH7)"
    analog_voltage_v: Optional[float] = None
    voltage_safety_note: str = "Verify analog output <= 3.3V (never assume 5V output is safe for ESP32 ADC)."
    calibration_status: str = "CALIBRATED"  # CALIBRATED | UNCALIBRATED
    calibration_date: str = Field(default_factory=lambda: datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"))
    calibration_buffers: List[str] = Field(default_factory=lambda: ["pH 4.01", "pH 7.00", "pH 10.01"])
    temp_compensation_enabled: bool = True
    connection_status: str = "CONNECTED (SIMULATED)"  # CONNECTED (SIMULATED) | DISCONNECTED | ESP32 LIVE
    reading_validity: str = "VALID"  # VALID | INVALID | DISCONNECTED | UNCALIBRATED
    measurement_timestamp: str = ""


class DecisionGatewayState(BaseModel):
    sensor_data_received: str = "YES"
    data_validation_status: str = "PASSED"  # PASSED | WARNING | FAILED
    historical_dataset_status: str = "LOADED (SYNTHETIC DEMO)"
    ai_analysis_status: str = "WARMING UP"  # COMPLETED | WARMING UP
    safety_rules_status: str = "PASSED"  # PASSED | WARNING | FAILED | BLOCKED
    decision_code: str = "HOLD_FOR_VALIDATION"
    decision_label: str = "HOLD FOR VALIDATION"
    authorisation_status: str = "BLOCKED / HELD"
    explanation: str = ""
    collection_tank_held: bool = True
    reuse_valve_status: str = "CLOSED"
    treatment_valve_status: str = "CLOSED"
    reject_valve_status: str = "CLOSED"
    timestamp: str = ""


class ValveState(BaseModel):
    id: str
    label: str
    state: str = "CLOSED"  # OPEN | CLOSED | TRANSITIONING
    route: str = ""
    physical_relay_enabled: bool = False


class PumpState(BaseModel):
    id: str
    label: str
    running: bool = False
    flow_lpm: float = 0.0
    hardware_type: str = "VIRTUAL"


class TankState(BaseModel):
    id: str
    label: str
    volume_l: float
    capacity_l: float
    level_pct: float
    status: str = "NORMAL"  # NORMAL | HIGH_WARN | LOW_WARN


class TreatmentState(BaseModel):
    active: bool = False
    stage: str = "IDLE"  # IDLE | FILTRATION | RO | RETEST | COMPLETED_PASS | COMPLETED_FAIL
    steps_remaining: int = 0
    filtration_enabled: bool = True
    ro_enabled: bool = True
    input_tds_ppm: Optional[float] = None
    post_filtration_tds_ppm: Optional[float] = None
    post_ro_tds_ppm: Optional[float] = None
    input_turbidity_ntu: Optional[float] = None
    post_filtration_turbidity_ntu: Optional[float] = None
    permeate_l: float = 0.0
    concentrate_reject_l: float = 0.0
    retest_result: str = "NONE"  # NONE | PASS | FAIL
    retest_explanation: str = ""
    force_retest_fail: bool = False


class StreamFlowsState(BaseModel):
    circulating_lpm: float = 600.0
    evaporation_lpm: float = 14.0
    drift_lpm: float = 0.5
    blowdown_lpm: float = 10.0
    freshwater_makeup_lpm: float = 24.5
    reuse_return_lpm: float = 0.0
    treatment_in_lpm: float = 0.0
    ro_permeate_lpm: float = 0.0
    ro_concentrate_lpm: float = 0.0
    reject_in_lpm: float = 0.0
    flow_provenance: str = "SIMULATED"  # MEASURED | SIMULATED
    heat_load_kw: float = 450.0


class MassBalanceState(BaseModel):
    inflow_l: float = 0.0
    outflow_l: float = 0.0
    delta_storage_l: float = 0.0
    residual_l: float = 0.0
    tolerance_l: float = 0.5
    balanced: bool = True
    missing_inputs: List[str] = Field(default_factory=list)
    formula: str = "Inflow (Makeup + Reuse Return) = Outflow (Evaporation + Drift + Reject) + ΔStorage"
    status_text: str = "Balanced within tolerance"


class AnalyticsState(BaseModel):
    total_collected_l: float = 0.0
    total_freshwater_makeup_l: float = 0.0
    baseline_freshwater_l: float = 0.0
    evaporation_l: float = 0.0
    total_blowdown_l: float = 0.0
    routed_reuse_l: float = 0.0
    routed_treatment_l: float = 0.0
    approved_after_retest_l: float = 0.0
    rejected_l: float = 0.0
    recovery_pct: float = 0.0
    freshwater_saved_pct: float = 0.0
    avoided_discharge_l: float = 0.0
    treatment_energy_kwh: Optional[float] = 0.0
    energy_status: str = "SIMULATED (configured specific energy kWh/m³)"
    provenance: str = "SIMULATED"
    baseline_note: str = "Baseline assumes 0% blowdown recovery (all evaporation + drift + blowdown supplied by freshwater makeup)."
    disclaimer: str = "Simulated against a stated baseline, not experimentally validated."


class ReplayState(BaseModel):
    status: str = "PAUSED"  # IDLE | PLAYING | PAUSED | COMPLETED
    current_index: int = 0
    total_records: int = 0
    speed: float = 1.0
    interval_ms: int = 1200
    dataset_name: str = "synthetic_demo.csv"
    provenance: str = "SYNTHETIC DEMO"


class AlertItem(BaseModel):
    timestamp: str
    severity: str  # INFO | WARN | CRITICAL
    code: str
    message: str


class InterlockEvent(BaseModel):
    timestamp: str
    event: str
    details: str


class HistoryPoint(BaseModel):
    step: int
    timestamp: str
    tds_ppm: Optional[float] = None
    predicted_tds_ppm: Optional[float] = None
    water_temp_c: Optional[float] = None
    ambient_temp_c: Optional[float] = None
    relative_humidity_pct: Optional[float] = None
    ph: Optional[float] = None
    turbidity_ntu: Optional[float] = None
    decision: str = "AMBER"
    recovery_pct: float = 0.0
    provenance: str = "SYNTHETIC DEMO"


class HardwareStatusState(BaseModel):
    physical_relay_control_enabled: bool = False
    relay_safety_note: str = "Physical relay actuation is DISABLED by default. Software interlocks active."
    esp32_last_seen: Optional[str] = None
    esp32_device_id: Optional[str] = None
    mqtt_enabled: bool = False
    mqtt_connected: bool = False
    owned_hardware: List[Dict[str, str]] = Field(default_factory=lambda: [
        {"name": "ESP32 Development Board", "role": "Central microcontroller & Wi-Fi/telemetry acquisition", "status": "OWNED (PHYSICAL)"},
        {"name": "TDS Meter V1.0 Module + Probe", "role": "Dissolved solids sensing in collection/monitoring tank", "status": "OWNED (PHYSICAL)"},
        {"name": "Waterproof Temperature Probe (likely DS18B20)", "role": "Water temperature sensing (model/pinout unconfirmed)", "status": "OWNED (PHYSICAL)"},
        {"name": "DHT11 Temperature/Humidity Module", "role": "Ambient air temperature & relative humidity", "status": "OWNED (PHYSICAL)"},
        {"name": "Two-Channel Relay Module", "role": "Control interface (actuation DISABLED by default)", "status": "OWNED (PHYSICAL)"},
        {"name": "Single-Channel Relay Module", "role": "Control interface (actuation DISABLED by default)", "status": "OWNED (PHYSICAL)"},
        {"name": "Breadboard, Jumper Wires, Resistors, USB Cable", "role": "Prototyping & power/data wiring", "status": "OWNED (PHYSICAL)"},
    ])
    virtual_equipment: List[Dict[str, str]] = Field(default_factory=lambda: [
        {"name": "pH Sensor", "role": "Optional virtual/dataset input (NOT physically owned)", "status": "VIRTUAL / NOT INSTALLED"},
        {"name": "Turbidity Sensor", "role": "Optional virtual/dataset input (NOT physically owned)", "status": "VIRTUAL / NOT INSTALLED"},
        {"name": "Flow Meter", "role": "Optional virtual/dataset input (NOT physically owned)", "status": "VIRTUAL / NOT INSTALLED"},
        {"name": "Cooling Tower, Pumps, Automated Valves, Filtration & RO Plant, Tanks", "role": "Digital-twin simulated facility equipment", "status": "VIRTUAL / PROPOSED"},
    ])


class SimulationState(BaseModel):
    version: int = 0
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    mode: str = "DATASET_SIMULATION"  # DATASET_SIMULATION | ESP32_LIVE
    active_source: str = "SYNTHETIC DEMO"
    step_index: int = 0
    record_id: str = "init"
    water_source_label: str = "Cooling Tower Blowdown"
    active_scenario: Optional[str] = None
    thresholds_label: str = "ILLUSTRATIVE DEMO THRESHOLDS — NOT AN INDUSTRY STANDARD"

    sensors: Dict[str, SensorReadingState] = Field(default_factory=dict)
    ph_sensor: PhSensorStatus = Field(default_factory=PhSensorStatus)
    ai: AIAnalysisState = Field(default_factory=AIAnalysisState)
    decision: DecisionState = Field(default_factory=DecisionState)
    gateway: DecisionGatewayState = Field(default_factory=DecisionGatewayState)
    valves: Dict[str, ValveState] = Field(default_factory=dict)
    pumps: Dict[str, PumpState] = Field(default_factory=dict)
    tanks: Dict[str, TankState] = Field(default_factory=dict)
    treatment: TreatmentState = Field(default_factory=TreatmentState)
    streams: StreamFlowsState = Field(default_factory=StreamFlowsState)
    mass_balance: MassBalanceState = Field(default_factory=MassBalanceState)
    analytics: AnalyticsState = Field(default_factory=AnalyticsState)
    replay: ReplayState = Field(default_factory=ReplayState)
    alerts: List[AlertItem] = Field(default_factory=list)
    interlock_events: List[InterlockEvent] = Field(default_factory=list)
    history: List[HistoryPoint] = Field(default_factory=list)
    hardware_status: HardwareStatusState = Field(default_factory=HardwareStatusState)


class StateBroadcaster:
    """Manages connected WebSocket clients and pushes authoritative state snapshots."""

    def __init__(self) -> None:
        self._connections: List[Any] = []
        self._lock = asyncio.Lock()

    async def connect(self, websocket: Any) -> None:
        await websocket.accept()
        async with self._lock:
            self._connections.append(websocket)

    async def disconnect(self, websocket: Any) -> None:
        async with self._lock:
            if websocket in self._connections:
                self._connections.remove(websocket)

    async def broadcast(self, payload: Dict[str, Any]) -> None:
        async with self._lock:
            clients = list(self._connections)
        dead = []
        for ws in clients:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                for ws in dead:
                    if ws in self._connections:
                        self._connections.remove(ws)
