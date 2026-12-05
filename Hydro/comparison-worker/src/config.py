from dataclasses import dataclass
import os
from pathlib import Path
from dotenv import load_dotenv

WORKER_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = WORKER_ROOT.parent

load_dotenv(WORKER_ROOT / ".env")
load_dotenv(REPO_ROOT / ".env")


@dataclass(frozen=True)
class WorkerConfig:
    redis_host: str
    redis_port: int
    redis_password: str
    queue_name: str
    result_queue_name: str
    s3_endpoint: str
    s3_region: str
    s3_bucket: str
    s3_access_key: str
    s3_secret_key: str
    max_file_mb: int
    job_timeout_seconds: int
    log_level: str
    ai_summary_provider: str
    ollama_base_url: str
    ollama_model: str
    hf_api_token: str
    hf_model_id: str


def load_config() -> WorkerConfig:
    return WorkerConfig(
        redis_host=os.getenv("REDIS_HOST", "localhost"),
        redis_port=int(os.getenv("REDIS_PORT", "6380")),
        redis_password=os.getenv("REDIS_PASSWORD", ""),
        queue_name=os.getenv("COMPARISON_QUEUE_NAME", "file-comparisons"),
        result_queue_name=os.getenv("COMPARISON_RESULT_QUEUE_NAME", "file-comparison-results"),
        s3_endpoint=os.getenv("S3_ENDPOINT", "http://localhost:9000"),
        s3_region=os.getenv("S3_REGION", "us-east-1"),
        s3_bucket=os.getenv("S3_BUCKET", "work-management-files"),
        s3_access_key=os.getenv("S3_ACCESS_KEY", "minioadmin"),
        s3_secret_key=os.getenv("S3_SECRET_KEY", "minioadmin123"),
        max_file_mb=int(os.getenv("COMPARISON_MAX_FILE_MB", "50")),
        job_timeout_seconds=int(os.getenv("COMPARISON_JOB_TIMEOUT_SECONDS", "120")),
        log_level=os.getenv("LOG_LEVEL", "INFO").upper(),
        ai_summary_provider=os.getenv("AI_SUMMARY_PROVIDER", "auto").lower(),
        ollama_base_url=os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434"),
        ollama_model=os.getenv("OLLAMA_MODEL", "hf.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF:Q4_K_M"),
        hf_api_token=os.getenv("HF_API_TOKEN", ""),
        hf_model_id=os.getenv("HF_MODEL_ID", "Qwen/Qwen2.5-1.5B-Instruct"),
    )
