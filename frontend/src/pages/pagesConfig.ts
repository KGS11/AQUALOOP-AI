/** Renderers & handlers for Pages 6 (Dataset Upload/Replay), 11 (Logs), and 12 (Hardware & Config). */

import { api } from "../api/ws";
import type { SimulationState } from "../store/types";
import { decisionBadge, esc, provenanceBadge } from "../components/uiHelpers";

const STANDARD_FIELDS: Array<[string, string]> = [
  ["timestamp", "Timestamp"],
  ["tds_ppm", "TDS (ppm)"],
  ["water_temp_c", "Water Temperature (°C)"],
  ["ambient_temp_c", "Ambient Temperature (°C)"],
  ["relative_humidity_pct", "Relative Humidity (%)"],
  ["ph", "pH (Analog Probe — Proposed Physical)"],
  ["turbidity_ntu", "Turbidity NTU (optional/virtual)"],
  ["flow_lpm", "Flow Rate L/min (optional/virtual)"],
  ["water_source", "Water Source (optional)"],
];

export interface DatasetUIContext {
  uploadId: string | null;
  inspection: any | null;
  mapping: Record<string, string | null>;
  presets: Array<{ id: string; name: string; mapping: Record<string, string | null> }>;
  validationReport: any | null;
  statusMsg: string;
}

export function renderDatasetPage(s: SimulationState, ctx: DatasetUIContext): string {
  const rep = s.replay;
  const pct = rep.total_records > 0 ? Math.round((rep.current_index / rep.total_records) * 100) : 0;

  return `
    <div class="grid grid-2" style="margin-bottom:12px">
      <div class="card">
        <h3>1. Upload Historical Dataset (.csv / .xlsx)</h3>
        <p class="muted">Upload your real water-quality CSV or Excel file. Missing columns are NEVER fabricated; they display as "Not available".</p>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0">
          <input type="file" id="dataset-file-input" accept=".csv,.xlsx,.xls" />
          <button class="btn btn-primary" id="btn-upload-dataset">Upload & Inspect</button>
          <button class="btn" id="btn-load-synthetic">Load Synthetic Demo</button>
        </div>
        ${ctx.statusMsg ? `<div class="banner banner-info" style="margin-top:8px">${esc(ctx.statusMsg)}</div>` : ""}
      </div>

      <div class="card">
        <h3>2. Active Replay Engine ${provenanceBadge(rep.provenance)}</h3>
        <div class="muted">Dataset: <strong>${esc(rep.dataset_name)}</strong> · Record <strong>${rep.current_index} / ${rep.total_records}</strong> (${pct}%)</div>
        <input type="range" id="replay-scrubber" min="0" max="${Math.max(0, rep.total_records - 1)}" value="${Math.max(0, rep.current_index - 1)}" style="width:100%;margin:8px 0" />
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          <button class="btn btn-green btn-sm" data-replay="start">Start</button>
          <button class="btn btn-amber btn-sm" data-replay="pause">Pause</button>
          <button class="btn btn-sm" data-replay="prev">Prev</button>
          <button class="btn btn-sm" data-replay="next">Next</button>
          <button class="btn btn-sm" data-replay="reset">Reset</button>
          <label class="muted">Speed:</label>
          <select id="replay-speed-select">
            ${[0.25, 0.5, 1, 2, 5, 10, 25, 50]
              .map((sp) => `<option value="${sp}" ${rep.speed === sp ? "selected" : ""}>${sp}x</option>`)
              .join("")}
          </select>
        </div>
      </div>
    </div>

    ${
      ctx.inspection
        ? `
      <div class="grid grid-2" style="margin-bottom:12px">
        <div class="card">
          <h3>3. Column Mapping (Auto-Suggested + Manual Override)</h3>
          <div style="display:flex;gap:6px;margin-bottom:8px;align-items:center;flex-wrap:wrap">
            <select id="preset-select">
              <option value="">Load Mapping Preset...</option>
              ${ctx.presets.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}
            </select>
            <input type="text" id="preset-name-input" placeholder="New preset name" />
            <button class="btn btn-sm" id="btn-save-preset">Save Preset</button>
          </div>
          <table>
            <tr><th>AquaLoop Field</th><th>Uploaded Column</th></tr>
            ${STANDARD_FIELDS.map(
              ([field, label]) => `
              <tr>
                <td>${esc(label)}</td>
                <td>
                  <select class="col-map-select" data-field="${esc(field)}" style="width:100%">
                    <option value="">-- Not mapped (Not available) --</option>
                    ${ctx.inspection.columns
                      .map(
                        (c: string) =>
                          `<option value="${esc(c)}" ${ctx.mapping[field] === c ? "selected" : ""}>${esc(c)} (${esc(ctx.inspection.dtypes[c])})</option>`
                      )
                      .join("")}
                  </select>
                </td>
              </tr>`
            ).join("")}
          </table>
          <div style="margin-top:8px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
            <label class="muted"><input type="checkbox" id="chk-impute-missing" /> Opt-in imputation for missing numeric cells (flagged as IMPUTED; OFF by default)</label>
            <button class="btn btn-primary" id="btn-apply-mapping">Validate & Load for Replay</button>
          </div>
        </div>

        <div class="card">
          <h3>Dataset Preview (${ctx.inspection.row_count} rows × ${ctx.inspection.column_count} cols)</h3>
          <div style="overflow:auto;max-height:320px">
            <table>
              <tr>${ctx.inspection.columns.map((c: string) => `<th>${esc(c)}</th>`).join("")}</tr>
              ${ctx.inspection.preview
                .slice(0, 10)
                .map(
                  (row: Record<string, unknown>) =>
                    `<tr>${ctx.inspection.columns.map((c: string) => `<td>${row[c] === null ? "<i>null</i>" : esc(row[c])}</td>`).join("")}</tr>`
                )
                .join("")}
            </table>
          </div>
        </div>
      </div>`
        : ""
    }

    ${
      ctx.validationReport
        ? `
      <div class="card">
        <h3>Validation Report</h3>
        <div class="grid grid-4" style="margin-bottom:8px">
          <div><span class="muted">Rows:</span> <strong>${ctx.validationReport.row_count}</strong></div>
          <div><span class="muted">Duplicate Timestamps:</span> <strong>${ctx.validationReport.duplicate_timestamps}</strong></div>
          <div><span class="muted">Out-of-Order Rows:</span> <strong>${ctx.validationReport.out_of_order_timestamps}</strong></div>
          <div><span class="muted">Time Gaps:</span> <strong>${ctx.validationReport.time_gaps_detected}</strong></div>
        </div>
        <div class="muted">Missing/Unmapped Parameters: <strong>${esc((ctx.validationReport.missing_parameters || []).join(", ") || "None")}</strong></div>
        <ul style="margin:6px 0 0 18px;line-height:1.5">
          ${(ctx.validationReport.warnings || []).map((w: string) => `<li>${esc(w)}</li>`).join("")}
        </ul>
      </div>`
        : ""
    }
  `;
}

export function renderLogsPage(logs: any[], filter: string): string {
  return `
    <div class="card">
      <h3>
        <span>SQLite Decision & Telemetry Log (${logs.length} shown)</span>
        <div style="display:flex;gap:6px;align-items:center">
          <select id="logs-filter-select">
            <option value="" ${filter === "" ? "selected" : ""}>All Decisions</option>
            <option value="GREEN" ${filter === "GREEN" ? "selected" : ""}>GREEN — Reuse</option>
            <option value="AMBER" ${filter === "AMBER" ? "selected" : ""}>AMBER — Treat</option>
            <option value="RED" ${filter === "RED" ? "selected" : ""}>RED — Reject</option>
            <option value="HOLD" ${filter === "HOLD" ? "selected" : ""}>HOLD — Validation Hold</option>
          </select>
          <button class="btn btn-sm" id="btn-refresh-logs">Refresh</button>
          <a class="btn btn-primary btn-sm" href="/api/logs/export.csv" download="aqualoop_decision_logs.csv" style="text-decoration:none">Export CSV</a>
        </div>
      </h3>
      <div style="overflow:auto;max-height:72vh">
        <table>
          <tr><th>ID</th><th>Timestamp</th><th>Record</th><th>Provenance</th><th>TDS</th><th>pH</th><th>Temp</th><th>Decision</th><th>Explanation</th></tr>
          ${
            logs.length === 0
              ? `<tr><td colspan="9" class="muted" style="text-align:center;padding:18px">No decision records match the current filter.</td></tr>`
              : logs
                  .map(
                    (l) => `
            <tr>
              <td>${l.id}</td>
              <td><code>${esc(String(l.timestamp).slice(0, 19))}</code></td>
              <td>${esc(l.record_id)}</td>
              <td>${provenanceBadge(l.provenance)}</td>
              <td>${l.tds_ppm === null ? "N/A" : l.tds_ppm}</td>
              <td>${l.ph === null ? "N/A" : l.ph}</td>
              <td>${l.water_temp_c === null ? "N/A" : l.water_temp_c}</td>
              <td>${decisionBadge(l.decision, l.route)}</td>
              <td>${esc(l.explanation)}</td>
            </tr>`
                  )
                  .join("")
          }
        </table>
      </div>
    </div>
  `;
}

export function renderHardwareConfigPage(s: SimulationState, thresholdsCfg: any): string {
  const params = thresholdsCfg?.parameters || {};
  const tds = params.tds_ppm || {};
  const wtemp = params.water_temp_c || {};
  const ph = params.ph || {};
  const turb = params.turbidity_ntu || {};

  return `
    <div class="banner banner-amber">
      <div><strong>Operating Mode & Hardware Safety</strong> — Physical relay actuation is <strong>DISABLED by default</strong>. Verify all wiring against your exact module datasheets before connecting live power.</div>
      <div style="display:flex;gap:6px">
        <button class="btn ${s.mode === "DATASET_SIMULATION" ? "btn-primary" : ""}" data-mode="DATASET_SIMULATION">Mode A: Dataset / Twin</button>
        <button class="btn ${s.mode === "ESP32_LIVE" ? "btn-primary" : ""}" data-mode="ESP32_LIVE">Mode B: ESP32 Live</button>
      </div>
    </div>

    <div class="grid grid-2" style="margin-bottom:12px">
      <div class="card">
        <h3>Owned Physical Hardware <span class="badge badge-phys">PHYSICAL (OWNED)</span></h3>
        <table>
          <tr><th>Device</th><th>Role</th></tr>
          ${s.hardware_status.owned_hardware
            .map((h) => `<tr><td><strong>${esc(h.name)}</strong></td><td>${esc(h.role)}</td></tr>`)
            .join("")}
        </table>
        <div class="muted" style="margin-top:8px">
          ESP32 Last Seen: <strong>${esc(s.hardware_status.esp32_last_seen || "No live packet yet")}</strong>
          (${esc(s.hardware_status.esp32_device_id || "—")}) ·
          Relays: <span class="badge badge-red">${s.hardware_status.physical_relay_control_enabled ? "ENABLED" : "DISABLED (SAFE DEFAULT)"}</span>
        </div>
      </div>

      <div class="card">
        <h3>Virtual / Proposed Equipment <span class="badge badge-virt">VIRTUAL / NOT OWNED</span></h3>
        <table>
          <tr><th>Equipment</th><th>Status / Role</th></tr>
          ${s.hardware_status.virtual_equipment
            .map((h) => `<tr><td><strong>${esc(h.name)}</strong></td><td>${esc(h.role)}</td></tr>`)
            .join("")}
        </table>
        <div class="banner banner-red" style="margin-top:10px;margin-bottom:0">
          <div style="font-size:11.5px;line-height:1.45">
            <strong>Wiring Safety Cautions (Verify against module datasheets):</strong>
            ESP32 GPIO is <strong>3.3 V logic (NOT 5 V tolerant)</strong>. Use <strong>ADC1</strong> pins (GPIO32–39) when Wi-Fi is active and verify TDS module analog output stays ≤ 3.3 V.
            Check exact DS18B20 pinout & 4.7 kΩ pull-up, DHT11 pull-up, and relay active-low/active-high trigger level.
            <strong>NEVER drive pumps, motors, or valves directly from GPIO</strong> — use isolated relays, proper power supplies, and flyback protection.
          </div>
        </div>
      </div>
    </div>

    <div class="grid grid-2">
      <div class="card">
        <h3>Illustrative Demo Thresholds Editor <span class="badge badge-amber">NOT AN INDUSTRY STANDARD</span></h3>
        <p class="muted">Cooling-water limits depend on specific metallurgy & treatment chemistry. Do not use drinking-water limits as cooling limits.</p>
        <div class="grid grid-2" style="gap:8px;margin-bottom:8px">
          <label>TDS Reuse Max (ppm)<br/><input type="number" id="th-tds-reuse" value="${tds.reuse_max ?? 450}" style="width:100%" /></label>
          <label>TDS Treat Max (ppm)<br/><input type="number" id="th-tds-treat" value="${tds.treat_max ?? 1200}" style="width:100%" /></label>
          <label>Water Temp Reuse Max (°C)<br/><input type="number" id="th-temp-reuse" value="${wtemp.reuse_max ?? 35}" style="width:100%" /></label>
          <label>Water Temp Treat Max (°C)<br/><input type="number" id="th-temp-treat" value="${wtemp.treat_max ?? 45}" style="width:100%" /></label>
          <label>pH Reuse Min–Max<br/><input type="number" step="0.1" id="th-ph-min" value="${ph.reuse_min ?? 6.5}" style="width:48%" /> <input type="number" step="0.1" id="th-ph-max" value="${ph.reuse_max ?? 8.5}" style="width:48%" /></label>
          <label>Turbidity Reuse Max (NTU)<br/><input type="number" step="0.5" id="th-turb-reuse" value="${turb.reuse_max ?? 5}" style="width:100%" /></label>
        </div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:8px">
          <label class="muted"><input type="checkbox" id="th-ph-req" ${ph.required_for_reuse ? "checked" : ""} /> Require pH for Reuse (if missing → never GREEN)</label>
          <label class="muted"><input type="checkbox" id="th-turb-req" ${turb.required_for_reuse ? "checked" : ""} /> Require Turbidity for Reuse</label>
        </div>
        <button class="btn btn-primary" id="btn-save-thresholds">Save Illustrative Thresholds</button>
        <span id="th-save-status" class="muted" style="margin-left:8px"></span>
      </div>

      <div class="card">
        <h3>Mode B: Local HTTP & MQTT Telemetry API</h3>
        <div class="muted" style="margin-bottom:6px"><strong>HTTP Endpoint:</strong> <code>POST http://127.0.0.1:8000/api/ingest</code></div>
        <div class="muted" style="margin-bottom:6px"><strong>MQTT Topic:</strong> <code>aqualoop/&lt;device_id&gt;/telemetry</code></div>
        <pre style="background:#080e1c;padding:8px;border-radius:6px;overflow:auto;font-size:11px;border:1px solid var(--border)">{
  "device_id": "esp32-lab-01",
  "tds_ppm": 345.2,
  "water_temp_c": 24.8,
  "ambient_temp_c": 26.1,
  "relative_humidity_pct": 54.0
}</pre>
        <div style="display:flex;gap:8px;align-items:center;margin-top:8px">
          <button class="btn btn-green btn-sm" id="btn-sim-esp32">Send Test ESP32 Packet</button>
          <span id="esp32-sim-status" class="muted"></span>
        </div>
        <div class="muted" style="margin-top:6px">Or run <code>python hardware/simulate_esp32.py</code> from the project folder.</div>
      </div>
    </div>
  `;
}

export async function sendTestEsp32Packet(): Promise<{ decision: string; route: string }> {
  return api.post<{ decision: string; route: string }>("/api/ingest", {
    device_id: "esp32-ui-test",
    tds_ppm: 335.4,
    water_temp_c: 24.6,
    ph: 7.35,
    ph_voltage_v: 1.588,
    ambient_temp_c: 25.8,
    relative_humidity_pct: 53.0,
  });
}
