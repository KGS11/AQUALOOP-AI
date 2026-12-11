/** AquaLoop AI Frontend Entry Point — 12 Pages, Live WebSocket State, 3D Digital Twin & Demo Tour. */

import "./styles.css";
import { api, connectStateWebSocket } from "./api/ws";
import type { SimulationState } from "./store/types";
import { AquaLoopDigitalTwin, type CameraFocusId, type ViewMode } from "./scene/digitalTwinEngine";
import { OWNED_HARDWARE_SPECS, type HardwareSpec } from "./scene/hardwareModels";
import { destroyAllCharts, renderTempChart, renderTdsChart } from "./components/charts";
import { decisionBadge, esc, fmtNum, healthBadge, hwTypeBadge, provenanceBadge } from "./components/uiHelpers";
import {
  renderAIPage,
  renderAnalyticsPage,
  renderCoolingPage,
  renderDecisionPage,
  renderOverviewPage,
  renderSensorsPage,
  renderStoragePage,
  renderTreatmentPage,
} from "./pages/pagesCore";
import {
  renderDatasetPage,
  renderHardwareConfigPage,
  renderLogsPage,
  sendTestEsp32Packet,
  type DatasetUIContext,
} from "./pages/pagesConfig";

type PageId =
  | "overview"
  | "twin"
  | "cooling"
  | "storage"
  | "sensors"
  | "dataset"
  | "ai"
  | "decision"
  | "treatment"
  | "analytics"
  | "logs"
  | "hardware";

const NAV_ITEMS: Array<{ id: PageId; label: string; group: string }> = [
  { id: "overview", label: "1. Executive Overview", group: "Core" },
  { id: "twin", label: "2. 3D Digital Twin", group: "Core" },
  { id: "cooling", label: "3. Data Centre Cooling", group: "System" },
  { id: "storage", label: "4. Collection & Storage", group: "System" },
  { id: "sensors", label: "5. Sensor Monitoring", group: "Data & AI" },
  { id: "dataset", label: "6. Dataset Upload & Replay", group: "Data & AI" },
  { id: "ai", label: "7. AI Prediction Engine", group: "Data & AI" },
  { id: "decision", label: "8. Decision & Safety Rules", group: "Control" },
  { id: "treatment", label: "9. Treatment & Routing", group: "Control" },
  { id: "analytics", label: "10. Recovery Analytics", group: "Insights" },
  { id: "logs", label: "11. History & Decision Logs", group: "Insights" },
  { id: "hardware", label: "12. Hardware & Config", group: "Setup" },
];

let currentPage: PageId = "twin"; // Default landing to main 3D Digital Twin experience
let currentState: SimulationState | null = null;
let wsConnected = false;
let twinScene: AquaLoopDigitalTwin | null = null;
let currentViewMode: ViewMode = "core";
let pickedComponent: HardwareSpec | null = null;
let labelsVisible = true;
let sensorOverlayVisible = true;
let lowGraphics = false;

const datasetCtx: DatasetUIContext = {
  uploadId: null,
  inspection: null,
  mapping: {},
  presets: [],
  validationReport: null,
  statusMsg: "",
};

let cachedLogs: any[] = [];
let logsFilter = "";
let cachedThresholds: any = null;
let demoTourTimer: number | null = null;
let demoTourStep = -1;

const DEMO_TOUR_STEPS: Array<{ scenario: string; text: string; view: ViewMode; camera: CameraFocusId }> = [
  { scenario: "good_water_quality", text: "Step 1/6 — AquaLoop AI Core (Good Water · 310 ppm): TDS & Temp probes stream to ESP32 → AI Engine approves Path A REUSE (GREEN).", view: "core", camera: "core" },
  { scenario: "moderate_water_quality", text: "Step 2/6 — Complete System (Moderate · 680 ppm): Exceeds direct reuse limit → Path B Treatment opens (Filtration → RO → Retest).", view: "system", camera: "treatment_station" },
  { scenario: "retest_pass", text: "Step 3/6 — Post-Treatment Retest PASS: RO reduces TDS to ~213 ppm → Retest PASS valve routes water to Approved Reuse Storage.", view: "system", camera: "reuse_storage" },
  { scenario: "retest_fail", text: "Step 4/6 — Post-Treatment Retest FAIL: Degraded RO fails mandatory retest → Retest FAIL valve isolates water to Reject Tank.", view: "system", camera: "system" },
  { scenario: "high_tds_concentration", text: "Step 5/6 — High TDS Concentration (1580 ppm): Hard safety rules block reuse → Path C REJECT / ISOLATE opens (RED).", view: "system", camera: "system" },
  { scenario: "sensor_failure", text: "Step 6/6 — Sensor Failure (Missing TDS): Required probe missing → CRITICAL alert raised, auto-reuse NEVER approved.", view: "core", camera: "sensor_station" },
];

function buildShell(): void {
  const root = document.getElementById("app")!;
  root.innerHTML = `
    <header class="topbar">
      <div class="brand">
        💧 AquaLoop AI <span class="sub">Digital Twin · Hackathon Prototype</span>
      </div>
      <div class="topbar-controls" id="topbar-controls"></div>
    </header>
    <aside class="sidebar" id="sidebar"></aside>
    <main class="main-area" id="main-area"></main>
    <div id="demo-toast-host"></div>
  `;
  renderSidebar();
}

function renderSidebar(): void {
  const sb = document.getElementById("sidebar")!;
  let html = "";
  let lastGroup = "";
  for (const item of NAV_ITEMS) {
    if (item.group !== lastGroup) {
      html += `<div class="nav-section">${esc(item.group)}</div>`;
      lastGroup = item.group;
    }
    html += `<button class="nav-btn ${currentPage === item.id ? "active" : ""}" data-page="${item.id}">${esc(item.label)}</button>`;
  }
  sb.innerHTML = html;
  sb.querySelectorAll<HTMLButtonElement>(".nav-btn").forEach((btn) => {
    btn.onclick = () => switchPage(btn.dataset.page as PageId);
  });
}

function renderTopbar(): void {
  const el = document.getElementById("topbar-controls");
  if (!el || !currentState) return;
  const s = currentState;
  el.innerHTML = `
    <span class="badge ${wsConnected ? "badge-green" : "badge-red"}">${wsConnected ? "WS LIVE" : "RECONNECTING"}</span>
    <span class="badge badge-blue">${s.mode === "ESP32_LIVE" ? "MODE B: ESP32" : "MODE A: TWIN"}</span>
    ${provenanceBadge(s.active_source)}
    ${decisionBadge(s.decision.outcome, s.decision.route)}
    <button class="btn btn-sm btn-green" id="tb-play" title="Start/Resume Replay">▶</button>
    <button class="btn btn-sm btn-amber" id="tb-pause" title="Pause Replay">⏸</button>
    <button class="btn btn-sm" id="tb-prev" title="Previous Record">⏮</button>
    <button class="btn btn-sm" id="tb-next" title="Next Record">⏭</button>
    <button class="btn btn-sm" id="tb-reset" title="Reset Simulation">↺</button>
    <span class="muted" style="white-space:nowrap">${s.replay.current_index}/${s.replay.total_records}</span>
    <button class="btn btn-sm btn-primary" id="tb-demo-tour">${demoTourTimer !== null ? "⏹ Stop Tour" : "🎬 Demo Tour"}</button>
  `;
  document.getElementById("tb-play")!.onclick = () => api.post("/api/replay/start");
  document.getElementById("tb-pause")!.onclick = () => api.post("/api/replay/pause");
  document.getElementById("tb-prev")!.onclick = () => api.post("/api/replay/prev");
  document.getElementById("tb-next")!.onclick = () => api.post("/api/replay/next");
  document.getElementById("tb-reset")!.onclick = () => api.post("/api/replay/reset");
  document.getElementById("tb-demo-tour")!.onclick = toggleDemoTour;
}

function toggleDemoTour(): void {
  if (demoTourTimer !== null) {
    window.clearInterval(demoTourTimer);
    demoTourTimer = null;
    demoTourStep = -1;
    document.getElementById("demo-toast-host")!.innerHTML = "";
    renderTopbar();
    return;
  }
  switchPage("twin");
  demoTourStep = -1;
  const runNext = () => {
    demoTourStep = (demoTourStep + 1) % DEMO_TOUR_STEPS.length;
    const step = DEMO_TOUR_STEPS[demoTourStep];
    api.post(`/api/scenarios/${step.scenario}`);
    if (twinScene) {
      currentViewMode = step.view;
      twinScene.setViewMode(step.view);
      twinScene.focusCamera(step.camera);
      syncViewTabsUI();
    }
    document.getElementById("demo-toast-host")!.innerHTML = `
      <div class="demo-toast">
        <div><strong>Hackathon Demo Tour:</strong> ${esc(step.text)}</div>
        <button class="btn btn-sm" id="btn-stop-tour-toast">Stop</button>
      </div>
    `;
    document.getElementById("btn-stop-tour-toast")!.onclick = toggleDemoTour;
  };
  runNext();
  demoTourTimer = window.setInterval(runNext, 5500);
  renderTopbar();
}

async function switchPage(page: PageId): Promise<void> {
  if (currentPage === "twin" && page !== "twin" && twinScene) {
    twinScene.dispose();
    twinScene = null;
  }
  destroyAllCharts();
  currentPage = page;
  renderSidebar();

  if (page === "logs") {
    const res = await api.get<{ logs: any[] }>(`/api/logs?limit=100&decision=${encodeURIComponent(logsFilter)}`);
    cachedLogs = res.logs;
  } else if (page === "hardware") {
    cachedThresholds = await api.get("/api/config/thresholds");
  } else if (page === "dataset" && !datasetCtx.validationReport) {
    datasetCtx.validationReport = await api.get("/api/dataset/validation-report");
  }

  renderMainArea(true);
}

function syncViewTabsUI(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-view-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.viewMode === currentViewMode);
  });
  const labBar = document.getElementById("twin-lab-bar");
  const focusBar = document.getElementById("twin-focus-bar");
  if (labBar) labBar.style.display = currentViewMode === "lab" ? "flex" : "none";
  if (focusBar) focusBar.style.display = currentViewMode === "lab" ? "none" : "flex";
}

function mountTwinPage(): void {
  const main = document.getElementById("main-area")!;
  main.classList.add("twin-mode");
  const labItems = Object.values(OWNED_HARDWARE_SPECS);

  main.innerHTML = `
    <div class="twin-wrapper">
      <div id="three-mount"></div>
      <div class="twin-hud-top">
        <div class="twin-hud-box" style="max-width:560px">
          <div class="twin-view-tabs" style="margin-bottom:6px">
            <button class="view-tab-btn active" data-view-mode="core">VIEW 1: AquaLoop AI Core</button>
            <button class="view-tab-btn" data-view-mode="system">VIEW 2: Complete System</button>
            <button class="view-tab-btn" data-view-mode="lab">VIEW 3: Hardware Lab (11)</button>
          </div>
          <div id="twin-status-hud"></div>
        </div>

        <div class="twin-hud-box" style="max-width:620px">
          <div id="twin-focus-bar" style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:5px">
            <button class="btn btn-sm btn-primary" data-cam="gateway">Focus AI Gateway</button>
            <button class="btn btn-sm" data-cam="esp32">Focus ESP32</button>
            <button class="btn btn-sm" data-cam="sensor_station">Sensor Station</button>
            <button class="btn btn-sm" data-cam="collection_tank">Collection Tank</button>
            <button class="btn btn-sm" data-cam="treatment_station">Treatment</button>
            <button class="btn btn-sm" data-cam="reuse_storage">Reuse Storage</button>
            <button class="btn btn-sm" data-cam="system">Complete System</button>
            <button class="btn btn-sm" data-cam="reset">Reset Cam</button>
          </div>
          <div id="twin-lab-bar" style="display:none;gap:4px;flex-wrap:wrap;margin-bottom:5px">
            ${labItems
              .map((h, i) => `<button class="btn btn-sm" data-lab-item="${esc(h.id)}">${i + 1}. ${esc(h.name.split(" ")[0])}</button>`)
              .join("")}
            <button class="btn btn-sm" data-cam="reset">All 11</button>
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            <button class="btn btn-sm" id="btn-toggle-labels">Labels: ON</button>
            <button class="btn btn-sm" id="btn-toggle-sensors">Sensors: ON</button>
            <button class="btn btn-sm" id="btn-toggle-lowgfx">Low GFX: OFF</button>
          </div>
        </div>
      </div>

      <div class="twin-inspector" id="twin-inspector" style="display:none"></div>

      <div class="twin-hud-bottom">
        <div class="twin-hud-box" style="display:flex;gap:5px;flex-wrap:wrap;max-width:760px">
          <span class="muted" style="align-self:center;margin-right:3px">Scenarios:</span>
          <button class="btn btn-sm btn-green" data-scenario="good_water_quality">A. Reuse</button>
          <button class="btn btn-sm btn-amber" data-scenario="ph_out_of_range">B. pH Range</button>
          <button class="btn btn-sm btn-red" data-scenario="high_tds_concentration">C. High TDS</button>
          <button class="btn btn-sm btn-red" data-scenario="sensor_failure">D. pH Fail (HOLD)</button>
          <button class="btn btn-sm btn-amber" data-scenario="temp_anomaly">E. Temp Anom</button>
          <button class="btn btn-sm btn-primary" data-scenario="retest_pass">F1. Retest PASS</button>
          <button class="btn btn-sm btn-amber" data-scenario="retest_fail">F2. Retest FAIL</button>
          <button class="btn btn-sm btn-red" data-scenario="multiple_sensor_issues">G. Multi-Fault</button>
        </div>

        <div class="twin-hud-box" style="max-width:560px">
          <div class="legend-grid">
            <span><span class="legend-dot" style="background:#22c55e"></span>Reuse</span>
            <span><span class="legend-dot" style="background:#f59e0b"></span>Treatment</span>
            <span><span class="legend-dot" style="background:#ef4444"></span>Reject/Isolate</span>
            <span><span class="legend-dot" style="background:#22d3ee"></span>Sensor & Data</span>
            <span><span class="legend-dot" style="background:#38bdf8"></span>Circulation</span>
            <span class="badge badge-phys">OWNED</span>
            <span class="badge badge-virt">VIRTUAL</span>
          </div>
        </div>
      </div>
    </div>
  `;

  const mount = document.getElementById("three-mount")!;
  twinScene = new AquaLoopDigitalTwin(mount, (spec) => {
    pickedComponent = spec;
    renderTwinInspector();
  });
  currentViewMode = "core";
  syncViewTabsUI();

  main.querySelectorAll<HTMLButtonElement>("[data-view-mode]").forEach((btn) => {
    btn.onclick = () => {
      const m = btn.dataset.viewMode as ViewMode;
      currentViewMode = m;
      twinScene?.setViewMode(m);
      syncViewTabsUI();
    };
  });

  main.querySelectorAll<HTMLButtonElement>("[data-cam]").forEach((btn) => {
    btn.onclick = () => {
      const cam = btn.dataset.cam as CameraFocusId;
      if (cam === "system") {
        currentViewMode = "system";
        twinScene?.setViewMode("system");
        syncViewTabsUI();
      } else {
        twinScene?.focusCamera(cam);
      }
    };
  });

  main.querySelectorAll<HTMLButtonElement>("[data-lab-item]").forEach((btn) => {
    btn.onclick = () => twinScene?.focusLabComponent(btn.dataset.labItem!);
  });

  main.querySelectorAll<HTMLButtonElement>("[data-scenario]").forEach((btn) => {
    btn.onclick = () => api.post(`/api/scenarios/${btn.dataset.scenario}`);
  });

  document.getElementById("btn-toggle-labels")!.onclick = (e) => {
    labelsVisible = !labelsVisible;
    twinScene?.setLabelsVisible(labelsVisible);
    (e.target as HTMLElement).textContent = `Labels: ${labelsVisible ? "ON" : "OFF"}`;
  };
  document.getElementById("btn-toggle-sensors")!.onclick = (e) => {
    sensorOverlayVisible = !sensorOverlayVisible;
    twinScene?.setSensorOverlayVisible(sensorOverlayVisible);
    (e.target as HTMLElement).textContent = `Sensors: ${sensorOverlayVisible ? "ON" : "OFF"}`;
  };
  document.getElementById("btn-toggle-lowgfx")!.onclick = (e) => {
    lowGraphics = !lowGraphics;
    twinScene?.setLowGraphics(lowGraphics);
    (e.target as HTMLElement).textContent = `Low GFX: ${lowGraphics ? "ON" : "OFF"}`;
  };

  if (currentState) {
    twinScene.applyState(currentState);
    updateTwinHud();
  }
}

function updateTwinHud(): void {
  const hud = document.getElementById("twin-status-hud");
  if (!hud || !currentState) return;
  const s = currentState;
  const openValve = Object.values(s.valves).find(
    (v) => (v.id === "reuse_valve" || v.id === "treat_valve" || v.id === "reject_valve") && v.state === "OPEN"
  );
  const predText =
    s.ai.prediction_status === "READY" && s.ai.predicted_tds_next !== null
      ? `Next ${s.ai.predicted_tds_next} ppm`
      : "Warming up";

  hud.innerHTML = `
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
      ${decisionBadge(s.decision.outcome, s.decision.decision_code)}
      <span class="badge ${s.gateway.authorisation_status === "AUTHORISED" ? "badge-green" : "badge-red"}">${esc(s.gateway.authorisation_status)}</span>
      ${provenanceBadge(s.active_source)}
    </div>
    <div class="pipeline-strip">
      <span class="pipe-step">Tank ${s.tanks.collection_tank?.level_pct.toFixed(0) ?? "--"}%</span>
      <span class="pipe-arrow">→</span>
      <span class="pipe-step">TDS ${fmtNum(s.sensors.tds_ppm?.value, "ppm")} · pH ${fmtNum(s.sensors.ph?.value, "", 2)} · ${fmtNum(s.sensors.water_temp_c?.value, "°C")}</span>
      <span class="pipe-arrow">→</span>
      <span class="pipe-step">ESP32</span>
      <span class="pipe-arrow">→</span>
      <span class="pipe-step">AI Gateway (${esc(predText)})</span>
      <span class="pipe-arrow">→</span>
      <span class="pipe-step">${esc(openValve ? openValve.route + " OPEN" : "HELD IN TANK")}</span>
    </div>
  `;
  renderTwinInspector();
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
  let statusLine = s.mode === "ESP32_LIVE" ? "ESP32 Live Telemetry" : "Connected / Simulated";
  let liveHtml = "";

  if (p.stateKey?.startsWith("sensor:")) {
    const key = p.stateKey.split(":")[1];
    const sr = s.sensors[key];
    if (sr) {
      statusLine = `${sr.health} · ${sr.provenance}`;
      const phExtra =
        key === "ph" && s.ph_sensor
          ? `<div class="muted" style="margin-top:4px">Analog Voltage: <strong>${s.ph_sensor.analog_voltage_v !== null ? s.ph_sensor.analog_voltage_v.toFixed(3) + " V" : "Not available"}</strong> · ADC: <code>${esc(s.ph_sensor.adc_pin)}</code></div>
             <div class="muted">Calibration: <strong>${esc(s.ph_sensor.calibration_status)}</strong> (${esc(s.ph_sensor.calibration_date)})</div>`
          : "";
      liveHtml = `
        <div class="inspector-field">
          <div class="inspector-label">Current Live Reading</div>
          <div style="font-size:15px;font-weight:700;margin:2px 0">${fmtNum(sr.value, sr.unit)}</div>
          <div>${healthBadge(sr.health)} ${provenanceBadge(sr.provenance)}</div>
          ${phExtra}
        </div>
      `;
    }
  } else if (p.stateKey?.startsWith("tank:")) {
    const tid = p.stateKey.split(":")[1];
    const t = s.tanks[tid];
    if (t) {
      statusLine = `${t.status} · Mass-Balance Driven`;
      liveHtml = `
        <div class="inspector-field">
          <div class="inspector-label">Live Tank Volume & Source</div>
          <div><strong>${t.level_pct.toFixed(1)}%</strong> (${t.volume_l.toFixed(1)} / ${t.capacity_l} L)</div>
          <div class="muted">Source: ${esc(s.water_source_label)}</div>
        </div>
      `;
    }
  } else if (p.stateKey?.startsWith("valve:")) {
    const vid = p.stateKey.split(":")[1];
    const v = s.valves[vid];
    if (v) {
      statusLine = `Valve ${v.state} · Physical Relay ${v.physical_relay_enabled ? "ENABLED" : "DISABLED"}`;
      liveHtml = `
        <div class="inspector-field">
          <div class="inspector-label">Live Control State</div>
          <div>State: <strong>${esc(v.state)}</strong> · Physical Actuation: <span class="badge badge-red">${v.physical_relay_enabled ? "ENABLED" : "DISABLED (SAFE)"}</span></div>
        </div>
      `;
    }
  } else if (p.stateKey === "decision") {
    statusLine = `${s.decision.outcome} — ${s.decision.route}`;
    liveHtml = `
      <div class="inspector-field">
        <div class="inspector-label">Live AI & Decision Engine</div>
        <div>${decisionBadge(s.decision.outcome, s.decision.route)}</div>
        <div class="muted" style="margin-top:4px">${esc(s.decision.summary)}</div>
        <div class="muted" style="margin-top:3px">Forecast: ${s.ai.prediction_status === "READY" ? `${s.ai.predicted_tds_next} ppm (MAE ${s.ai.validation_mae})` : "Insufficient data"}</div>
      </div>
    `;
  } else if (p.stateKey === "treatment") {
    statusLine = `Stage: ${s.treatment.stage} · Retest: ${s.treatment.retest_result}`;
    liveHtml = `
      <div class="inspector-field">
        <div class="inspector-label">Treatment & Retest Status</div>
        <div>Post-Filtration TDS: <strong>${fmtNum(s.treatment.post_filtration_tds_ppm, "ppm")}</strong> (0% salt removal)</div>
        <div>Post-RO TDS: <strong>${fmtNum(s.treatment.post_ro_tds_ppm, "ppm")}</strong> · Retest: <strong>${esc(s.treatment.retest_result)}</strong></div>
      </div>
    `;
  }

  el.style.display = "block";
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px">
      <strong style="font-size:13px">${esc(p.name)}</strong>
      <button class="btn btn-sm" id="btn-close-inspector">✕</button>
    </div>
    <div style="margin:5px 0;display:flex;gap:5px;flex-wrap:wrap">
      ${hwTypeBadge(p.ownership.startsWith("OWNED") ? "PHYSICAL" : "VIRTUAL")}
      <span class="badge badge-blue">${esc(statusLine)}</span>
    </div>
    ${liveHtml}
    <div class="inspector-field"><div class="inspector-label">Function</div><div>${esc(p.functionDesc)}</div></div>
    <div class="inspector-field"><div class="inspector-label">Role in AquaLoop AI</div><div>${esc(p.roleInAquaLoop)}</div></div>
    <div class="inspector-field"><div class="inspector-label">Connection to ESP32</div><div>${esc(p.esp32Connection)}</div></div>
    <div class="inspector-field"><div class="inspector-label">Inputs / Outputs</div><div>${esc(p.inputsOutputs)}</div></div>
    <div class="inspector-field"><div class="inspector-label">Location & Ownership</div><div>${esc(p.location)} · <strong>${esc(p.ownership)}</strong></div></div>
  `;
  document.getElementById("btn-close-inspector")!.onclick = () => {
    pickedComponent = null;
    renderTwinInspector();
  };
}

function renderMainArea(forceRemount = false): void {
  if (!currentState) return;
  const main = document.getElementById("main-area")!;

  if (currentPage === "twin") {
    if (forceRemount || !twinScene) {
      mountTwinPage();
    } else {
      twinScene.applyState(currentState);
      updateTwinHud();
    }
    return;
  }

  main.classList.remove("twin-mode");
  const s = currentState;

  if (currentPage === "overview") {
    main.innerHTML = renderOverviewPage(s);
    renderTdsChart("chart-overview-tds", s);
    bindScenarioButtons(main);
  } else if (currentPage === "cooling") {
    main.innerHTML = renderCoolingPage(s);
  } else if (currentPage === "storage") {
    main.innerHTML = renderStoragePage(s);
  } else if (currentPage === "sensors") {
    main.innerHTML = renderSensorsPage(s);
    renderTdsChart("chart-sensors-tds", s);
    renderTempChart("chart-sensors-temp", s);
    const btnCal = document.getElementById("btn-cal-ph");
    if (btnCal) btnCal.onclick = () => api.post("/api/calibration/ph", { buffers: ["pH 4.01", "pH 7.00", "pH 10.01"], temp_compensation_enabled: true });
    const btnInval = document.getElementById("btn-inval-ph");
    if (btnInval) btnInval.onclick = () => api.post("/api/calibration/ph/invalidate");
  } else if (currentPage === "dataset") {
    if (!forceRemount && document.activeElement && main.contains(document.activeElement)) {
      // Avoid clobbering form inputs while user is typing/selecting
      return;
    }
    main.innerHTML = renderDatasetPage(s, datasetCtx);
    bindDatasetEvents(main);
  } else if (currentPage === "ai") {
    main.innerHTML = renderAIPage(s);
    renderTdsChart("chart-ai-tds", s);
  } else if (currentPage === "decision") {
    main.innerHTML = renderDecisionPage(s);
  } else if (currentPage === "treatment") {
    main.innerHTML = renderTreatmentPage(s);
    bindScenarioButtons(main);
  } else if (currentPage === "analytics") {
    main.innerHTML = renderAnalyticsPage(s);
  } else if (currentPage === "logs") {
    main.innerHTML = renderLogsPage(cachedLogs, logsFilter);
    bindLogsEvents();
  } else if (currentPage === "hardware") {
    if (!forceRemount && document.activeElement && main.contains(document.activeElement)) {
      return;
    }
    main.innerHTML = renderHardwareConfigPage(s, cachedThresholds);
    bindHardwareEvents(main);
  }
}

function bindScenarioButtons(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>("[data-scenario]").forEach((btn) => {
    btn.onclick = () => api.post(`/api/scenarios/${btn.dataset.scenario}`);
  });
}

function bindDatasetEvents(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>("[data-replay]").forEach((btn) => {
    btn.onclick = () => api.post(`/api/replay/${btn.dataset.replay}`);
  });
  const speedSel = document.getElementById("replay-speed-select") as HTMLSelectElement | null;
  if (speedSel) {
    speedSel.onchange = () => api.post("/api/replay/speed", { speed: Number(speedSel.value) });
  }
  const scrubber = document.getElementById("replay-scrubber") as HTMLInputElement | null;
  if (scrubber) {
    scrubber.onchange = () => api.post("/api/replay/seek", { index: Number(scrubber.value) });
  }
  const btnSynth = document.getElementById("btn-load-synthetic");
  if (btnSynth) {
    btnSynth.onclick = async () => {
      await api.post("/api/replay/load-synthetic");
      datasetCtx.validationReport = await api.get("/api/dataset/validation-report");
      datasetCtx.statusMsg = "Loaded seeded SYNTHETIC DEMO dataset (96 steps).";
      renderMainArea(true);
    };
  }
  const btnUpload = document.getElementById("btn-upload-dataset");
  if (btnUpload) {
    btnUpload.onclick = async () => {
      const inp = document.getElementById("dataset-file-input") as HTMLInputElement;
      const file = inp.files?.[0];
      if (!file) {
        datasetCtx.statusMsg = "Please choose a .csv or .xlsx file first.";
        renderMainArea(true);
        return;
      }
      try {
        const res = await api.uploadFile<any>("/api/dataset/upload", file);
        datasetCtx.uploadId = res.upload_id;
        datasetCtx.inspection = res.inspection;
        datasetCtx.mapping = res.suggested_mapping;
        datasetCtx.presets = res.presets || [];
        datasetCtx.statusMsg = `Uploaded ${file.name} (${res.inspection.row_count} rows). Review suggested column mapping and click Validate & Load.`;
        renderMainArea(true);
      } catch (err: any) {
        datasetCtx.statusMsg = `Upload error: ${err.message}`;
        renderMainArea(true);
      }
    };
  }
  const presetSel = document.getElementById("preset-select") as HTMLSelectElement | null;
  if (presetSel) {
    presetSel.onchange = () => {
      const p = datasetCtx.presets.find((x) => x.id === presetSel.value);
      if (p) {
        datasetCtx.mapping = { ...p.mapping };
        renderMainArea(true);
      }
    };
  }
  const btnSavePreset = document.getElementById("btn-save-preset");
  if (btnSavePreset) {
    btnSavePreset.onclick = async () => {
      collectMappingFromDom();
      const name = (document.getElementById("preset-name-input") as HTMLInputElement).value.trim() || "Custom Preset";
      await api.post("/api/dataset/presets", { name, mapping: datasetCtx.mapping });
      const res = await api.get<{ presets: any[] }>("/api/dataset/presets");
      datasetCtx.presets = res.presets;
      datasetCtx.statusMsg = `Saved mapping preset '${name}'.`;
      renderMainArea(true);
    };
  }
  const btnApply = document.getElementById("btn-apply-mapping");
  if (btnApply) {
    btnApply.onclick = async () => {
      if (!datasetCtx.uploadId) return;
      collectMappingFromDom();
      const impute = (document.getElementById("chk-impute-missing") as HTMLInputElement)?.checked || false;
      const res = await api.post<any>("/api/dataset/apply-mapping", {
        upload_id: datasetCtx.uploadId,
        mapping: datasetCtx.mapping,
        impute_missing: impute,
      });
      datasetCtx.validationReport = res.validation_report;
      datasetCtx.statusMsg = `Validated & loaded ${res.record_count} historical records for replay.`;
      renderMainArea(true);
    };
  }
}

function collectMappingFromDom(): void {
  document.querySelectorAll<HTMLSelectElement>(".col-map-select").forEach((sel) => {
    const f = sel.dataset.field!;
    datasetCtx.mapping[f] = sel.value || null;
  });
}

function bindLogsEvents(): void {
  const sel = document.getElementById("logs-filter-select") as HTMLSelectElement | null;
  const refresh = async () => {
    const res = await api.get<{ logs: any[] }>(`/api/logs?limit=100&decision=${encodeURIComponent(logsFilter)}`);
    cachedLogs = res.logs;
    renderMainArea(true);
  };
  if (sel) {
    sel.onchange = () => {
      logsFilter = sel.value;
      refresh();
    };
  }
  const btn = document.getElementById("btn-refresh-logs");
  if (btn) btn.onclick = refresh;
}

function bindHardwareEvents(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((btn) => {
    btn.onclick = () => api.post("/api/mode", { mode: btn.dataset.mode });
  });
  const btnSim = document.getElementById("btn-sim-esp32");
  if (btnSim) btnSim.onclick = () => sendTestEsp32Packet();

  const btnSave = document.getElementById("btn-save-thresholds");
  if (btnSave && cachedThresholds) {
    btnSave.onclick = async () => {
      const cfg = structuredClone(cachedThresholds);
      cfg.parameters.tds_ppm.reuse_max = Number((document.getElementById("th-tds-reuse") as HTMLInputElement).value);
      cfg.parameters.tds_ppm.treat_max = Number((document.getElementById("th-tds-treat") as HTMLInputElement).value);
      cfg.parameters.water_temp_c.reuse_max = Number((document.getElementById("th-temp-reuse") as HTMLInputElement).value);
      cfg.parameters.water_temp_c.treat_max = Number((document.getElementById("th-temp-treat") as HTMLInputElement).value);
      cfg.parameters.ph.reuse_min = Number((document.getElementById("th-ph-min") as HTMLInputElement).value);
      cfg.parameters.ph.reuse_max = Number((document.getElementById("th-ph-max") as HTMLInputElement).value);
      cfg.parameters.ph.required_for_reuse = (document.getElementById("th-ph-req") as HTMLInputElement).checked;
      cfg.parameters.turbidity_ntu.reuse_max = Number((document.getElementById("th-turb-reuse") as HTMLInputElement).value);
      cfg.parameters.turbidity_ntu.required_for_reuse = (document.getElementById("th-turb-req") as HTMLInputElement).checked;
      cachedThresholds = await api.put("/api/config/thresholds", cfg);
      const st = document.getElementById("th-save-status");
      if (st) st.textContent = "Saved illustrative demo thresholds!";
    };
  }
}

async function bootstrap(): Promise<void> {
  buildShell();
  try {
    currentState = await api.get<SimulationState>("/api/state");
    renderTopbar();
    renderMainArea(true);
  } catch {
    // WebSocket will populate once backend is reachable
  }

  connectStateWebSocket(
    (state) => {
      currentState = state;
      renderTopbar();
      renderMainArea(false);
    },
    (connected) => {
      wsConnected = connected;
      renderTopbar();
    }
  );
}

bootstrap();
