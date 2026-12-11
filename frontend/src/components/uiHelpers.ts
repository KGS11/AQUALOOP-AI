/** Reusable badge, formatting, and escaping helpers for AquaLoop AI UI. */

import type { SensorReadingState, SimulationState } from "../store/types";

export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function fmtNum(v: number | null | undefined, unit = "", digits = 1): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "Not available";
  return `${Number(v).toFixed(digits)}${unit ? " " + unit : ""}`;
}

export function provenanceBadge(prov: string): string {
  const p = prov.toUpperCase();
  if (p.includes("ESP32")) return `<span class="badge badge-green">${esc(prov)}</span>`;
  if (p.includes("HISTORICAL")) return `<span class="badge badge-blue">${esc(prov)}</span>`;
  if (p.includes("NOT AVAILABLE")) return `<span class="badge badge-gray">NOT AVAILABLE</span>`;
  return `<span class="badge badge-amber">${esc(prov)}</span>`;
}

export function healthBadge(health: string): string {
  if (health === "OK") return `<span class="badge badge-green">OK</span>`;
  if (health === "SUSPECT") return `<span class="badge badge-amber">SUSPECT</span>`;
  if (health === "FAILED") return `<span class="badge badge-red">FAILED</span>`;
  return `<span class="badge badge-gray">NOT INSTALLED</span>`;
}

export function decisionBadge(outcome: string, route = ""): string {
  const text = route ? `${outcome} — ${route}` : outcome;
  if (outcome === "GREEN") return `<span class="badge badge-green">${esc(text)}</span>`;
  if (outcome === "AMBER") return `<span class="badge badge-amber">${esc(text)}</span>`;
  if (outcome === "HOLD") return `<span class="badge badge-hold">${esc(text)}</span>`;
  return `<span class="badge badge-red">${esc(text)}</span>`;
}

export function hwTypeBadge(hwType: string): string {
  if (hwType === "PHYSICAL") {
    return `<span class="badge badge-phys">PHYSICAL (OWNED)</span>`;
  }
  if (hwType === "PROPOSED_PHYSICAL") {
    return `<span class="badge badge-blue">PROPOSED PHYSICAL</span>`;
  }
  return `<span class="badge badge-virt">VIRTUAL / PROPOSED</span>`;
}

export function renderDecisionGatewayPanel(s: SimulationState): string {
  const g = s.gateway;
  const stateCls =
    s.decision.outcome === "GREEN"
      ? "state-green"
      : s.decision.outcome === "AMBER"
      ? "state-amber"
      : s.decision.outcome === "HOLD"
      ? "state-hold"
      : "state-red";
  const bannerCls =
    s.decision.outcome === "GREEN"
      ? "banner-green"
      : s.decision.outcome === "AMBER"
      ? "banner-amber"
      : s.decision.outcome === "HOLD"
      ? "banner-violet"
      : "banner-red";

  return `
    <div class="card card-gateway ${stateCls}">
      <h3>
        <span>AQUALOOP AI DECISION GATEWAY</span>
        <span>${decisionBadge(s.decision.outcome, g.decision_code)} <span class="badge ${g.authorisation_status === "AUTHORISED" ? "badge-green" : "badge-red"}">${esc(g.authorisation_status)}</span></span>
      </h3>
      <div class="grid grid-4" style="margin-bottom:8px;gap:8px">
        <div class="muted">Sensor data received: <strong>${esc(g.sensor_data_received)}</strong></div>
        <div class="muted">Data validation: <strong>${esc(g.data_validation_status)}</strong></div>
        <div class="muted">Dataset / Source: <strong>${esc(g.historical_dataset_status)}</strong></div>
        <div class="muted">AI analysis: <strong>${esc(g.ai_analysis_status)}</strong></div>
        <div class="muted">Safety rules: <strong>${esc(g.safety_rules_status)}</strong></div>
        <div class="muted">Control command: <code><strong>${esc(g.decision_code)}</strong></code></div>
        <div class="muted">Collection tank: <strong>${g.collection_tank_held ? "HELD / ISOLATED" : "ROUTING AUTHORISED"}</strong></div>
        <div class="muted">Valves: Reuse <strong>${esc(g.reuse_valve_status)}</strong> · Treat <strong>${esc(g.treatment_valve_status)}</strong> · Reject <strong>${esc(g.reject_valve_status)}</strong></div>
      </div>
      <div class="banner ${bannerCls}" style="margin-bottom:0">
        <div>
          <div style="font-weight:700">DECISION: ${esc(g.decision_label)}</div>
          <div class="muted" style="margin-top:3px">${esc(g.explanation)}</div>
        </div>
      </div>
    </div>
  `;
}

export function renderSensorCard(s: SensorReadingState): string {
  const valStr = s.value === null ? `<span class="muted">Not available</span>` : `${s.value} <span class="muted">${esc(s.unit)}</span>`;
  return `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-bottom:4px">
        <strong style="font-size:12px">${esc(s.display_name)}</strong>
        ${healthBadge(s.health)}
      </div>
      <div class="kpi-val">${valStr}</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px">
        ${provenanceBadge(s.provenance)}
        ${hwTypeBadge(s.hardware_type)}
        ${s.imputed ? `<span class="badge badge-amber">IMPUTED</span>` : ""}
      </div>
      <div class="muted" style="margin-top:5px">${esc(s.note)}</div>
    </div>
  `;
}

export function renderTankCard(tank: SimulationState["tanks"][string]): string {
  const col =
    tank.id === "reuse_tank"
      ? "#22c55e"
      : tank.id === "reject_tank"
      ? "#ef4444"
      : tank.id === "treatment_tank"
      ? "#f59e0b"
      : "#38bdf8";
  return `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong>${esc(tank.label)}</strong>
        <span class="badge ${tank.status === "NORMAL" ? "badge-blue" : "badge-amber"}">${esc(tank.status)}</span>
      </div>
      <div class="kpi-val">${tank.level_pct.toFixed(1)}% <span class="muted">(${tank.volume_l.toFixed(1)} / ${tank.capacity_l} L)</span></div>
      <div class="tank-bar-bg">
        <div class="tank-bar-fill" style="width:${Math.min(100, tank.level_pct)}%;background:${col}"></div>
      </div>
      <div class="muted">Updated exclusively by backend mass-balance model · <span class="badge badge-amber">SIMULATED</span></div>
    </div>
  `;
}
