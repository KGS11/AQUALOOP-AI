/** Light Chart.js wrapper for live sensor trends and AI predictions. */

import {
  Chart,
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Legend,
  Tooltip,
} from "chart.js";
import type { SimulationState } from "../store/types";

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale, Legend, Tooltip);

const activeCharts = new Map<string, Chart>();

export function destroyAllCharts(): void {
  for (const ch of activeCharts.values()) {
    ch.destroy();
  }
  activeCharts.clear();
}

export function renderTdsChart(canvasId: string, state: SimulationState): void {
  const el = document.getElementById(canvasId) as HTMLCanvasElement | null;
  if (!el) return;

  const labels = state.history.map((h) => `#${h.step}`);
  const actual = state.history.map((h) => h.tds_ppm);
  const predicted = state.history.map((h) => h.predicted_tds_ppm);

  const existing = activeCharts.get(canvasId);
  if (existing && existing.canvas === el) {
    existing.data.labels = labels;
    existing.data.datasets[0].data = actual;
    existing.data.datasets[1].data = predicted;
    existing.update("none");
    return;
  }

  existing?.destroy();
  const chart = new Chart(el, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "Measured TDS (ppm)",
          data: actual,
          borderColor: "#38bdf8",
          backgroundColor: "rgba(56,189,248,0.15)",
          tension: 0.25,
          pointRadius: 2,
        },
        {
          label: "Predicted Next-Step TDS (ppm)",
          data: predicted,
          borderColor: "#f59e0b",
          borderDash: [5, 4],
          tension: 0.25,
          pointRadius: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      scales: {
        x: { ticks: { color: "#8fa5c7", maxTicksLimit: 10 }, grid: { color: "#1e293b" } },
        y: { ticks: { color: "#8fa5c7" }, grid: { color: "#1e293b" } },
      },
      plugins: { legend: { labels: { color: "#e6eefb" } } },
    },
  });
  activeCharts.set(canvasId, chart);
}

export function renderTempChart(canvasId: string, state: SimulationState): void {
  const el = document.getElementById(canvasId) as HTMLCanvasElement | null;
  if (!el) return;

  const labels = state.history.map((h) => `#${h.step}`);
  const waterT = state.history.map((h) => h.water_temp_c);
  const ambT = state.history.map((h) => h.ambient_temp_c);

  const existing = activeCharts.get(canvasId);
  if (existing && existing.canvas === el) {
    existing.data.labels = labels;
    existing.data.datasets[0].data = waterT;
    existing.data.datasets[1].data = ambT;
    existing.update("none");
    return;
  }

  existing?.destroy();
  const chart = new Chart(el, {
    type: "line",
    data: {
      labels,
      datasets: [
        { label: "Water Temp (°C)", data: waterT, borderColor: "#22c55e", tension: 0.25, pointRadius: 2 },
        { label: "Ambient Temp (°C)", data: ambT, borderColor: "#a78bfa", tension: 0.25, pointRadius: 2 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      scales: {
        x: { ticks: { color: "#8fa5c7", maxTicksLimit: 10 }, grid: { color: "#1e293b" } },
        y: { ticks: { color: "#8fa5c7" }, grid: { color: "#1e293b" } },
      },
      plugins: { legend: { labels: { color: "#e6eefb" } } },
    },
  });
  activeCharts.set(canvasId, chart);
}
