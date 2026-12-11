"""Dataset replay source supporting start, pause, resume, reset, step, seek."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from backend.sources.base import DataSource


class DatasetReplaySource(DataSource):
    def __init__(
        self,
        records: List[Dict[str, Any]],
        dataset_name: str = "uploaded_dataset",
        provenance: str = "HISTORICAL DATASET",
        validation_report: Optional[Dict[str, Any]] = None,
    ) -> None:
        self.name = "dataset_replay"
        self.records = records
        self.dataset_name = dataset_name
        self.provenance = provenance
        self.validation_report = validation_report or {}
        self.index: int = 0

    @property
    def total(self) -> int:
        return len(self.records)

    def current_reading(self) -> Optional[Dict[str, Any]]:
        if not self.records:
            return None
        idx = max(0, min(self.index, len(self.records) - 1))
        return self.records[idx]

    def next_reading(self) -> Optional[Dict[str, Any]]:
        if not self.records or self.index >= len(self.records):
            return None
        rec = self.records[self.index]
        self.index += 1
        return rec

    def prev_reading(self) -> Optional[Dict[str, Any]]:
        if not self.records:
            return None
        self.index = max(0, self.index - 2)
        return self.next_reading()

    def seek(self, position: int) -> Optional[Dict[str, Any]]:
        if not self.records:
            return None
        self.index = max(0, min(position, len(self.records) - 1))
        return self.next_reading()

    def reset(self) -> None:
        self.index = 0
