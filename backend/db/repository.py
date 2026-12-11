"""SQLite persistence layer for AquaLoop AI decision logs and history."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List
import csv
import io
import json
import sqlite3

from backend.config_loader import DB_PATH


class DecisionRepository:
    def __init__(self, db_path: Path = DB_PATH) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS decision_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    record_id TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    provenance TEXT NOT NULL,
                    tds_ppm REAL,
                    water_temp_c REAL,
                    ph REAL,
                    turbidity_ntu REAL,
                    inputs_json TEXT NOT NULL,
                    rules_json TEXT NOT NULL,
                    ml_json TEXT NOT NULL,
                    decision TEXT NOT NULL,
                    route TEXT NOT NULL,
                    explanation TEXT NOT NULL,
                    valves_json TEXT NOT NULL
                )
                """
            )
            conn.commit()

    def insert_log(
        self,
        timestamp: str,
        record_id: str,
        mode: str,
        provenance: str,
        sensors_dict: Dict[str, Any],
        rules_list: List[Dict[str, Any]],
        ai_dict: Dict[str, Any],
        decision: str,
        route: str,
        explanation: str,
        valves_dict: Dict[str, Any],
    ) -> int:
        tds = sensors_dict.get("tds_ppm", {}).get("value")
        wtemp = sensors_dict.get("water_temp_c", {}).get("value")
        ph = sensors_dict.get("ph", {}).get("value")
        turb = sensors_dict.get("turbidity_ntu", {}).get("value")

        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO decision_logs (
                    timestamp, record_id, mode, provenance,
                    tds_ppm, water_temp_c, ph, turbidity_ntu,
                    inputs_json, rules_json, ml_json,
                    decision, route, explanation, valves_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    timestamp,
                    record_id,
                    mode,
                    provenance,
                    tds,
                    wtemp,
                    ph,
                    turb,
                    json.dumps(sensors_dict),
                    json.dumps(rules_list),
                    json.dumps(ai_dict),
                    decision,
                    route,
                    explanation,
                    json.dumps(valves_dict),
                ),
            )
            conn.commit()
            return int(cur.lastrowid or 0)

    def fetch_logs(self, limit: int = 100, decision_filter: str = "") -> List[Dict[str, Any]]:
        with self._connect() as conn:
            if decision_filter:
                rows = conn.execute(
                    "SELECT * FROM decision_logs WHERE decision = ? ORDER BY id DESC LIMIT ?",
                    (decision_filter.upper(), limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM decision_logs ORDER BY id DESC LIMIT ?",
                    (limit,),
                ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["inputs"] = json.loads(d.pop("inputs_json"))
            d["rules"] = json.loads(d.pop("rules_json"))
            d["ml"] = json.loads(d.pop("ml_json"))
            d["valves"] = json.loads(d.pop("valves_json"))
            out.append(d)
        return out

    def export_csv(self, limit: int = 1000) -> str:
        logs = self.fetch_logs(limit=limit)
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "id", "timestamp", "record_id", "mode", "provenance",
            "tds_ppm", "water_temp_c", "ph", "turbidity_ntu",
            "decision", "route", "explanation",
        ])
        for row in logs:
            writer.writerow([
                row["id"], row["timestamp"], row["record_id"], row["mode"], row["provenance"],
                row["tds_ppm"], row["water_temp_c"], row["ph"], row["turbidity_ntu"],
                row["decision"], row["route"], row["explanation"],
            ])
        return buf.getvalue()

    def clear_logs(self) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM decision_logs")
            conn.commit()
