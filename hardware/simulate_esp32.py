"""Simulate an ESP32 node posting live telemetry to AquaLoop AI Mode B (POST /api/ingest).

Usage:
    python hardware/simulate_esp32.py --url http://127.0.0.1:8000/api/ingest --count 10 --interval 1.5
"""

from __future__ import annotations

import argparse
import time
import requests


SAMPLE_SEQUENCE = [
    {"tds_ppm": 315.0, "water_temp_c": 24.4, "ambient_temp_c": 25.1, "relative_humidity_pct": 52.0},
    {"tds_ppm": 340.0, "water_temp_c": 25.0, "ambient_temp_c": 25.4, "relative_humidity_pct": 53.0},
    {"tds_ppm": 610.0, "water_temp_c": 28.5, "ambient_temp_c": 26.0, "relative_humidity_pct": 55.0},
    {"tds_ppm": 1420.0, "water_temp_c": 38.2, "ambient_temp_c": 27.5, "relative_humidity_pct": 49.0},
    {"tds_ppm": None, "water_temp_c": 26.0, "ambient_temp_c": 25.5, "relative_humidity_pct": 51.0},
]


def main() -> None:
    parser = argparse.ArgumentParser(description="Simulate ESP32 live telemetry for AquaLoop AI Mode B")
    parser.add_argument("--url", default="http://127.0.0.1:8000/api/ingest")
    parser.add_argument("--device-id", default="esp32-sim-01")
    parser.add_argument("--token", default="")
    parser.add_argument("--count", type=int, default=5)
    parser.add_argument("--interval", type=float, default=1.5)
    args = parser.parse_args()

    headers = {"Content-Type": "application/json"}
    if args.token:
        headers["X-API-Token"] = args.token

    for i in range(args.count):
        reading = dict(SAMPLE_SEQUENCE[i % len(SAMPLE_SEQUENCE)])
        reading["device_id"] = args.device_id
        # Note: pH, turbidity, flow are intentionally omitted because no physical sensors are owned
        resp = requests.post(args.url, json=reading, headers=headers, timeout=5)
        print(f"[{i+1}/{args.count}] HTTP {resp.status_code} -> {resp.text}")
        if i + 1 < args.count:
            time.sleep(args.interval)


if __name__ == "__main__":
    main()
