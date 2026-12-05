from pathlib import Path
from typing import Any
from src.engines.base import ComparisonOutput
from src.engines.excel_engine import ExcelComparisonEngine
from src.engines.image_engine import ImageComparisonEngine
from src.engines.pdf_engine import PdfComparisonEngine
from src.engines.text_engine import TextComparisonEngine
from src.engines.word_engine import WordComparisonEngine
from src.utils.file_guards import ComparisonGuardError, FileSafetyLimits, enforce_file_size

EXCEL_EXTS = {".xlsx", ".xlsm"}
WORD_EXTS = {".docx"}
PDF_EXTS = {".pdf"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}
TEXT_EXTS = {
    ".txt",
    ".md",
    ".csv",
    ".json",
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    ".py",
    ".sql",
    ".yaml",
    ".yml",
    ".xml",
    ".html",
    ".css",
}


def detect_engine_family(filename: str, mime_type: str = "") -> str:
    ext = Path(filename or "").suffix.lower()
    mime = (mime_type or "").lower().split(";")[0].strip()

    if ext in EXCEL_EXTS or "spreadsheetml" in mime:
        return "excel"
    if ext in WORD_EXTS or "wordprocessingml" in mime:
        return "word"
    if ext in PDF_EXTS or mime == "application/pdf":
        return "pdf"
    if ext in IMAGE_EXTS or mime.startswith("image/"):
        return "image"
    if ext in TEXT_EXTS or mime.startswith("text/") or mime == "application/json":
        return "text"
    return "unsupported"


def run_comparison(
    source_bytes: bytes,
    target_bytes: bytes,
    metadata: dict[str, Any],
    limits: FileSafetyLimits,
) -> ComparisonOutput:
    enforce_file_size(len(source_bytes), limits)
    enforce_file_size(len(target_bytes), limits)

    src_family = detect_engine_family(
        metadata.get("sourceFilename", ""), metadata.get("sourceMimeType", "")
    )
    tgt_family = detect_engine_family(
        metadata.get("targetFilename", ""), metadata.get("targetMimeType", "")
    )

    if src_family == "unsupported" or tgt_family == "unsupported":
        raise ComparisonGuardError(
            "UNSUPPORTED_FORMAT",
            f"Unsupported document format for comparison ({src_family} vs {tgt_family}).",
        )

    if src_family != tgt_family:
        raise ComparisonGuardError(
            "FORMAT_MISMATCH",
            f"Cannot compare mismatched document formats ({src_family} vs {tgt_family}).",
        )

    if src_family == "excel":
        return ExcelComparisonEngine(limits).compare(source_bytes, target_bytes, metadata)
    if src_family == "word":
        return WordComparisonEngine(limits).compare(source_bytes, target_bytes, metadata)
    if src_family == "pdf":
        return PdfComparisonEngine(limits).compare(source_bytes, target_bytes, metadata)
    if src_family == "image":
        return ImageComparisonEngine(limits).compare(source_bytes, target_bytes, metadata)
    return TextComparisonEngine().compare(source_bytes, target_bytes, metadata)
