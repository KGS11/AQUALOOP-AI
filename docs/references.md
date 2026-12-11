# References, Licences, and Attributions

All application code in **AquaLoop AI** was written from scratch for this hackathon prototype. The references below were inspected for architectural ideas, telemetry conventions, and Three.js patterns. No code was copied from unlicensed repositories.

## 1. Inspected IoT & Water-Quality Repositories

| Repository | Inspection Status | Licence | Key Takeaways (Ideas Only) |
| --- | --- | --- | --- |
| https://github.com/j03rul4nd/digital-twin-water | Inspected (Three.js browser digital-twin water treatment starter kit) | **NO LICENSE FILE** (all rights reserved by default) | Architectural study only: ISA-101 industrial visual status / pulsing alarm glow on abnormal equipment, decoupled telemetry updates off the 3D render loop, and process-stage alert visualization. **No code copied.** |
| https://github.com/achmad-miftahurrojak/water-quality-monitor | Inspected README & LICENSE (ESP32 C++ / PlatformIO firmware) | **MIT License** | Studied ESP32 TDS + pH sampling, multi-sample ADC filtering, and keeping optional MQTT/OTA disabled until local credentials are configured. Firmware written cleanly from scratch. |
| https://github.com/mj-akash/iot-water-quality-monitoring-system | Inspected via GitHub API (Java / Spring Boot / MySQL / ESP32) | **NO LICENSE FILE** (all rights reserved by default) | Architectural reference only: ESP32-to-REST telemetry ingestion, sensor status tracking, and historical logging. **No code copied.** |
| https://github.com/divyasrijs/water-quality-monitoring | Inspected via GitHub API (JavaScript / MERN / Python simulator / MQTT) | **NO LICENSE FILE** (all rights reserved by default) | Architectural reference only: MQTT telemetry flow and Python-based synthetic sensor simulator script. **No code copied.** |
| https://github.com/sourav-s-b/woter-monitor | Inspected via GitHub API (C++ / ESP32) | **MIT License** | Studied ESP32 TDS + flow telemetry payload structuring. AquaLoop AI firmware sketch was written cleanly from scratch. |
| https://github.com/melt-founder/water-quality-monitor | Inspected via GitHub API (Python / FastAPI / MQTT / SQLite / ESP32) | **MIT License** | Studied FastAPI + SQLite + MQTT ingestion pipeline and statistical analytics layout. AquaLoop AI backend was implemented from scratch with strict safety-rule authority and mass-balance modelling. |

## 2. Three.js Documentation & Patterns
- **Three.js** (MIT License) — https://threejs.org/
- Three.js Examples (`OrbitControls`, `CSS2DRenderer`, `Raycaster`, `InstancedMesh` flow particles): https://threejs.org/examples/
- `GLTFLoader` documentation: https://threejs.org/docs/pages/GLTFLoader.html
- Loading 3D models guide: https://threejs.org/manual/pages/loading-3d-models.html

## 3. 3D Assets
- **All 3D geometry in AquaLoop AI is procedurally generated** with Three.js PBR materials (`MeshStandardMaterial` / `MeshPhysicalMaterial`) so the application works **100% offline** with zero third-party copyrighted 3D assets. `GLTFLoader` support is documented and ready if openly licensed (CC0 / CC-BY) `.glb` models are added later.

## 4. Python & npm Dependencies Installed

### Python (inside existing `venv`, PyPI)
- `fastapi` (MIT), `uvicorn` (BSD-3-Clause), `starlette` (BSD-3-Clause), `pydantic` (MIT), `websockets` (BSD-3-Clause)
- `pandas` (BSD-3-Clause), `numpy` (BSD-3-Clause), `scipy` (BSD-3-Clause), `scikit-learn` (BSD-3-Clause)
- `pyyaml` (MIT), `openpyxl` (MIT), `paho-mqtt` (EPL-2.0 / EDL-1.0), `python-dotenv` (BSD-3-Clause)
- `pytest` (MIT), `httpx` (BSD-3-Clause)

### Frontend (`frontend/`, npm)
- `three` (MIT), `@types/three` (MIT)
- `chart.js` (MIT)
- `vite` (MIT), `typescript` (Apache-2.0)
