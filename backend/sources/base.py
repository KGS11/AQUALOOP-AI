"""Common DataSource interface."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Dict, Optional


class DataSource(ABC):
    name: str = "base"
    provenance: str = "SYNTHETIC DEMO"

    @abstractmethod
    def next_reading(self) -> Optional[Dict[str, Any]]:
        """Return the next canonical reading dict or None if unavailable/end."""

    def reset(self) -> None:
        pass
