@echo off
title AquaLoop AI Launcher
setlocal
cd /d "%~dp0"
set "PATH=C:\Program Files\nodejs;%PATH%"

echo ============================================================
echo   AquaLoop AI - Adaptive Water Recovery 3D Digital Twin
echo ============================================================
echo Starting FastAPI Backend on http://127.0.0.1:8000 ...
start "AquaLoop Backend (FastAPI)" cmd /k ""%~dp0venv\Scripts\python.exe" -m uvicorn backend.main:app --host 127.0.0.1 --port 8000"

echo Starting Vite + Three.js Frontend on http://127.0.0.1:5173 ...
start "AquaLoop Frontend (Three.js)" cmd /k "cd /d "%~dp0frontend" && set PATH=C:\Program Files\nodejs;%PATH% && npm.cmd run dev"

timeout /t 4 /nobreak >nul
echo Opening http://127.0.0.1:5173 in your browser...
start "" "http://127.0.0.1:5173"
endlocal
