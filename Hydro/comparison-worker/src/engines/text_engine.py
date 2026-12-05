import csv
import difflib
from io import StringIO
from pathlib import Path
from typing import Any
from src.engines.base import BaseComparisonEngine, ComparisonOutput


class TextComparisonEngine(BaseComparisonEngine):
    def compare(self, source_bytes: bytes, target_bytes: bytes, metadata: dict[str, Any]) -> ComparisonOutput:
        src_text = source_bytes.decode("utf-8", errors="replace").replace("\r\n", "\n")
        tgt_text = target_bytes.decode("utf-8", errors="replace").replace("\r\n", "\n")

        src_lines = src_text.splitlines()
        tgt_lines = tgt_text.splitlines()

        matcher = difflib.SequenceMatcher(None, src_lines, tgt_lines)
        added_count = 0
        removed_count = 0
        modified_count = 0
        hunks: list[dict[str, Any]] = []

        for tag, i1, i2, j1, j2 in matcher.get_opcodes():
            if tag == "equal":
                continue
            if tag == "insert":
                count = j2 - j1
                added_count += count
                hunks.append({
                    "type": "added",
                    "sourceLineStart": i1 + 1,
                    "targetLineStart": j1 + 1,
                    "lines": tgt_lines[j1:j2][:50],
                })
            elif tag == "delete":
                count = i2 - i1
                removed_count += count
                hunks.append({
                    "type": "removed",
                    "sourceLineStart": i1 + 1,
                    "targetLineStart": j1 + 1,
                    "lines": src_lines[i1:i2][:50],
                })
            elif tag == "replace":
                src_len = i2 - i1
                tgt_len = j2 - j1
                mod = min(src_len, tgt_len)
                modified_count += mod
                if tgt_len > src_len:
                    added_count += tgt_len - src_len
                elif src_len > tgt_len:
                    removed_count += src_len - tgt_len
                hunks.append({
                    "type": "modified",
                    "sourceLineStart": i1 + 1,
                    "targetLineStart": j1 + 1,
                    "oldLines": src_lines[i1:i2][:50],
                    "newLines": tgt_lines[j1:j2][:50],
                })

        src_name = metadata.get("sourceFilename") or "reference"
        tgt_name = metadata.get("targetFilename") or "target"
        unified_lines = list(
            difflib.unified_diff(
                src_lines,
                tgt_lines,
                fromfile=f"source/{src_name}",
                tofile=f"target/{tgt_name}",
                lineterm="",
            )
        )
        truncated_unified = len(unified_lines) > 500
        unified_diff = "\n".join(unified_lines[:500])

        extra_meta: dict[str, Any] = {}
        ext = Path(tgt_name).suffix.lower()
        if ext == ".csv":
            src_rows = list(csv.reader(StringIO(src_text)))
            tgt_rows = list(csv.reader(StringIO(tgt_text)))
            extra_meta["csvStats"] = {
                "sourceRowCount": len(src_rows),
                "targetRowCount": len(tgt_rows),
                "sourceHeaders": src_rows[0] if src_rows else [],
                "targetHeaders": tgt_rows[0] if tgt_rows else [],
            }

        summary = (
            f"Text/code diff: +{added_count} added, -{removed_count} removed, ~{modified_count} modified line(s)."
        )

        return ComparisonOutput(
            status="completed",
            engine_name="text",
            added_count=added_count,
            removed_count=removed_count,
            modified_count=modified_count,
            summary=summary,
            result_json={
                "engine": "text",
                "sourceLineCount": len(src_lines),
                "targetLineCount": len(tgt_lines),
                "hunkCount": len(hunks),
                "hunks": hunks[:200],
                "hunksTruncated": len(hunks) > 200,
                "unifiedDiff": unified_diff,
                "unifiedDiffTruncated": truncated_unified,
                **extra_meta,
            },
        )
