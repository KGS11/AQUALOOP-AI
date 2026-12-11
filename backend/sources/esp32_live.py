"""ESP32 live telemetry data source (HTTP POST /api/ingest and optional MQTT)."""

from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
from typing import Any, Callable, Deque, Dict, Optional
import json
import threading

from backend.sources.base import DataSource


class Esp32LiveSource(DataSource):
    def __init__(self, on_mqtt_record: Optional[Callable[[Dict[str, Any]], None]] = None) -> None:
        self.name = "esp32_live"
        self.provenance = "ESP32 LIVE"
        self._queue: Deque[Dict[str, Any]] = deque(maxlen=500)
        self.last_seen: Optional[str] = None
        self.last_device_id: Optional[str] = None
        self.mqtt_connected: bool = False
        self._mqtt_client: Any = None
        self._on_mqtt_record = on_mqtt_record
        self._counter = 0

    def ingest_payload(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        self._counter += 1
        now = datetime.now(timezone.utc).isoformat()
        ts = payload.get("timestamp") or now
        device_id = str(payload.get("device_id") or "esp32-node-01")
        self.last_seen = now
        self.last_device_id = device_id

        values: Dict[str, Optional[float]] = {
            "tds_ppm": _opt_float(payload.get("tds_ppm")),
            "water_temp_c": _opt_float(payload.get("water_temp_c")),
            "ambient_temp_c": _opt_float(payload.get("ambient_temp_c")),
            "relative_humidity_pct": _opt_float(payload.get("relative_humidity_pct")),
            # Un-owned sensors remain None unless explicitly supplied
            "ph": _opt_float(payload.get("ph")),
            "turbidity_ntu": _opt_float(payload.get("turbidity_ntu")),
            "flow_lpm": _opt_float(payload.get("flow_lpm")),
        }

        rec = {
            "record_id": f"esp32_{device_id}_{self._counter}",
            "timestamp": str(ts),
            "device_id": device_id,
            "values": values,
            "ph_voltage_v": _opt_float(payload.get("ph_voltage_v")),
            "imputed_fields": [],
            "water_source": str(payload.get("water_source") or "Cooling Tower Blowdown (ESP32 Live)"),
            "provenance": "ESP32 LIVE",
        }
        self._queue.append(rec)
        return rec

    def next_reading(self) -> Optional[Dict[str, Any]]:
        if not self._queue:
            return None
        return self._queue.popleft()

    def start_mqtt(self, host: str, port: int, topic: str) -> bool:
        try:
            import paho.mqtt.client as mqtt  # type: ignore

            client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)

            def on_connect(_client: Any, _userdata: Any, _flags: Any, rc: Any, _props: Any = None) -> None:
                self.mqtt_connected = (rc == 0)
                if self.mqtt_connected:
                    _client.subscribe(topic)

            def on_disconnect(_client: Any, _userdata: Any, _flags: Any, _rc: Any, _props: Any = None) -> None:
                self.mqtt_connected = False

            def on_message(_client: Any, _userdata: Any, msg: Any) -> None:
                try:
                    data = json.loads(msg.payload.decode("utf-8"))
                    if "device_id" not in data:
                        parts = str(msg.topic).split("/")
                        if len(parts) >= 2:
                            data["device_id"] = parts[1]
                    rec = self.ingest_payload(data)
                    if self._on_mqtt_record:
                        self._on_mqtt_record(rec)
                except Exception:
                    pass

            client.on_connect = on_connect
            client.on_disconnect = on_disconnect
            client.on_message = on_message
            client.connect_async(host, int(port), 60)
            client.loop_start()
            self._mqtt_client = client
            return True
        except Exception:
            self.mqtt_connected = False
            return False

    def stop_mqtt(self) -> None:
        if self._mqtt_client is not None:
            try:
                self._mqtt_client.loop_stop()
                self._mqtt_client.disconnect()
            except Exception:
                pass
            self._mqtt_client = None
        self.mqtt_connected = False


def _opt_float(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        return round(float(val), 3)
    except (TypeError, ValueError):
        return None
