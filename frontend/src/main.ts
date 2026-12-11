/**
 * AquaLoop AI — ARCTIC AQUA x MIDNIGHT GRAPHITE Single-Screen Digital Twin.
 *
 * One primary screen:
 *   - TOP HEADER: Custom AquaLoop AI logo, connection status, operating mode, Play/Pause/Reset
 *   - CENTRAL AREA: Large 3D Digital Twin + Bottom Control Strip (Scenarios, What-If, Replay, Speed)
 *   - RIGHT PANEL: Soft-tinted AQUALOOP AI DECISION panel + Professional Sensor Cards (with icons & trends)
 */

import "./styles.css";
import { api, connectStateWebSocket } from "./api/ws";
import type { SimulationState } from "./store/types";
import { AquaLoopDigitalTwin, type CameraFocusId, type ViewMode } from "./scene/digitalTwinEngine";
import { OWNED_HARDWARE_SPECS, type HardwareSpec } from "./scene/hardwareModels";
import { decisionBadge, esc, fmtNum, healthBadge, hwTypeBadge, provenanceBadge } from "./components/uiHelpers";
import { renderDatasetPage, renderLogsPage, type DatasetUIContext } from "./pages/pagesConfig";

let currentState: SimulationState | null = null;
let wsConnected = false;
let twinScene: AquaLoopDigitalTwin | null = null;
let currentViewMode: ViewMode = "core";
let pickedComponent: HardwareSpec | null = null;
let labelsVisible = true;
let lowGraphics = false;
let whatIfOpen = true;
let activeModal: "none" | "dataset" | "logs" = "none";
let cachedLogs: any[] = [];
let logsFilter = "";
let whatIfDebounce: number | null = null;
let whatIfForceRetestFail = false;

const datasetCtx: DatasetUIContext = {
  uploadId: null,
  inspection: null,
  mapping: {},
  presets: [],
  validationReport: null,
  statusMsg: "",
};

const BRAND_LOGO_SVG = `
<svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
  <rect x="1" y="1" width="26" height="26" rx="9" fill="#263E2D"/>
  <path d="M14 6C14 6 8.8 11.6 8.8 15.6C8.8 18.47 11.13 20.8 14 20.8C16.87 20.8 19.2 18.47 19.2 15.6C19.2 11.6 14 6 14 6Z" stroke="#F1E6CC" stroke-width="1.8" fill="none"/>
  <circle cx="14" cy="16" r="2.2" fill="#F4512B"/>
</svg>`;

const SENSOR_ICONS: Record<string, string> = {
  tds_ppm: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M5 2v7m6-7v7M4 9h8v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9z" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  ph: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M8 2v9m-2.5 0a2.5 2.5 0 1 0 5 0" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="8" cy="12" r="1.3" fill="currentColor"/></svg>`,
  water_temp_c: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M8 2v7.5m-1.5 0a2.2 2.2 0 1 0 3 0V3.5a1.5 1.5 0 0 0-3 0v6z" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  ambient_temp_c: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="3" stroke="currentColor" stroke-width="1.4"/><path d="M8 1.5v2m0 9v2M1.5 8h2m9 0h2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  relative_humidity_pct: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M8 2.2C8 2.2 4 6.7 4 9.8a4 4 0 0 0 8 0C12 6.7 8 2.2 8 2.2z" stroke="currentColor" stroke-width="1.4"/></svg>`,
};

let errorTimer: number | null = null;
function showError(msg: string): void {
  const host = document.getElementById("error-toast-host");
  if (!host) return;
  host.innerHTML = `<div class="error-toast">${esc(msg)}</div>`;
  if (errorTimer !== null) window.clearTimeout(errorTimer);
  errorTimer = window.setTimeout(() => {
    host.innerHTML = "";
  }, 4500);
}

async function safeAction(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (err: any) {
    showError(err?.message || "Backend request failed — ensure FastAPI is running on port 8000.");
  }
}

function computeTrend(history: SimulationState["history"], key: keyof SimulationState["history"][number]): { symbol: string; color: string } {
  const vals = history
    .slice(-5)
    .map((h) => h[key])
    .filter((v): v is number => typeof v === "number" && !Number.isNaN(v));
  if (vals.length < 2) return { symbol: "—", color: "var(--text-muted)" };
  const diff = vals[vals.length - 1] - vals[0];
  if (Math.abs(diff) < 0.05) return { symbol: "→", color: "var(--text-muted)" };
  return diff > 0 ? { symbol: `↑ +${diff.toFixed(1)}`, color: "var(--tomato)" } : { symbol: `↓ ${diff.toFixed(1)}`, color: "var(--moss)" };
}

function buildShell(): void {
  const root = document.getElementById("app")!;
  root.className = "single-screen";
  const labItems = Object.values(OWNED_HARDWARE_SPECS);

  root.innerHTML = `
    <header class="topbar">
      <div class="brand">
        ${BRAND_LOGO_SVG}
        <span class="brand-title">AquaLoop AI</span>
        <span class="brand-sub">Adaptive Water Recovery Digital Twin</span>
      </div>
      <div class="topbar-controls" id="topbar-controls"></div>
    </header>

    <div class="workspace-split">
      <!-- CENTRAL AREA: 3D DIGITAL TWIN + BOTTOM CONTROL STRIP -->
      <section class="stage-column">
        <div class="stage-3d-wrap">
          <div id="three-mount"></div>

          <div class="twin-hud-top">
            <div class="twin-hud-box">
              <div class="twin-view-tabs">
                <button class="view-tab-btn active" data-view-mode="core">Core View</button>
                <button class="view-tab-btn" data-view-mode="system">Complete System</button>
                <button class="view-tab-btn" data-view-mode="lab">Hardware Lab</button>
              </div>
              <div id="twin-lab-bar" style="display:none;gap:4px;flex-wrap:wrap;margin-top:6px">
                ${labItems
                  .map((h, i) => `<button class="btn btn-sm" data-lab-item="${esc(h.id)}">${i + 1}. ${esc(h.name.split(" ")[0])}</button>`)
                  .join("")}
              </div>
            </div>

            <div class="twin-hud-box" style="display:flex;gap:5px;flex-wrap:wrap">
              <button class="btn btn-sm btn-cyan" data-cam="gateway">AI Gateway</button>
              <button class="btn btn-sm" data-cam="esp32">ESP32</button>
              <button class="btn btn-sm" data-cam="treatment_station">Treatment</button>
              <button class="btn btn-sm" data-cam="reset">Reset Cam</button>
              <button class="btn btn-sm" id="btn-toggle-labels">Labels: ON</button>
              <button class="btn btn-sm" id="btn-toggle-lowgfx">Low GFX: OFF</button>
            </div>
          </div>

          <div class="twin-inspector" id="twin-inspector" style="display:none"></div>

          <div class="twin-hud-bottom">
            <div class="twin-hud-box">
              <div class="legend-grid">
                <span><span class="legend-dot" style="background:#263E2D"></span>Reuse / Approved</span>
                <span><span class="legend-dot" style="background:#F4512B"></span>Alert / Reject / Active</span>
                <span><span class="legend-dot" style="background:#77715F"></span>Hold / Standby</span>
                <span><span class="legend-dot" style="background:#3898B8"></span>Natural Water Flow</span>
              </div>
            </div>
            <div class="twin-hud-box mono" id="tank-summary-strip" style="font-size:11px;color:var(--moss)">
              Tanks syncing...
            </div>
          </div>
        </div>

        <!-- BOTTOM CONTROL STRIP: Scenarios + What-If Toggle + Dataset Replay + Speed -->
        <div class="bottom-strip">
          <div class="bottom-row">
            <div class="scenario-group">
              <span class="muted" style="font-size:10px;text-transform:uppercase;letter-spacing:0.05em;font-weight:700">Scenarios:</span>
              <button class="btn btn-sm btn-green" data-scenario="good_water_quality">1. Reuse</button>
              <button class="btn btn-sm btn-amber" data-scenario="moderate_water_quality">2. Treat</button>
              <button class="btn btn-sm btn-red" data-scenario="high_tds_concentration">3. Reject</button>
              <button class="btn btn-sm" data-scenario="sensor_failure">4. Hold</button>
              <button class="btn btn-sm btn-cyan" data-scenario="retest_pass">5a. Pass</button>
              <button class="btn btn-sm btn-amber" data-scenario="retest_fail">5b. Fail</button>
            </div>

            <div class="scenario-group">
              <button class="btn btn-sm btn-primary" id="btn-toggle-whatif">Sliders ▼</button>
              <button class="btn btn-sm" id="btn-open-dataset">Dataset</button>
              <button class="btn btn-sm" id="btn-open-logs">Logs</button>
              <select id="bottom-speed" title="Simulation Speed" style="padding:3px 8px;font-size:10.5px">
                <option value="0.5">0.5x</option>
                <option value="1" selected>1x</option>
                <option value="2">2x</option>
                <option value="5">5x</option>
                <option value="10">10x</option>
              </select>
            </div>
          </div>

          <div class="whatif-drawer" id="whatif-drawer" style="display:grid">
            <div class="wi-control">
              <div class="wi-head"><span>TDS</span><strong id="wi-tds-val">320 ppm</strong></div>
              <input type="range" id="wi-tds" min="80" max="2000" step="10" value="320" />
            </div>
            <div class="wi-control">
              <div class="wi-head"><span>Analog pH</span><strong id="wi-ph-val">7.4 pH</strong></div>
              <input type="range" id="wi-ph" min="4.5" max="10.5" step="0.1" value="7.4" />
            </div>
            <div class="wi-control">
              <div class="wi-head"><span>Water Temp</span><strong id="wi-wtemp-val">24.5 °C</strong></div>
              <input type="range" id="wi-wtemp" min="15" max="48" step="0.5" value="24.5" />
            </div>
            <div class="wi-control">
              <div class="wi-head"><span>Ambient Temp</span><strong id="wi-atemp-val">25.0 °C</strong></div>
              <input type="range" id="wi-atemp" min="15" max="40" step="0.5" value="25" />
            </div>
            <div class="wi-control">
              <div class="wi-head"><span>Humidity (DHT11)</span><strong id="wi-rh-val">52%</strong></div>
              <input type="range" id="wi-rh" min="25" max="90" step="1" value="52" />
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end">
              <button class="btn btn-sm btn-red" id="btn-fail-ph">Fail pH</button>
              <button class="btn btn-sm btn-red" id="btn-fail-tds">Fail TDS</button>
              <button class="btn btn-sm btn-amber" id="btn-toggle-retest-fail">Retest Fail: OFF</button>
              <button class="btn btn-sm btn-green" id="btn-restore-valid">Normal</button>
            </div>
          </div>
        </div>
      </section>

      <!-- RIGHT PANEL: PREMIUM AI DECISION + PROFESSIONAL SENSOR CARDS -->
      <aside class="right-rail">
        <div id="area-c-decision"></div>
        <div id="area-b-sensors"></div>
      </aside>
    </div>

    <div id="modal-host"></div>
    <div id="error-toast-host"></div>
  `;

  const mount = document.getElementById("three-mount")!;
  twinScene = new AquaLoopDigitalTwin(mount, (spec) => {
    pickedComponent = spec;
    renderTwinInspector();
  });

  bindStageControls();
  bindWhatIfControls();
}

function syncViewTabs(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-view-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.viewMode === currentViewMode);
  });
  const labBar = document.getElementById("twin-lab-bar");
  if (labBar) labBar.style.display = currentViewMode === "lab" ? "flex" : "none";
}

function bindStageControls(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-view-mode]").forEach((btn) => {
    btn.onclick = () => {
      currentViewMode = btn.dataset.viewMode as ViewMode;
      twinScene?.setViewMode(currentViewMode);
      syncViewTabs();
    };
  });
  document.querySelectorAll<HTMLButtonElement>("[data-cam]").forEach((btn) => {
    btn.onclick = () => twinScene?.focusCamera(btn.dataset.cam as CameraFocusId);
  });
  document.querySelectorAll<HTMLButtonElement>("[data-lab-item]").forEach((btn) => {
    btn.onclick = () => twinScene?.focusLabComponent(btn.dataset.labItem!);
  });
  document.querySelectorAll<HTMLButtonElement>("[data-scenario]").forEach((btn) => {
    btn.onclick = () => safeAction(() => api.post(`/api/scenarios/${btn.dataset.scenario}`));
  });
  document.getElementById("btn-toggle-labels")!.onclick = (e) => {
    labelsVisible = !labelsVisible;
    twinScene?.setLabelsVisible(labelsVisible);
    (e.target as HTMLElement).textContent = `Labels: ${labelsVisible ? "ON" : "OFF"}`;
  };
  document.getElementById("btn-toggle-lowgfx")!.onclick = (e) => {
    lowGraphics = !lowGraphics;
    twinScene?.setLowGraphics(lowGraphics);
    (e.target as HTMLElement).textContent = `Low GFX: ${lowGraphics ? "ON" : "OFF"}`;
  };
  document.getElementById("btn-toggle-whatif")!.onclick = (e) => {
    whatIfOpen = !whatIfOpen;
    document.getElementById("whatif-drawer")!.style.display = whatIfOpen ? "grid" : "none";
    (e.target as HTMLElement).textContent = whatIfOpen ? "Sliders ▼" : "Sliders ▲";
  };
  document.getElementById("btn-open-dataset")!.onclick = () => openModal("dataset");
  document.getElementById("btn-open-logs")!.onclick = () => openModal("logs");
  (document.getElementById("bottom-speed") as HTMLSelectElement).onchange = (e) =>
    safeAction(() => api.post("/api/replay/speed", { speed: Number((e.target as HTMLSelectElement).value) }));
}

function pushWhatIf(overrides?: Partial<{ tds_ppm: number | null; ph: number | null }>): void {
  const payload = {
    tds_ppm: Number((document.getElementById("wi-tds") as HTMLInputElement).value),
    ph: Number((document.getElementById("wi-ph") as HTMLInputElement).value),
    water_temp_c: Number((document.getElementById("wi-wtemp") as HTMLInputElement).value),
    ambient_temp_c: Number((document.getElementById("wi-atemp") as HTMLInputElement).value),
    relative_humidity_pct: Number((document.getElementById("wi-rh") as HTMLInputElement).value),
    force_retest_fail: whatIfForceRetestFail,
    ...overrides,
  };
  safeAction(() => api.post("/api/what-if", payload));
}

function bindWhatIfControls(): void {
  const schedulePush = () => {
    if (whatIfDebounce !== null) window.clearTimeout(whatIfDebounce);
    whatIfDebounce = window.setTimeout(() => pushWhatIf(), 120);
  };
  const tdsEl = document.getElementById("wi-tds") as HTMLInputElement;
  const phEl = document.getElementById("wi-ph") as HTMLInputElement;
  const wtEl = document.getElementById("wi-wtemp") as HTMLInputElement;
  const atEl = document.getElementById("wi-atemp") as HTMLInputElement;
  const rhEl = document.getElementById("wi-rh") as HTMLInputElement;

  tdsEl.oninput = () => { document.getElementById("wi-tds-val")!.textContent = `${tdsEl.value} ppm`; schedulePush(); };
  phEl.oninput = () => { document.getElementById("wi-ph-val")!.textContent = `${phEl.value} pH`; schedulePush(); };
  wtEl.oninput = () => { document.getElementById("wi-wtemp-val")!.textContent = `${wtEl.value} °C`; schedulePush(); };
  atEl.oninput = () => { document.getElementById("wi-atemp-val")!.textContent = `${atEl.value} °C`; schedulePush(); };
  rhEl.oninput = () => { document.getElementById("wi-rh-val")!.textContent = `${rhEl.value}%`; schedulePush(); };

  document.getElementById("btn-fail-ph")!.onclick = () => pushWhatIf({ ph: null });
  document.getElementById("btn-fail-tds")!.onclick = () => pushWhatIf({ tds_ppm: null });
  document.getElementById("btn-toggle-retest-fail")!.onclick = (e) => {
    whatIfForceRetestFail = !whatIfForceRetestFail;
    (e.target as HTMLElement).textContent = `Retest Fail: ${whatIfForceRetestFail ? "ON" : "OFF"}`;
    pushWhatIf();
  };
  document.getElementById("btn-restore-valid")!.onclick = () => {
    whatIfForceRetestFail = false;
    document.getElementById("btn-toggle-retest-fail")!.textContent = "Retest Fail: OFF";
    tdsEl.value = "320"; phEl.value = "7.4"; wtEl.value = "24.5";
    document.getElementById("wi-tds-val")!.textContent = "320 ppm";
    document.getElementById("wi-ph-val")!.textContent = "7.4 pH";
    document.getElementById("wi-wtemp-val")!.textContent = "24.5 °C";
    pushWhatIf();
  };
}

function renderTopbar(): void {
  const el = document.getElementById("topbar-controls");
  if (!el || !currentState) return;
  const s = currentState;
  el.innerHTML = `
    <span class="badge ${wsConnected ? "badge-green" : "badge-red"}">${wsConnected ? "CONNECTED" : "OFFLINE"}</span>
    <span class="badge badge-blue">${s.mode === "ESP32_LIVE" ? "ESP32 LIVE" : "DIGITAL TWIN"}</span>
    ${provenanceBadge(s.active_source)}
    <span class="topbar-divider"></span>
    <button class="btn btn-sm btn-primary" id="tb-start">Play</button>
    <button class="btn btn-sm" id="tb-pause">Pause</button>
    <button class="btn btn-sm" id="tb-reset">Reset</button>
    <span class="muted mono" style="font-size:11px">${s.replay.current_index}/${s.replay.total_records}</span>
  `;
  document.getElementById("tb-start")!.onclick = () => safeAction(() => api.post("/api/replay/start"));
  document.getElementById("tb-pause")!.onclick = () => safeAction(() => api.post("/api/replay/pause"));
  document.getElementById("tb-reset")!.onclick = () => safeAction(() => api.post("/api/replay/reset"));
}

function renderDecisionPanel(): void {
  const host = document.getElementById("area-c-decision");
  if (!host || !currentState) return;
  const s = currentState;
  const g = s.gateway;
  const d = s.decision;

  const stateCls =
    d.outcome === "GREEN" ? "state-green" : d.outcome === "AMBER" ? "state-amber" : d.outcome === "HOLD" ? "state-hold" : "state-red";
  const statusHeadline =
    d.outcome === "GREEN"
      ? "GREEN — REUSE"
      : d.outcome === "AMBER"
      ? "AMBER — TREAT AND RETEST"
      : d.outcome === "HOLD"
      ? "GREY — HOLD FOR VALIDATION"
      : "RED — REJECT / ISOLATE";

  const predSummary =
    s.ai.prediction_status === "READY" && s.ai.predicted_tds_next !== null
      ? `${s.ai.predicted_tds_next} ppm (MAE ${s.ai.validation_mae})`
      : "Warming up (<12 pts)";

  host.innerHTML = `
    <div class="decision-card ${stateCls}">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
        <span style="font-size:11px;font-weight:700;letter-spacing:0.08em;color:#F1E6CC">AQUALOOP AI DECISION GATEWAY</span>
        ${decisionBadge(d.outcome, g.decision_code)}
      </div>
      <div class="decision-status-title">${statusHeadline}</div>
      <div class="muted" style="line-height:1.45">${esc(g.explanation)}</div>

      <div class="decision-meta-grid">
        <div class="meta-item"><span>Data Validation</span><strong>${esc(g.data_validation_status)}</strong></div>
        <div class="meta-item"><span>Historical Analysis</span><strong>${esc(s.active_source)}</strong></div>
        <div class="meta-item"><span>AI Prediction (TDS)</span><strong class="mono">${esc(predSummary)}</strong></div>
        <div class="meta-item"><span>Safety Rules</span><strong>${esc(g.safety_rules_status)}</strong></div>
        <div class="meta-item"><span>Authorised Route</span><strong class="mono">${esc(d.route)}</strong></div>
        <div class="meta-item"><span>Retest Station</span><strong>${esc(s.treatment.retest_result)}</strong></div>
      </div>

      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <span class="badge ${s.valves.reuse_valve?.state === "OPEN" ? "badge-red" : "badge-gray"}">Reuse: ${esc(s.valves.reuse_valve?.state ?? "CLOSED")}</span>
        <span class="badge ${s.valves.treat_valve?.state === "OPEN" ? "badge-red" : "badge-gray"}">Treat: ${esc(s.valves.treat_valve?.state ?? "CLOSED")}</span>
        <span class="badge ${s.valves.reject_valve?.state === "OPEN" ? "badge-red" : "badge-gray"}">Reject: ${esc(s.valves.reject_valve?.state ?? "CLOSED")}</span>
      </div>

      <details class="rail-details">
        <summary><span>Rule &amp; Model Breakdown</span><span>▾</span></summary>
        <ul style="margin:6px 0 4px 16px;padding:0;font-size:11px;line-height:1.5;color:#F1E6CC">
          ${d.explanation_bullets.map((b) => `<li>${esc(b)}</li>`).join("")}
        </ul>
      </details>
    </div>
  `;
}

function renderSensorPanel(): void {
  const host = document.getElementById("area-b-sensors");
  if (!host || !currentState) return;
  const s = currentState;
  const items: Array<{ key: string; histKey: keyof SimulationState["history"][number]; title: string; wide?: boolean }> = [
    { key: "tds_ppm", histKey: "tds_ppm", title: "TDS" },
    { key: "ph", histKey: "ph", title: "Analog pH" },
    { key: "water_temp_c", histKey: "water_temp_c", title: "Water Temp" },
    { key: "ambient_temp_c", histKey: "ambient_temp_c", title: "Ambient Air" },
    { key: "relative_humidity_pct", histKey: "relative_humidity_pct", title: "Relative Humidity (DHT11)", wide: true },
  ];

  const tsShort = s.updated_at ? s.updated_at.slice(11, 19) + " UTC" : "--";

  host.innerHTML = `
    <div class="card">
      <h3>
        <span>Live Sensor Readings</span>
        <span class="mono" style="font-size:10.5px;color:var(--text-secondary)">${esc(tsShort)}</span>
      </h3>
      <div class="sensor-grid">
        ${items
          .map(({ key, histKey, title, wide }) => {
            const sr = s.sensors[key];
            if (!sr) return "";
            const valText = sr.value === null ? "N/A" : String(sr.value);
            const dotCol =
              sr.health === "OK" ? "#263E2D" : sr.health === "SUSPECT" ? "#F4512B" : sr.health === "FAILED" ? "#F4512B" : "#77715F";
            const trend = computeTrend(s.history, histKey);
            const sourceShort = sr.hardware_type === "PHYSICAL" ? "ESP32 · OWNED" : sr.hardware_type === "PROPOSED_PHYSICAL" ? "PROPOSED" : "VIRTUAL";

            return `
              <div class="sensor-card ${wide ? "span-2" : ""}">
                <div class="sensor-card-top">
                  <div class="sensor-id">
                    <span class="sensor-icon">${SENSOR_ICONS[key] || ""}</span>
                    <span>${esc(title)}</span>
                  </div>
                  <span class="trend-pill" style="color:${trend.color}">${esc(trend.symbol)}</span>
                </div>
                <div class="sensor-reading-row">
                  <div>
                    <span class="sensor-value">${esc(valText)}</span>
                    <span class="sensor-unit">${sr.value === null ? "" : esc(sr.unit)}</span>
                  </div>
                </div>
                <div class="sensor-footer">
                  <span><span class="status-dot" style="background:${dotCol}"></span>${esc(sr.health)}</span>
                  <span class="mono">${esc(sourceShort)}</span>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}

function renderTankSummaryStrip(): void {
  const el = document.getElementById("tank-summary-strip");
  if (!el || !currentState) return;
  const t = currentState.tanks;
  el.textContent = `Coll ${t.collection_tank?.level_pct.toFixed(0)}% · Reuse ${t.reuse_tank?.level_pct.toFixed(0)}% · Treat ${t.treatment_tank?.level_pct.toFixed(0)}% · Reject ${t.reject_tank?.level_pct.toFixed(0)}% · Rec ${currentState.analytics.recovery_pct.toFixed(0)}%`;
}

function renderTwinInspector(): void {
  const el = document.getElementById("twin-inspector");
  if (!el) return;
  if (!pickedComponent || !currentState) {
    el.style.display = "none";
    return;
  }
  const s = currentState;
  const p = pickedComponent;
  let liveHtml = "";
  if (p.stateKey?.startsWith("sensor:")) {
    const key = p.stateKey.split(":")[1];
    const sr = s.sensors[key];
    if (sr) liveHtml = `<div class="inspector-field"><div class="inspector-label">Live Reading</div><strong class="mono">${fmtNum(sr.value, sr.unit)}</strong> ${healthBadge(sr.health)}</div>`;
  } else if (p.stateKey?.startsWith("tank:")) {
    const t = s.tanks[p.stateKey.split(":")[1]];
    if (t) liveHtml = `<div class="inspector-field"><div class="inspector-label">Tank Level</div><strong class="mono">${t.level_pct.toFixed(1)}%</strong> (${t.volume_l.toFixed(0)} / ${t.capacity_l} L)</div>`;
  } else if (p.stateKey === "decision") {
    liveHtml = `<div class="inspector-field"><div class="inspector-label">Gateway Command</div>${decisionBadge(s.decision.outcome, s.decision.decision_code)}</div>`;
  }

  el.style.display = "block";
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
      <strong style="font-size:12.5px">${esc(p.name)}</strong>
      <button class="btn btn-sm" id="btn-close-inspector">Close</button>
    </div>
    <div style="margin:6px 0">${hwTypeBadge(p.ownership.startsWith("OWNED") ? "PHYSICAL" : p.ownership.startsWith("PROPOSED") ? "PROPOSED_PHYSICAL" : "VIRTUAL")}</div>
    ${liveHtml}
    <div class="inspector-field"><div class="inspector-label">Function</div><div>${esc(p.functionDesc)}</div></div>
    <div class="inspector-field"><div class="inspector-label">ESP32 Connection</div><div>${esc(p.esp32Connection)}</div></div>
  `;
  document.getElementById("btn-close-inspector")!.onclick = () => {
    pickedComponent = null;
    renderTwinInspector();
  };
}

async function openModal(kind: "dataset" | "logs"): Promise<void> {
  activeModal = kind;
  if (kind === "logs") {
    const res = await api.get<{ logs: any[] }>(`/api/logs?limit=100&decision=${encodeURIComponent(logsFilter)}`);
    cachedLogs = res.logs;
  } else if (kind === "dataset" && !datasetCtx.validationReport) {
    datasetCtx.validationReport = await api.get("/api/dataset/validation-report");
  }
  renderModal();
}

function closeModal(): void {
  activeModal = "none";
  document.getElementById("modal-host")!.innerHTML = "";
}

function renderModal(): void {
  const host = document.getElementById("modal-host")!;
  if (activeModal === "none" || !currentState) {
    host.innerHTML = "";
    return;
  }
  const title = activeModal === "dataset" ? "Dataset Upload & Replay" : "SQLite Decision & Audit Logs";
  const body = activeModal === "dataset" ? renderDatasetPage(currentState, datasetCtx) : renderLogsPage(cachedLogs, logsFilter);
  host.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-box">
        <div class="modal-header"><strong>${title}</strong><button class="btn btn-sm" id="btn-close-modal">Close</button></div>
        <div id="modal-body">${body}</div>
      </div>
    </div>
  `;
  document.getElementById("btn-close-modal")!.onclick = closeModal;
  document.getElementById("modal-backdrop")!.onclick = (e) => { if ((e.target as HTMLElement).id === "modal-backdrop") closeModal(); };
  if (activeModal === "dataset") bindDatasetModalEvents();
  if (activeModal === "logs") bindLogsModalEvents();
}

function bindDatasetModalEvents(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-replay]").forEach((btn) => {
    btn.onclick = () => safeAction(() => api.post(`/api/replay/${btn.dataset.replay}`));
  });
  const btnSynth = document.getElementById("btn-load-synthetic");
  if (btnSynth) {
    btnSynth.onclick = async () => {
      await safeAction(() => api.post("/api/replay/load-synthetic"));
      datasetCtx.validationReport = await api.get("/api/dataset/validation-report");
      datasetCtx.statusMsg = "Loaded seeded SYNTHETIC DEMO dataset.";
      renderModal();
    };
  }
  const btnUpload = document.getElementById("btn-upload-dataset");
  if (btnUpload) {
    btnUpload.onclick = async () => {
      const inp = document.getElementById("dataset-file-input") as HTMLInputElement;
      const file = inp.files?.[0];
      if (!file) { datasetCtx.statusMsg = "Select a .csv or .xlsx file first."; renderModal(); return; }
      try {
        const res = await api.uploadFile<any>("/api/dataset/upload", file);
        datasetCtx.uploadId = res.upload_id; datasetCtx.inspection = res.inspection;
        datasetCtx.mapping = res.suggested_mapping; datasetCtx.presets = res.presets || [];
        datasetCtx.statusMsg = `Uploaded ${file.name} (${res.inspection.row_count} rows). Click Validate & Load.`;
        renderModal();
      } catch (err: any) { datasetCtx.statusMsg = `Upload error: ${err.message}`; renderModal(); }
    };
  }
  const btnApply = document.getElementById("btn-apply-mapping");
  if (btnApply) {
    btnApply.onclick = async () => {
      if (!datasetCtx.uploadId) return;
      document.querySelectorAll<HTMLSelectElement>(".col-map-select").forEach((sel) => {
        datasetCtx.mapping[sel.dataset.field!] = sel.value || null;
      });
      const impute = (document.getElementById("chk-impute-missing") as HTMLInputElement)?.checked || false;
      const res = await api.post<any>("/api/dataset/apply-mapping", {
        upload_id: datasetCtx.uploadId, mapping: datasetCtx.mapping, impute_missing: impute,
      });
      datasetCtx.validationReport = res.validation_report;
      datasetCtx.statusMsg = `Loaded ${res.record_count} historical records for replay.`;
      renderModal();
    };
  }
}

function bindLogsModalEvents(): void {
  const sel = document.getElementById("logs-filter-select") as HTMLSelectElement | null;
  const refresh = async () => {
    const res = await api.get<{ logs: any[] }>(`/api/logs?limit=100&decision=${encodeURIComponent(logsFilter)}`);
    cachedLogs = res.logs;
    renderModal();
  };
  if (sel) sel.onchange = () => { logsFilter = sel.value; refresh(); };
  const btn = document.getElementById("btn-refresh-logs");
  if (btn) btn.onclick = refresh;
}

function applyStateToUI(state: SimulationState): void {
  currentState = state;
  twinScene?.applyState(state);
  renderTopbar();
  renderDecisionPanel();
  renderSensorPanel();
  renderTankSummaryStrip();
  renderTwinInspector();
}

async function bootstrap(): Promise<void> {
  buildShell();
  try {
    const init = await api.get<SimulationState>("/api/state");
    applyStateToUI(init);
  } catch { /* WS will sync */ }

  connectStateWebSocket(
    (state) => applyStateToUI(state),
    (connected) => { wsConnected = connected; renderTopbar(); }
  );
}

bootstrap();
