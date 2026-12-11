/** Shared TypeScript interfaces mirroring backend SimulationState (Single Source of Truth). */

export interface SensorReadingState {
  key: string;
  display_name: string;
  value: number | null;
  unit: string;
  provenance: string;
  health: "OK" | "SUSPECT" | "FAILED" | "NOT_INSTALLED";
  hardware_type: "PHYSICAL" | "PROPOSED_PHYSICAL" | "VIRTUAL";
  installed: boolean;
  imputed: boolean;
  note: string;
}

export interface RuleEvaluation {
  rule_id: string;
  parameter: string;
  status: string;
  measured: number | null;
  limit_text: string;
  required: boolean;
  reason: string;
}

export interface AIAnalysisState {
  trend_mean_tds: number | null;
  trend_slope_tds_per_step: number | null;
  trend_volatility_tds: number | null;
  predicted_tds_next: number | null;
  prediction_lower: number | null;
  prediction_upper: number | null;
  prediction_status: string;
  model_engine: string;
  validation_mae: number | null;
  validation_rmse: number | null;
  validation_samples: number;
  is_anomaly: boolean;
  anomaly_score: number | null;
  anomaly_features: string[];
  anomaly_explanation: string;
  ml_caution: boolean;
  ml_caution_reason: string;
}

export interface DecisionState {
  outcome: "GREEN" | "AMBER" | "RED" | "HOLD";
  route: "REUSE" | "TREAT" | "REJECT" | "HOLD";
  decision_code: "ROUTE_A_REUSE" | "ROUTE_B_TREAT" | "ROUTE_C_REJECT" | "HOLD_FOR_VALIDATION";
  decision_label: string;
  authorisation_status: string;
  hard_rule_outcome: string;
  ml_caution_applied: boolean;
  summary: string;
  explanation_bullets: string[];
  missing_measurements: string[];
  warnings: string[];
  rules: RuleEvaluation[];
  timestamp: string;
}

export interface PhSensorStatus {
  ownership: string;
  adc_pin: string;
  analog_voltage_v: number | null;
  voltage_safety_note: string;
  calibration_status: string;
  calibration_date: string;
  calibration_buffers: string[];
  temp_compensation_enabled: boolean;
  connection_status: string;
  reading_validity: string;
  measurement_timestamp: string;
}

export interface DecisionGatewayState {
  sensor_data_received: string;
  data_validation_status: string;
  historical_dataset_status: string;
  ai_analysis_status: string;
  safety_rules_status: string;
  decision_code: string;
  decision_label: string;
  authorisation_status: string;
  explanation: string;
  collection_tank_held: boolean;
  reuse_valve_status: string;
  treatment_valve_status: string;
  reject_valve_status: string;
  timestamp: string;
}

export interface ValveState {
  id: string;
  label: string;
  state: "OPEN" | "CLOSED" | "TRANSITIONING";
  route: string;
  physical_relay_enabled: boolean;
}

export interface PumpState {
  id: string;
  label: string;
  running: boolean;
  flow_lpm: number;
  hardware_type: string;
}

export interface TankState {
  id: string;
  label: string;
  volume_l: number;
  capacity_l: number;
  level_pct: number;
  status: string;
}

export interface TreatmentState {
  active: boolean;
  stage: string;
  steps_remaining: number;
  filtration_enabled: boolean;
  ro_enabled: boolean;
  input_tds_ppm: number | null;
  post_filtration_tds_ppm: number | null;
  post_ro_tds_ppm: number | null;
  input_turbidity_ntu: number | null;
  post_filtration_turbidity_ntu: number | null;
  permeate_l: number;
  concentrate_reject_l: number;
  retest_result: "NONE" | "PASS" | "FAIL";
  retest_explanation: string;
  force_retest_fail: boolean;
}

export interface StreamFlowsState {
  circulating_lpm: number;
  evaporation_lpm: number;
  drift_lpm: number;
  blowdown_lpm: number;
  freshwater_makeup_lpm: number;
  reuse_return_lpm: number;
  treatment_in_lpm: number;
  ro_permeate_lpm: number;
  ro_concentrate_lpm: number;
  reject_in_lpm: number;
  flow_provenance: string;
  heat_load_kw: number;
}

export interface MassBalanceState {
  inflow_l: number;
  outflow_l: number;
  delta_storage_l: number;
  residual_l: number;
  tolerance_l: number;
  balanced: boolean;
  missing_inputs: string[];
  formula: string;
  status_text: string;
}

export interface AnalyticsState {
  total_collected_l: number;
  total_freshwater_makeup_l: number;
  baseline_freshwater_l: number;
  evaporation_l: number;
  total_blowdown_l: number;
  routed_reuse_l: number;
  routed_treatment_l: number;
  approved_after_retest_l: number;
  rejected_l: number;
  recovery_pct: number;
  freshwater_saved_pct: number;
  avoided_discharge_l: number;
  treatment_energy_kwh: number | null;
  energy_status: string;
  provenance: string;
  baseline_note: string;
  disclaimer: string;
}

export interface ReplayState {
  status: string;
  current_index: number;
  total_records: number;
  speed: number;
  interval_ms: number;
  dataset_name: string;
  provenance: string;
}

export interface SimulationState {
  version: number;
  updated_at: string;
  mode: "DATASET_SIMULATION" | "ESP32_LIVE";
  active_source: string;
  step_index: number;
  record_id: string;
  water_source_label: string;
  active_scenario: string | null;
  thresholds_label: string;
  sensors: Record<string, SensorReadingState>;
  ph_sensor: PhSensorStatus;
  ai: AIAnalysisState;
  decision: DecisionState;
  gateway: DecisionGatewayState;
  valves: Record<string, ValveState>;
  pumps: Record<string, PumpState>;
  tanks: Record<string, TankState>;
  treatment: TreatmentState;
  streams: StreamFlowsState;
  mass_balance: MassBalanceState;
  analytics: AnalyticsState;
  replay: ReplayState;
  alerts: Array<{ timestamp: string; severity: string; code: string; message: string }>;
  interlock_events: Array<{ timestamp: string; event: string; details: string }>;
  history: Array<{
    step: number;
    timestamp: string;
    tds_ppm: number | null;
    predicted_tds_ppm: number | null;
    water_temp_c: number | null;
    ambient_temp_c: number | null;
    relative_humidity_pct: number | null;
    ph: number | null;
    turbidity_ntu: number | null;
    decision: string;
    recovery_pct: number;
    provenance: string;
  }>;
  hardware_status: {
    physical_relay_control_enabled: boolean;
    relay_safety_note: string;
    esp32_last_seen: string | null;
    esp32_device_id: string | null;
    mqtt_enabled: boolean;
    mqtt_connected: boolean;
    owned_hardware: Array<{ name: string; role: string; status: string }>;
    virtual_equipment: Array<{ name: string; role: string; status: string }>;
  };
}
