import difflib
from io import BytesIO
from typing import Any
from docx import Document
from src.engines.base import BaseComparisonEngine, ComparisonOutput
from src.utils.file_guards import FileSafetyLimits, inspect_zip_safety


def _extract_tables(doc: Document) -> list[list[list[str]]]:
    tables: list[list[list[str]]] = []
    for table in doc.tables:
        rows: list[list[str]] = []
        for row in table.rows:
            rows.append([cell.text.strip() for cell in row.cells])
        tables.append(rows)
    return tables


class WordComparisonEngine(BaseComparisonEngine):
    def __init__(self, limits: FileSafetyLimits | None = None):
        self.limits = limits or FileSafetyLimits(max_bytes=50 * 1024 * 1024)

    def compare(self, source_bytes: bytes, target_bytes: bytes, metadata: dict[str, Any]) -> ComparisonOutput:
        inspect_zip_safety(source_bytes, self.limits)
        inspect_zip_safety(target_bytes, self.limits)

        src_doc = Document(BytesIO(source_bytes))
        tgt_doc = Document(BytesIO(target_bytes))

        src_paras = [p.text for p in src_doc.paragraphs if p.text.strip() != ""]
        tgt_paras = [p.text for p in tgt_doc.paragraphs if p.text.strip() != ""]

        matcher = difflib.SequenceMatcher(None, src_paras, tgt_paras)
        added_count = 0
        removed_count = 0
        modified_count = 0
        paragraph_changes: list[dict[str, Any]] = []

        for tag, i1, i2, j1, j2 in matcher.get_opcodes():
            if tag == "equal":
                continue
            if tag == "insert":
                for idx in range(j1, j2):
                    added_count += 1
                    if len(paragraph_changes) < 300:
                        paragraph_changes.append({
                            "kind": "added",
                            "targetParagraphIndex": idx + 1,
                            "text": tgt_paras[idx],
                        })
            elif tag == "delete":
                for idx in range(i1, i2):
                    removed_count += 1
                    if len(paragraph_changes) < 300:
                        paragraph_changes.append({
                            "kind": "removed",
                            "sourceParagraphIndex": idx + 1,
                            "text": src_paras[idx],
                        })
            elif tag == "replace":
                paired = min(i2 - i1, j2 - j1)
                for offset in range(paired):
                    modified_count += 1
                    if len(paragraph_changes) < 300:
                        paragraph_changes.append({
                            "kind": "modified",
                            "sourceParagraphIndex": i1 + offset + 1,
                            "targetParagraphIndex": j1 + offset + 1,
                            "oldText": src_paras[i1 + offset],
                            "newText": tgt_paras[j1 + offset],
                        })
                for idx in range(j1 + paired, j2):
                    added_count += 1
                    if len(paragraph_changes) < 300:
                        paragraph_changes.append({
                            "kind": "added",
                            "targetParagraphIndex": idx + 1,
                            "text": tgt_paras[idx],
                        })
                for idx in range(i1 + paired, i2):
                    removed_count += 1
                    if len(paragraph_changes) < 300:
                        paragraph_changes.append({
                            "kind": "removed",
                            "sourceParagraphIndex": idx + 1,
                            "text": src_paras[idx],
                        })

        src_tables = _extract_tables(src_doc)
        tgt_tables = _extract_tables(tgt_doc)
        table_changes: list[dict[str, Any]] = []
        max_tables = max(len(src_tables), len(tgt_tables))

        for t_idx in range(max_tables):
            if t_idx >= len(src_tables):
                added_count += 1
                table_changes.append({"tableIndex": t_idx + 1, "kind": "table_added"})
                continue
            if t_idx >= len(tgt_tables):
                removed_count += 1
                table_changes.append({"tableIndex": t_idx + 1, "kind": "table_removed"})
                continue

            s_rows = src_tables[t_idx]
            t_rows = tgt_tables[t_idx]
            max_r = max(len(s_rows), len(t_rows))
            for r in range(max_r):
                s_row = s_rows[r] if r < len(s_rows) else []
                t_row = t_rows[r] if r < len(t_rows) else []
                max_c = max(len(s_row), len(t_row))
                for c in range(max_c):
                    sv = s_row[c] if c < len(s_row) else ""
                    tv = t_row[c] if c < len(t_row) else ""
                    if sv != tv:
                        if sv == "" and tv != "":
                            added_count += 1
                            kind = "cell_added"
                        elif sv != "" and tv == "":
                            removed_count += 1
                            kind = "cell_removed"
                        else:
                            modified_count += 1
                            kind = "cell_modified"
                        if len(table_changes) < 300:
                            table_changes.append({
                                "tableIndex": t_idx + 1,
                                "row": r + 1,
                                "col": c + 1,
                                "kind": kind,
                                "oldValue": sv,
                                "newValue": tv,
                            })

        unified_diff = "\n".join(
            list(
                difflib.unified_diff(
                    src_paras,
                    tgt_paras,
                    fromfile=metadata.get("sourceFilename") or "source.docx",
                    tofile=metadata.get("targetFilename") or "target.docx",
                    lineterm="",
                )
            )[:300]
        )

        summary = (
            f"Word document diff: +{added_count} added, -{removed_count} removed, ~{modified_count} modified elements."
        )

        return ComparisonOutput(
            status="completed",
            engine_name="word",
            added_count=added_count,
            removed_count=removed_count,
            modified_count=modified_count,
            summary=summary,
            result_json={
                "engine": "word",
                "sourceParagraphCount": len(src_paras),
                "targetParagraphCount": len(tgt_paras),
                "sourceTableCount": len(src_tables),
                "targetTableCount": len(tgt_tables),
                "paragraphChanges": paragraph_changes,
                "tableChanges": table_changes,
                "unifiedDiff": unified_diff,
            },
        )
