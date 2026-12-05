import difflib
from typing import Any
import numpy as np
import pymupdf as fitz
from src.engines.base import BaseComparisonEngine, ComparisonOutput
from src.engines.image_engine import render_visual_diff_png
from src.utils.file_guards import ComparisonGuardError, FileSafetyLimits


def _pixmap_to_rgb(page: fitz.Page) -> np.ndarray:
    pix = page.get_pixmap(matrix=fitz.Matrix(1.2, 1.2), alpha=False)
    arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    return arr[:, :, :3].copy()


class PdfComparisonEngine(BaseComparisonEngine):
    def __init__(self, limits: FileSafetyLimits | None = None):
        self.limits = limits or FileSafetyLimits(max_bytes=50 * 1024 * 1024)

    def compare(self, source_bytes: bytes, target_bytes: bytes, metadata: dict[str, Any]) -> ComparisonOutput:
        try:
            src_doc = fitz.open(stream=source_bytes, filetype="pdf")
            tgt_doc = fitz.open(stream=target_bytes, filetype="pdf")
        except Exception as exc:
            raise ComparisonGuardError("CORRUPT_PDF", f"Unable to open PDF document: {exc}") from exc

        try:
            if len(src_doc) > self.limits.max_pdf_pages or len(tgt_doc) > self.limits.max_pdf_pages:
                raise ComparisonGuardError(
                    "PDF_TOO_MANY_PAGES",
                    f"PDF page count exceeds safe limit ({self.limits.max_pdf_pages} pages).",
                )

            src_pages = len(src_doc)
            tgt_pages = len(tgt_doc)
            max_pages = max(src_pages, tgt_pages)

            added_count = 0
            removed_count = 0
            modified_count = 0
            page_diffs: list[dict[str, Any]] = []
            artifacts: list[dict[str, Any]] = []
            upload_cb = metadata.get("upload_artifact")
            visual_artifacts_uploaded = 0

            for idx in range(max_pages):
                if idx >= src_pages:
                    lines = [ln for ln in tgt_doc[idx].get_text("text").splitlines() if ln.strip()]
                    delta = max(len(lines), 1)
                    added_count += delta
                    page_diffs.append({
                        "page": idx + 1,
                        "status": "added_page",
                        "addedLines": delta,
                        "removedLines": 0,
                        "modifiedLines": 0,
                    })
                    continue

                if idx >= tgt_pages:
                    lines = [ln for ln in src_doc[idx].get_text("text").splitlines() if ln.strip()]
                    delta = max(len(lines), 1)
                    removed_count += delta
                    page_diffs.append({
                        "page": idx + 1,
                        "status": "removed_page",
                        "addedLines": 0,
                        "removedLines": delta,
                        "modifiedLines": 0,
                    })
                    continue

                s_lines = src_doc[idx].get_text("text").splitlines()
                t_lines = tgt_doc[idx].get_text("text").splitlines()

                p_add = 0
                p_rem = 0
                p_mod = 0
                matcher = difflib.SequenceMatcher(None, s_lines, t_lines)
                for tag, i1, i2, j1, j2 in matcher.get_opcodes():
                    if tag == "insert":
                        p_add += j2 - j1
                    elif tag == "delete":
                        p_rem += i2 - i1
                    elif tag == "replace":
                        paired = min(i2 - i1, j2 - j1)
                        p_mod += paired
                        if (j2 - j1) > (i2 - i1):
                            p_add += (j2 - j1) - (i2 - i1)
                        elif (i2 - i1) > (j2 - j1):
                            p_rem += (i2 - i1) - (j2 - j1)

                src_rgb = _pixmap_to_rgb(src_doc[idx])
                tgt_rgb = _pixmap_to_rgb(tgt_doc[idx])
                png_bytes, changed_pixels, changed_percent, regions = render_visual_diff_png(
                    src_rgb, tgt_rgb
                )

                text_changed = (p_add + p_rem + p_mod) > 0
                visually_changed = changed_pixels > 0

                if visually_changed and not text_changed:
                    p_mod += max(len(regions), 1)

                added_count += p_add
                removed_count += p_rem
                modified_count += p_mod

                if callable(upload_cb) and (text_changed or visually_changed) and visual_artifacts_uploaded < 5:
                    artifact_prefix = metadata.get("artifactPrefix") or "comparisons/"
                    storage_key = f"{artifact_prefix}page_{idx + 1}_diff.png"
                    upload_cb(storage_key, png_bytes, "image/png")
                    visual_artifacts_uploaded += 1
                    artifacts.append({
                        "artifactType": "page_diff_image",
                        "storageKey": storage_key,
                        "mimeType": "image/png",
                        "fileSize": len(png_bytes),
                        "metadata": {
                            "page": idx + 1,
                            "changedPercent": changed_percent,
                            "changedRegions": len(regions),
                        },
                    })

                unified = "\n".join(
                    list(
                        difflib.unified_diff(
                            s_lines,
                            t_lines,
                            fromfile=f"source/p{idx + 1}",
                            tofile=f"target/p{idx + 1}",
                            lineterm="",
                        )
                    )[:120]
                )

                page_diffs.append({
                    "page": idx + 1,
                    "status": "modified" if (text_changed or visually_changed) else "unchanged",
                    "addedLines": p_add,
                    "removedLines": p_rem,
                    "modifiedLines": p_mod,
                    "visualChangedPercent": changed_percent,
                    "unifiedDiff": unified,
                })

            summary = (
                f"PDF comparison ({src_pages} vs {tgt_pages} pages): "
                f"+{added_count} added, -{removed_count} removed, ~{modified_count} modified."
            )

            return ComparisonOutput(
                status="completed",
                engine_name="pdf",
                added_count=added_count,
                removed_count=removed_count,
                modified_count=modified_count,
                summary=summary,
                result_json={
                    "engine": "pdf",
                    "sourcePages": src_pages,
                    "targetPages": tgt_pages,
                    "pages": page_diffs[:100],
                },
                artifacts=artifacts,
            )
        finally:
            src_doc.close()
            tgt_doc.close()
