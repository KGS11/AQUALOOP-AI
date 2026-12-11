# AquaLoop AI

**Adaptive Water Recovery Intelligence for Data Centre Cooling Systems**

## Project Structure

- `app.py` — Streamlit application entry point (starter welcome page)
- `config.py` — Project paths and environment configuration
- `data/` — Datasets and telemetry samples
- `models/` — Trained models and serialized artifacts
- `components/` — Reusable UI components
- `simulation/` — Cooling system and water recovery simulation modules
- `hardware/` — Sensor and hardware integration utilities
- `analytics/` — Data processing and analytics modules
- `database/` — Local SQLite (`sqlite3`) storage
- `assets/` — Images, icons, and static assets

## Running Locally

From `C:\Users\hp\Desktop\AquaLoop_AI`:

```powershell
.\venv\Scripts\python.exe -m streamlit run app.py
```

Or if the virtual environment is already activated:

```powershell
python -m streamlit run app.py
```


---

## Full-Stack 3D Digital Twin Platform (FastAPI + Three.js)

### One-Command Launch (Windows)
Double-click or run from PowerShell/Command Prompt:
```cmd
run_aqualoop.bat
```
This launches:
- **Backend (FastAPI + WebSocket + SQLite):** `http://127.0.0.1:8000`
- **Frontend (Vite + TypeScript + Three.js 3D Digital Twin):** `http://127.0.0.1:5173`

### Manual Launch Commands
**Terminal 1 — Backend:**
```powershell
cd C:\Users\hp\Desktop\AquaLoop_AI
.\venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — Frontend:**
```powershell
cd C:\Users\hp\Desktop\AquaLoop_AI\frontend
npm.cmd run dev
```

### Testing Mode B (ESP32 Live Telemetry Without Hardware)
```powershell
cd C:\Users\hp\Desktop\AquaLoop_AI
.\venv\Scripts\python.exe hardware\simulate_esp32.py --count 5 --interval 1.5
```

### Running Automated Tests
```powershell
cd C:\Users\hp\Desktop\AquaLoop_AI
.\venv\Scripts\python.exe -m pytest backend/tests/test_aqualoop.py -v
```

### Safety & Hardware Notes
See `docs/hardware_notes.md`, `docs/architecture.md`, `docs/references.md`, and `docs/test_report.md`.
- Physical relay actuation is **DISABLED by default** (`config/system.yaml` & `firmware/esp32_aqualoop/esp32_aqualoop.ino`).
- All water-quality thresholds are **illustrative demo thresholds** (not industry standards and never drinking-water limits).
- All water-recovery and freshwater-savings figures are **simulated against a stated baseline, not experimentally validated**.
