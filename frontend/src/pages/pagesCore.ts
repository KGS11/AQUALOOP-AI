/** Renderers for Pages 1, 3, 4, 5, 7, 8, 9, 10 (read-only views of SimulationState). */

import type { SimulationState } from "../store/types";
import {
  decisionBadge,
  esc,
  fmtNum,
  healthBadge,
  provenanceBadge,
  renderDecisionGatewayPanel,
  renderSensorCard,
  renderTankCard,
} from "../components/uiHelpers";

export function renderOverviewPage(s: SimulationState): string {
  const bannerCls =
    s.decision.outcome === "GREEN"
      ? "banner-green"
      : s.decision.outcome === "AMBER"
      ? "banner-amber"
      : "banner-red";

  return `
    <div class="banner ${bannerCls}">
      <div>
        <div style="font-weight:700;font-size:14px">${esc(s.decision.summary)}</div>
        <div class="muted">${esc(s.thresholds_label)} · Record: <code>${esc(s.record_id)}</code></div>
      </div>
      <div style="display:flex;gap:6px;align-items:center">
        ${provenanceBadge(s.active_source)}
        ${decisionBadge(s.decision.outcome, s.decision.route)}
      </div>
    </div>

    <div class="grid grid-4" style="margin-bottom:12px">
      <div class="card">
        <div class="muted">Blowdown TDS</div>
        <div class="kpi-val">${fmtNum(s.sensors.tds_ppm?.value, "ppm")}</div>
        ${provenanceBadge(s.sensors.tds_ppm?.provenance ?? "NOT AVAILABLE")}
        ${healthBadge(s.sensors.tds_ppm?.health ?? "NOT_INSTALLED")}
      </div>
      <div class="card">
        <div class="muted">Water Recovery Rate</div>
        <div class="kpi-val">${s.analytics.recovery_pct.toFixed(1)}%</div>
        <span class="badge badge-amber">${esc(s.analytics.provenance)}</span>
      </div>
      <div class="card">
        <div class="muted">Freshwater Saved vs Baseline</div>
        <div class="kpi-val">${s.analytics.freshwater_saved_pct.toFixed(1)}%</div>
        <span class="badge badge-amber">SIMULATED</span>
      </div>
      <div class="card">
        <div class="muted">Mass Balance Check</div>
        <div class="kpi-val">${s.mass_balance.balanced ? "BALANCED" : "WARNING"}</div>
        <span class="badge ${s.mass_balance.balanced ? "badge-green" : "badge-red"}">Residual ${s.mass_balance.residual_l.toFixed(2)} L</span>
      </div>
    </div>

    <div class="grid grid-2" style="margin-bottom:12px">
      <div class="card">
        <h3>TDS Trend & Forecast <span class="badge badge-blue">${esc(s.ai.model_engine)}</span></h3>
        <div class="chart-box"><canvas id="chart-overview-tds"></canvas></div>
      </div>
      <div class="card">
        <h3>Interactive Test Scenarios (A–G, Seeded)</h3>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">
          <button class="btn btn-green btn-sm" data-scenario="good_water_quality">A. Normal → Reuse</button>
          <button class="btn btn-amber btn-sm" data-scenario="ph_out_of_range">B. pH Out of Range</button>
          <button class="btn btn-red btn-sm" data-scenario="high_tds_concentration">C. High TDS → Reject</button>
          <button class="btn btn-red btn-sm" data-scenario="sensor_failure">D. pH Sensor Fail (HOLD)</button>
          <button class="btn btn-amber btn-sm" data-scenario="temp_anomaly">E. Temp Anomaly</button>
          <button class="btn btn-primary btn-sm" data-scenario="retest_pass">F1. Retest PASS</button>
          <button class="btn btn-amber btn-sm" data-scenario="retest_fail">F2. Retest FAIL</button>
          <button class="btn btn-red btn-sm" data-scenario="multiple_sensor_issues">G. Multi-Fault (HOLD)</button>
        </div>
        <div class="muted" style="margin-bottom:8px">Recent Alerts (${s.alerts.length}):</div>
        <div style="max-height:130px;overflow-y:auto">
          ${
            s.alerts.length === 0
              ? `<div class="muted">No active alerts.</div>`
              : s.alerts
                  .slice(0, 6)
                  .map(
                    (a) =>
                      `<div style="margin-bottom:4px"><span class="badge ${a.severity === "CRITICAL" ? "badge-red" : "badge-amber"}">${esc(a.code)}</span> ${esc(a.message)}</div>`
                  )
                  .join("")
          }
        </div>
      </div>
    </div>

    <div class="card">
      <h3>About AquaLoop AI — Scope & Honest Differentiation <span class="badge badge-blue">STUDENT HACKATHON PROTOTYPE</span></h3>
      <p style="margin:4px 0;line-height:1.5">
        <strong>AquaLoop AI</strong> is an intelligent decision-support and 3D digital-twin layer for data-centre cooling water recovery.
        It is <strong>not</strong> a newly invented cooling tower and <strong>not</strong> a complete industrial water-treatment plant.
      </p>
      <p style="margin:4px 0;line-height:1.5" class="muted">
        <strong>Honest Differentiation:</strong> Monitoring, TDS sensing, filtration, and AI prediction are individually <em>not</em> novel.
        Our proposed contribution is the <strong>integration</strong> of historical source-specific data, predictive water-quality trends,
        cooling-water constraints, hard safety-rule authority, mandatory post-treatment retesting, and animated 3D digital-twin routing.
        All savings metrics are <em>simulated against a stated baseline, not experimentally validated</em>.
      </p>
    </div>
  `;
}

export function renderCoolingPage(s: SimulationState): string {
  const st = s.streams;
  return `
    <div class="banner banner-info">
      <div><strong>Data Centre Cooling Loop & Stream Separation</strong> — Separate streams are modelled explicitly. Only cooling-tower blowdown is eligible for recovery; evaporation and drift are unrecoverable losses.</div>
      <span class="badge badge-amber">${esc(st.flow_provenance)} FLOW</span>
    </div>
    <div class="grid grid-3" style="margin-bottom:12px">
      <div class="card"><div class="muted">Server Heat Load</div><div class="kpi-val">${st.heat_load_kw} kW</div><span class="badge badge-amber">SIMULATED</span></div>
      <div class="card"><div class="muted">Circulating Cooling Water</div><div class="kpi-val">${st.circulating_lpm} L/min</div><span class="badge badge-amber">SIMULATED</span></div>
      <div class="card"><div class="muted">Evaporation Loss (Unrecoverable)</div><div class="kpi-val">${st.evaporation_lpm} L/min</div><span class="badge badge-amber">SIMULATED</span></div>
      <div class="card"><div class="muted">Drift Loss (Unrecoverable)</div><div class="kpi-val">${st.drift_lpm} L/min</div><span class="badge badge-amber">SIMULATED</span></div>
      <div class="card"><div class="muted">Eligible Blowdown Stream</div><div class="kpi-val">${st.blowdown_lpm} L/min</div><span class="badge badge-blue">${esc(st.flow_provenance)}</span></div>
      <div class="card"><div class="muted">Freshwater Makeup Inlet</div><div class="kpi-val">${st.freshwater_makeup_lpm} L/min</div><span class="badge badge-amber">SIMULATED</span></div>
    </div>
    <div class="card">
      <h3>Cooling-Water Scientific Constraints</h3>
      <ul style="line-height:1.6;margin:4px 0 0 18px">
        <li><strong>TDS alone cannot establish cooling-water suitability</strong> (corrosion, scaling, biological fouling, and metallurgy also matter).</li>
        <li><strong>Never use drinking-water thresholds as cooling-water limits.</strong> All limits shown are <em>illustrative demo thresholds</em>.</li>
        <li><strong>Only blowdown/collected water is eligible</strong> for recovery decisions; evaporation is an atmospheric loss and freshwater makeup is an external input.</li>
      </ul>
    </div>
  `;
}

export function renderStoragePage(s: SimulationState): string {
  const mb = s.mass_balance;
  return `
    <div class="grid grid-3" style="margin-bottom:12px">
      ${Object.values(s.tanks).map(renderTankCard).join("")}
    </div>
    <div class="card">
      <h3>Mass-Balance Consistency Check ${mb.balanced ? `<span class="badge badge-green">BALANCED</span>` : `<span class="badge badge-red">IMBALANCE</span>`}</h3>
      <p style="margin:4px 0"><code>${esc(mb.formula)}</code></p>
      <table>
        <tr><th>External Inflow (Makeup)</th><th>External Outflow (Evap + Drift)</th><th>ΔStorage (All Tanks)</th><th>Residual</th><th>Tolerance</th></tr>
        <tr>
          <td>${mb.inflow_l.toFixed(3)} L</td>
          <td>${mb.outflow_l.toFixed(3)} L</td>
          <td>${mb.delta_storage_l.toFixed(3)} L</td>
          <td><strong>${mb.residual_l.toFixed(3)} L</strong></td>
          <td>±${mb.tolerance_l} L</td>
        </tr>
      </table>
      <div class="muted" style="margin-top:8px">Status: ${esc(mb.status_text)}</div>
      ${
        mb.missing_inputs.length
          ? `<div style="margin-top:6px"><span class="badge badge-amber">MISSING INPUTS</span> ${esc(mb.missing_inputs.join("; "))}</div>`
          : ""
      }
    </div>
  `;
}

export function renderSensorsPage(s: SimulationState): string {
  const phm = s.ph_sensor;
  return `
    <div class="banner banner-info">
      <div><strong>Sensor Monitoring Station</strong> — Green = <strong>OWNED PHYSICAL</strong>; Blue = <strong>PROPOSED PHYSICAL</strong> (Analog pH probe + BNC module); Blue dashed = <strong>VIRTUAL</strong>. Note: DHT11 is an ambient air sensor, not a water-quality sensor.</div>
      ${provenanceBadge(s.active_source)}
    </div>
    <div class="card" style="margin-bottom:12px">
      <h3>
        <span>Analog pH Sensor & 3-Point Calibration Workflow (pH 4 / pH 7 / pH 10)</span>
        <span class="badge ${phm.calibration_status === "CALIBRATED" ? "badge-green" : "badge-red"}">${esc(phm.calibration_status)}</span>
      </h3>
      <div class="grid grid-4" style="gap:8px;margin-bottom:8px">
        <div><span class="muted">pH Value:</span> <strong>${fmtNum(s.sensors.ph?.value, "pH", 2)}</strong></div>
        <div><span class="muted">Analog Voltage:</span> <strong>${phm.analog_voltage_v !== null ? phm.analog_voltage_v.toFixed(3) + " V" : "Not available"}</strong></div>
        <div><span class="muted">ESP32 ADC Pin:</span> <code>${esc(phm.adc_pin)}</code></div>
        <div><span class="muted">Connection / Validity:</span> <strong>${esc(phm.connection_status)} / ${esc(phm.reading_validity)}</strong></div>
        <div><span class="muted">Calibration Date:</span> <strong>${esc(phm.calibration_date)}</strong></div>
        <div><span class="muted">Buffers:</span> <strong>${esc(phm.calibration_buffers.join(" / "))}</strong></div>
        <div><span class="muted">Temp Compensation:</span> <strong>${phm.temp_compensation_enabled ? "ENABLED" : "OFF"}</strong></div>
        <div><span class="muted">Ownership:</span> <span class="badge badge-blue">${esc(phm.ownership)}</span></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button class="btn btn-green btn-sm" id="btn-cal-ph">Run 3-Point Buffer Calibration (pH 4 / 7 / 10)</button>
        <button class="btn btn-red btn-sm" id="btn-inval-ph">Simulate Uncalibrated pH (Triggers HOLD)</button>
        <span class="muted">${esc(phm.voltage_safety_note)}</span>
      </div>
    </div>
    <div class="grid grid-3" style="margin-bottom:12px">
      ${Object.values(s.sensors).map(renderSensorCard).join("")}
    </div>
    <div class="grid grid-2">
      <div class="card"><h3>TDS Live Trend</h3><div class="chart-box"><canvas id="chart-sensors-tds"></canvas></div></div>
      <div class="card"><h3>Water vs Ambient Temperature</h3><div class="chart-box"><canvas id="chart-sensors-temp"></canvas></div></div>
    </div>
  `;
}

export function renderAIPage(s: SimulationState): string {
  const ai = s.ai;
  return `
    <div class="banner banner-info">
      <div><strong>AI Prediction & Anomaly Detection</strong> — ML outputs may only add caution (e.g., GREEN → AMBER). Hard safety rules ALWAYS retain final authority.</div>
      <span class="badge badge-blue">${esc(ai.model_engine)}</span>
    </div>
    <div class="grid grid-4" style="margin-bottom:12px">
      <div class="card"><div class="muted">Rolling Mean TDS</div><div class="kpi-val">${fmtNum(ai.trend_mean_tds, "ppm")}</div><span class="badge badge-blue">COMPUTED</span></div>
      <div class="card"><div class="muted">Trend Slope</div><div class="kpi-val">${fmtNum(ai.trend_slope_tds_per_step, "ppm/step", 2)}</div><span class="badge badge-blue">COMPUTED</span></div>
      <div class="card">
        <div class="muted">Next-Step TDS Forecast</div>
        <div class="kpi-val">${ai.prediction_status === "READY" ? fmtNum(ai.predicted_tds_next, "ppm") : "Insufficient data"}</div>
        <div class="muted">${ai.prediction_status === "READY" ? `90% PI: [${ai.prediction_lower} – ${ai.prediction_upper}] ppm` : "Need ≥ 12 valid readings"}</div>
      </div>
      <div class="card">
        <div class="muted">Out-of-Sample Validation (Time Split)</div>
        <div class="kpi-val">${ai.validation_mae !== null ? `MAE ${ai.validation_mae}` : "Insufficient data"}</div>
        <div class="muted">${ai.validation_rmse !== null ? `RMSE: ${ai.validation_rmse} ppm (n=${ai.validation_samples})` : "No fabricated accuracy"}</div>
      </div>
    </div>
    <div class="grid grid-2">
      <div class="card">
        <h3>Actual vs Predicted TDS</h3>
        <div class="chart-box"><canvas id="chart-ai-tds"></canvas></div>
      </div>
      <div class="card">
        <h3>Anomaly Detection ${ai.is_anomaly ? `<span class="badge badge-red">ANOMALY</span>` : `<span class="badge badge-green">NORMAL</span>`}</h3>
        <p>${esc(ai.anomaly_explanation)}</p>
        <div class="muted">Max Robust Z-Score: <strong>${ai.anomaly_score ?? 0}</strong></div>
        <div class="muted" style="margin-top:6px">Triggered Features: ${ai.anomaly_features.length ? esc(ai.anomaly_features.join(", ")) : "None"}</div>
        <div style="margin-top:10px">
          <strong>ML Caution Status:</strong>
          ${ai.ml_caution ? `<span class="badge badge-amber">CAUTION ACTIVE</span> ${esc(ai.ml_caution_reason)}` : `<span class="badge badge-green">No extra caution</span>`}
        </div>
      </div>
    </div>
  `;
}

export function renderDecisionPage(s: SimulationState): string {
  const d = s.decision;
  return `
    ${renderDecisionGatewayPanel(s)}
    <div class="grid grid-2">
      <div class="card">
        <h3>5-Stage Decision Explanation</h3>
        <div class="muted" style="margin-bottom:6px">Hard Rule Outcome: <strong>${esc(d.hard_rule_outcome)}</strong> · ML Caution Applied: <strong>${d.ml_caution_applied ? "YES" : "NO"}</strong></div>
        <ul style="line-height:1.65;margin:4px 0 0 18px">
          ${d.explanation_bullets.map((b) => `<li>${esc(b)}</li>`).join("")}
        </ul>
      </div>
      <div class="card">
        <h3>Stage 4: Hard Safety Rules <span class="badge badge-amber">ILLUSTRATIVE LIMITS</span></h3>
        <table>
          <tr><th>Parameter</th><th>Measured</th><th>Limit</th><th>Req?</th><th>Status</th></tr>
          ${d.rules
            .map(
              (r) => `
            <tr>
              <td><code>${esc(r.parameter)}</code></td>
              <td>${r.measured === null ? "Not available" : r.measured}</td>
              <td>${esc(r.limit_text)}</td>
              <td>${r.required ? "YES" : "Opt"}</td>
              <td><span class="badge ${r.status === "PASS" ? "badge-green" : r.status === "WARN" || r.status === "MISSING_REQUIRED" ? "badge-amber" : r.status === "FAIL" ? "badge-red" : "badge-gray"}">${esc(r.status)}</span></td>
            </tr>`
            )
            .join("")}
        </table>
      </div>
    </div>
  `;
}

export function renderTreatmentPage(s: SimulationState): string {
  const tr = s.treatment;
  return `
    <div class="banner banner-info">
      <div><strong>Treatment & Mandatory Post-Treatment Retest</strong> — Particle filtration removes turbidity ONLY (0% dissolved-salt removal). RO reduces TDS and creates a concentrate reject stream. Treated water MUST pass retest before reuse.</div>
      <div style="display:flex;gap:6px">
        <button class="btn btn-primary btn-sm" data-scenario="retest_pass">Demo Retest PASS</button>
        <button class="btn btn-red btn-sm" data-scenario="retest_fail">Demo Retest FAIL</button>
      </div>
    </div>
    <div class="grid grid-3" style="margin-bottom:12px">
      <div class="card">
        <h3>Stage 1: Particle Filtration</h3>
        <div class="muted">Input Turbidity: <strong>${fmtNum(tr.input_turbidity_ntu, "NTU")}</strong></div>
        <div class="muted">Post-Filtration Turbidity: <strong>${fmtNum(tr.post_filtration_turbidity_ntu, "NTU")}</strong></div>
        <div class="muted" style="margin-top:6px">Post-Filtration TDS: <strong>${fmtNum(tr.post_filtration_tds_ppm, "ppm")}</strong> (0% salt removal)</div>
      </div>
      <div class="card">
        <h3>Stage 2: RO Desalination</h3>
        <div class="muted">Post-RO TDS: <strong>${fmtNum(tr.post_ro_tds_ppm, "ppm")}</strong></div>
        <div class="muted">RO Permeate: <strong>${tr.permeate_l.toFixed(2)} L</strong></div>
        <div class="muted">RO Concentrate (→ Reject): <strong>${tr.concentrate_reject_l.toFixed(2)} L</strong></div>
      </div>
      <div class="card">
        <h3>Stage 3: Mandatory Retest</h3>
        <div class="kpi-val">${esc(tr.retest_result)}</div>
        <div class="muted">${esc(tr.retest_explanation || "Idle — activates when Path B (TREAT) is selected.")}</div>
      </div>
    </div>
    <div class="grid grid-2">
      <div class="card">
        <h3>Authoritative Valve States (Interlocked)</h3>
        <table>
          <tr><th>Valve</th><th>Route</th><th>State</th><th>Physical Relay</th></tr>
          ${Object.values(s.valves)
            .map(
              (v) => `
            <tr>
              <td>${esc(v.label)}</td>
              <td>${esc(v.route)}</td>
              <td><span class="badge ${v.state === "OPEN" ? "badge-green" : "badge-gray"}">${esc(v.state)}</span></td>
              <td><span class="badge badge-gray">${v.physical_relay_enabled ? "ENABLED" : "DISABLED (SAFE)"}</span></td>
            </tr>`
            )
            .join("")}
        </table>
      </div>
      <div class="card">
        <h3>Interlock Event Log</h3>
        <div style="max-height:200px;overflow-y:auto">
          ${
            s.interlock_events.length === 0
              ? `<div class="muted">No interlock transitions logged yet.</div>`
              : s.interlock_events
                  .slice(0, 12)
                  .map(
                    (e) => `<div style="margin-bottom:5px"><span class="badge badge-blue">${esc(e.event)}</span> ${esc(e.details)}</div>`
                  )
                  .join("")
          }
        </div>
      </div>
    </div>
  `;
}

export function renderAnalyticsPage(s: SimulationState): string {
  const a = s.analytics;
  return `
    <div class="banner banner-amber">
      <div><strong>${esc(a.disclaimer)}</strong> · ${esc(a.baseline_note)}</div>
      <span class="badge badge-amber">${esc(a.provenance)}</span>
    </div>
    <div class="grid grid-4" style="margin-bottom:12px">
      <div class="card"><div class="muted">Total Eligible Collected</div><div class="kpi-val">${a.total_collected_l.toFixed(1)} L</div><span class="badge badge-amber">${esc(a.provenance)}</span></div>
      <div class="card"><div class="muted">Freshwater Makeup Used</div><div class="kpi-val">${a.total_freshwater_makeup_l.toFixed(1)} L</div><div class="muted">Baseline: ${a.baseline_freshwater_l.toFixed(1)} L</div></div>
      <div class="card"><div class="muted">Evaporation Loss</div><div class="kpi-val">${a.evaporation_l.toFixed(1)} L</div><span class="badge badge-amber">SIMULATED</span></div>
      <div class="card"><div class="muted">Recovery %</div><div class="kpi-val">${a.recovery_pct.toFixed(1)}%</div><div class="muted">Reused ÷ Eligible Collected × 100</div></div>
      <div class="card"><div class="muted">Direct Reuse Volume</div><div class="kpi-val">${a.routed_reuse_l.toFixed(1)} L</div><span class="badge badge-green">PATH A</span></div>
      <div class="card"><div class="muted">Sent to Treatment / Approved</div><div class="kpi-val">${a.routed_treatment_l.toFixed(1)} / ${a.approved_after_retest_l.toFixed(1)} L</div><span class="badge badge-amber">PATH B</span></div>
      <div class="card"><div class="muted">Rejected / Isolated</div><div class="kpi-val">${a.rejected_l.toFixed(1)} L</div><span class="badge badge-red">PATH C + RO Conc.</span></div>
      <div class="card"><div class="muted">Treatment Energy Estimate</div><div class="kpi-val">${a.treatment_energy_kwh !== null ? a.treatment_energy_kwh.toFixed(4) + " kWh" : "Inputs missing"}</div><div class="muted">${esc(a.energy_status)}</div></div>
    </div>
    <div class="card">
      <h3>Transparent Formulas</h3>
      <ul style="line-height:1.65;margin:4px 0 0 18px">
        <li><strong>Recovery %</strong> = (Direct Reuse + Approved After Retest) ÷ Eligible Blowdown Collected × 100 = <strong>${a.recovery_pct.toFixed(2)}%</strong></li>
        <li><strong>Freshwater Saved %</strong> = (Baseline Freshwater − Simulated Freshwater) ÷ Baseline Freshwater × 100 = <strong>${a.freshwater_saved_pct.toFixed(2)}%</strong></li>
        <li><strong>Avoided Discharge</strong> = Total Approved Reused Water = <strong>${a.avoided_discharge_l.toFixed(2)} L</strong></li>
      </ul>
    </div>
  `;
}
