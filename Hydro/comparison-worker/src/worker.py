import asyncio
from datetime import datetime, timezone
import signal
from typing import Any
from bullmq import Queue, Worker
from src.config import WorkerConfig, load_config
from src.engines.base import ComparisonOutput
from src.engines.router import run_comparison
from src.storage.s3_client import LocalS3Storage
from src.utils.ai_summarizer import enrich_output_with_ai_insights
from src.utils.file_guards import ComparisonGuardError, FileSafetyLimits
from src.utils.logger import get_logger

logger = get_logger("worker")


def _build_redis_opts(cfg: WorkerConfig) -> dict[str, Any]:
    opts: dict[str, Any] = {
        "host": cfg.redis_host,
        "port": cfg.redis_port,
    }
    if cfg.redis_password:
        opts["password"] = cfg.redis_password
    return opts


def _utc_iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


async def execute_comparison_payload(
    payload: dict[str, Any],
    cfg: WorkerConfig,
    storage: LocalS3Storage | None = None,
) -> dict[str, Any]:
    comparison_id = payload.get("comparisonId")
    organization_id = payload.get("organizationId")
    task_id = payload.get("taskId")
    source = payload.get("source") or {}
    target = payload.get("target") or {}
    started_at = _utc_iso_now()

    if not source.get("storageKey") or not target.get("storageKey"):
        return {
            "comparisonId": comparison_id,
            "organizationId": organization_id,
            "taskId": task_id,
            "status": "failed",
            "engineUsed": "unsupported",
            "addedCount": 0,
            "removedCount": 0,
            "modifiedCount": 0,
            "summary": "Missing source or target object storage keys.",
            "resultJson": {},
            "artifacts": [],
            "errorMessage": "Missing source or target storage keys in comparison job payload.",
            "startedAt": started_at,
            "completedAt": _utc_iso_now(),
        }

    s3 = storage or LocalS3Storage(cfg)
    limits = FileSafetyLimits(max_bytes=cfg.max_file_mb * 1024 * 1024)

    def _run_sync() -> ComparisonOutput:
        src_bytes = s3.download_bytes(source["storageKey"])
        tgt_bytes = s3.download_bytes(target["storageKey"])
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
            "upload_artifact": s3.upload_bytes,
        }
        output = run_comparison(src_bytes, tgt_bytes, metadata, limits)
        return enrich_output_with_ai_insights(
            output,
            cfg,
            source_filename=source.get("filename", ""),
            target_filename=target.get("filename", ""),
        )

    try:
        output = await asyncio.wait_for(
            asyncio.to_thread(_run_sync),
            timeout=cfg.job_timeout_seconds,
        )
        return {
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
    except asyncio.TimeoutError:
        return {
            "comparisonId": comparison_id,
            "organizationId": organization_id,
            "taskId": task_id,
            "status": "failed",
            "engineUsed": "timeout",
            "addedCount": 0,
            "removedCount": 0,
            "modifiedCount": 0,
            "summary": "Comparison job timed out.",
            "resultJson": {},
            "artifacts": [],
            "errorMessage": f"Comparison exceeded timeout of {cfg.job_timeout_seconds}s.",
            "startedAt": started_at,
            "completedAt": _utc_iso_now(),
        }
    except ComparisonGuardError as guard_err:
        return {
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
        logger.exception(f"Unexpected error processing comparisonId={comparison_id}")
        return {
            "comparisonId": comparison_id,
            "organizationId": organization_id,
            "taskId": task_id,
            "status": "failed",
            "engineUsed": "error",
            "addedCount": 0,
            "removedCount": 0,
            "modifiedCount": 0,
            "summary": "Unexpected error during comparison.",
            "resultJson": {},
            "artifacts": [],
            "errorMessage": str(exc)[:1000],
            "startedAt": started_at,
            "completedAt": _utc_iso_now(),
        }


async def process_comparison_job(job: Any, _token: str) -> dict[str, Any]:
    cfg = load_config()
    payload = job.data or {}
    comparison_id = payload.get("comparisonId")
    logger.info(f"Processing comparison job id={job.id} comparisonId={comparison_id}")

    result_payload = await execute_comparison_payload(payload, cfg)

    if payload.get("source") and payload.get("target") and not payload.get("skipResultQueue"):
        result_queue = Queue(cfg.result_queue_name, {"connection": _build_redis_opts(cfg)})
        try:
            await result_queue.add("comparison-result", result_payload)
        finally:
            await result_queue.close()

    return result_payload


async def run_worker(config: WorkerConfig | None = None) -> None:
    cfg = config or load_config()
    redis_opts = _build_redis_opts(cfg)
    result_queue = Queue(cfg.result_queue_name, {"connection": redis_opts})
    s3 = LocalS3Storage(cfg)

    async def handle_job(job: Any, _token: str) -> dict[str, Any]:
        payload = job.data or {}
        comparison_id = payload.get("comparisonId")
        logger.info(f"Running comparison job id={job.id} comparisonId={comparison_id}")
        result_payload = await execute_comparison_payload(payload, cfg, storage=s3)
        if not payload.get("skipResultQueue"):
            await result_queue.add("comparison-result", result_payload)
        return result_payload

    worker = Worker(cfg.queue_name, handle_job, {"connection": redis_opts})
    stop_event = asyncio.Event()

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except NotImplementedError:
            pass

    logger.info(
        f"Comparison worker listening on queue={cfg.queue_name} -> results={cfg.result_queue_name} "
        f"redis={cfg.redis_host}:{cfg.redis_port}"
    )
    try:
        await stop_event.wait()
    finally:
        await worker.close()
        await result_queue.close()
        logger.info("Comparison worker shut down cleanly")


if __name__ == "__main__":
    try:
        asyncio.run(run_worker())
    except KeyboardInterrupt:
        pass
