from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


@dataclass
class ComparisonOutput:
    status: str
    engine_name: str = ""
    added_count: int = 0
    removed_count: int = 0
    modified_count: int = 0
    summary: str = ""
    result_json: dict[str, Any] = field(default_factory=dict)
    artifacts: list[dict[str, Any]] = field(default_factory=list)
    error_message: str | None = None


class BaseComparisonEngine(ABC):
    @abstractmethod
    def compare(self, source_bytes: bytes, target_bytes: bytes, metadata: dict[str, Any]) -> ComparisonOutput:
        """Compare source and target document bytes and return structured diff metadata."""
