import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

from src.config import load_config
from src.engines.router import run_comparison
from src.utils.ai_summarizer import enrich_output_with_ai_insights
from src.utils.file_guards import ComparisonGuardError, FileSafetyLimits


class LocalDiskStorage:
    def __init__(self, base_dir: str):
        self.base_dir = Path(base_dir).resolve()

    def _resolve(self, storage_key: str) -> Path:
        clean_key = str(storage_key or "").lstrip("/").replace("..", "")
        resolved = (self.base_dir / clean_key).resolve()
        if not str(resolved).startswith(str(self.base_dir)):
            raise ValueError(f"Invalid storage key: {storage_key}")
        return resolved

    def download_bytes(self, storage_key: str) -> bytes:
        return self._resolve(storage_key).read_bytes()

    def upload_bytes(self, storage_key: str, data: bytes, content_type: str = "") -> str:
        target = self._resolve(storage_key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return storage_key


def _utc_iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def main() -> int:
    raw = sys.stdin.read()
    payload = json.loads(raw)
    cfg = load_config()
    local_dir = payload.get("localStorageDir") or os.getenv(
        "LOCAL_STORAGE_DIR", "D:/hydro-copy/Hydro/workflow-backend/storage/files"
    )
    storage = LocalDiskStorage(local_dir)
    limits = FileSafetyLimits(max_bytes=cfg.max_file_mb * 1024 * 1024)

    comparison_id = payload.get("comparisonId")
    organization_id = payload.get("organizationId")
    task_id = payload.get("taskId")
    source = payload.get("source") or {}
    target = payload.get("target") or {}
    started_at = _utc_iso_now()

    try:
        src_bytes = storage.download_bytes(source["storageKey"])
        tgt_bytes = storage.download_bytes(target["storageKey"])
        metadata = {
            "comparisonId": comparison_id,
            "organizationId": organization_id,
            "taskId": task_id,
            "artifactPrefix": payload.get("artifactPrefix")
            or f"orgs/{organization_id}/tasks/{task_id}/comparisons/{comparison_id}/",
            "sourceFilename": source.get("filename", ""),
            "sourceMimeType": source.get("mimeType", ""),
            "targetFilename": target.get("filename", ""),
            "targetMimeType": target.get("mimeType", ""),
            "upload_artifact": storage.upload_bytes,
        }
        output = run_comparison(src_bytes, tgt_bytes, metadata, limits)
        output = enrich_output_with_ai_insights(
            output,
            cfg,
            source_filename=source.get("filename", ""),
            target_filename=target.get("filename", ""),
        )
        result = {
            "comparisonId": comparison_id,
            "organizationId": organization_id,
            "taskId": task_id,
            "status": output.status,
            "engineUsed": output.engine_name,
            "addedCount": int(output.added_count),
            "removedCount": int(output.removed_count),
            "modifiedCount": int(output.modified_count),
            "summary": output.summary,
            "resultJson": output.result_json,
            "artifacts": output.artifacts,
            "errorMessage": output.error_message,
            "startedAt": started_at,
            "completedAt": _utc_iso_now(),
        }
    except ComparisonGuardError as guard_err:
        result = {
            "comparisonId": comparison_id,
            "organizationId": organization_id,
            "taskId": task_id,
            "status": "failed",
            "engineUsed": "guard",
            "addedCount": 0,
            "removedCount": 0,
            "modifiedCount": 0,
            "summary": guard_err.message,
            "resultJson": {"guardCode": guard_err.code},
            "artifacts": [],
            "errorMessage": f"{guard_err.code}: {guard_err.message}",
            "startedAt": started_at,
            "completedAt": _utc_iso_now(),
        }
    except Exception as exc:
        result = {
            "comparisonId": comparison_id,
            "organizationId": organization_id,
            "taskId": task_id,
            "status": "failed",
            "engineUsed": "error",
            "addedCount": 0,
            "removedCount": 0,
            "modifiedCount": 0,
            "summary": str(exc),
            "resultJson": {},
            "artifacts": [],
            "errorMessage": str(exc),
            "startedAt": started_at,
            "completedAt": _utc_iso_now(),
        }

    sys.stdout.write(json.dumps(result))
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
