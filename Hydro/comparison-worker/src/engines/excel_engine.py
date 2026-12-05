import ast
from difflib import SequenceMatcher
from io import BytesIO
import operator
import re
from typing import Any
from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string, get_column_letter
from src.engines.base import BaseComparisonEngine, ComparisonOutput
from src.utils.file_guards import FileSafetyLimits, inspect_zip_safety

CELL_REF_RE = re.compile(r"\$?([A-Z]{1,3})\$?([1-9][0-9]*)")
FUNC_RANGE_RE = re.compile(
    r"\b(SUM|AVERAGE|AVG|MIN|MAX|COUNT)\(\s*\$?([A-Z]{1,3})\$?([1-9][0-9]*)\s*:\s*\$?([A-Z]{1,3})\$?([1-9][0-9]*)\s*\)",
    re.IGNORECASE,
)

SAFE_BIN_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
}
SAFE_UNARY_OPS = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}


def _norm(val: Any) -> Any:
    if val is None or val == "":
        return None
    if isinstance(val, (int, float, bool)):
        return val
    return str(val)


def _format_sig(cell: Any) -> tuple[Any, Any]:
    bold = bool(cell.font.bold) if cell.font else False
    fill_color = None
    if cell.fill and cell.fill.fill_type and cell.fill.start_color:
        fill_color = cell.fill.start_color.rgb
    return (bold, fill_color)


def _clean_number(val: Any) -> Any:
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        return val
    if isinstance(val, float) and val.is_integer():
        return int(val)
    return round(val, 4) if isinstance(val, float) else val


def _eval_ast_node(node: ast.AST) -> float:
    if isinstance(node, ast.Expression):
        return _eval_ast_node(node.body)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
        return float(node.value)
    if isinstance(node, ast.BinOp) and type(node.op) in SAFE_BIN_OPS:
        left = _eval_ast_node(node.left)
        right = _eval_ast_node(node.right)
        if isinstance(node.op, ast.Div) and right == 0:
            raise ZeroDivisionError()
        return SAFE_BIN_OPS[type(node.op)](left, right)
    if isinstance(node, ast.UnaryOp) and type(node.op) in SAFE_UNARY_OPS:
        return SAFE_UNARY_OPS[type(node.op)](_eval_ast_node(node.operand))
    raise ValueError("Unsupported formula AST node")


def _eval_sheet_cell(
    ws_raw: Any,
    ws_val: Any,
    r: int,
    c: int,
    cache: dict[tuple[int, int], Any],
    visiting: set[tuple[int, int]],
) -> Any:
    key = (r, c)
    if key in cache:
        return cache[key]

    pre_eval = _norm(ws_val.cell(r, c).value)
    raw_val = _norm(ws_raw.cell(r, c).value)

    if not (isinstance(raw_val, str) and raw_val.startswith("=")):
        cache[key] = raw_val
        return raw_val

    if pre_eval is not None and not (isinstance(pre_eval, str) and pre_eval.startswith("=")):
        cleaned = _clean_number(pre_eval)
        cache[key] = cleaned
        return cleaned

    if key in visiting:
        return None
    visiting.add(key)

    try:
        expr = raw_val[1:].strip()

        def replace_func(match: re.Match[str]) -> str:
            fn = match.group(1).upper()
            c1 = column_index_from_string(match.group(2))
            r1 = int(match.group(3))
            c2 = column_index_from_string(match.group(4))
            r2 = int(match.group(5))
            vals: list[float] = []
            for rr in range(min(r1, r2), max(r1, r2) + 1):
                for cc in range(min(c1, c2), max(c1, c2) + 1):
                    v = _eval_sheet_cell(ws_raw, ws_val, rr, cc, cache, visiting)
                    if isinstance(v, (int, float)) and not isinstance(v, bool):
                        vals.append(float(v))
            if fn == "SUM":
                return str(sum(vals))
            if fn in ("AVERAGE", "AVG"):
                return str(sum(vals) / len(vals)) if vals else "0"
            if fn == "MIN":
                return str(min(vals)) if vals else "0"
            if fn == "MAX":
                return str(max(vals)) if vals else "0"
            if fn == "COUNT":
                return str(len(vals))
            return "0"

        expr = FUNC_RANGE_RE.sub(replace_func, expr)

        def replace_ref(match: re.Match[str]) -> str:
            cc = column_index_from_string(match.group(1))
            rr = int(match.group(2))
            v = _eval_sheet_cell(ws_raw, ws_val, rr, cc, cache, visiting)
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                return str(v)
            if v is None:
                return "0"
            raise ValueError("Non-numeric reference")

        expr = CELL_REF_RE.sub(replace_ref, expr)
        parsed = ast.parse(expr, mode="eval")
        computed = _clean_number(_eval_ast_node(parsed))
        cache[key] = computed
        return computed
    except Exception:
        cache[key] = None
        return None
    finally:
        visiting.discard(key)


def _detect_headers(ws_raw: Any, max_col: int) -> dict[int, str]:
    if (ws_raw.max_row or 0) < 2 or max_col < 2:
        return {}
    row1_vals = [_norm(ws_raw.cell(1, c).value) for c in range(1, max_col + 1)]
    non_empty = [v for v in row1_vals if v is not None]
    if len(non_empty) < 2:
        return {}
    # A header row has string labels and no numeric/formula cells in cols 2..max_col
    for v in row1_vals[1:]:
        if isinstance(v, (int, float)) or (isinstance(v, str) and v.startswith("=")):
            return {}
    return {
        c: str(v).strip()
        for c, v in enumerate(row1_vals, start=1)
        if isinstance(v, str) and v.strip()
    }


def _row_key_str(ws_raw: Any, r: int) -> str | None:
    v = _norm(ws_raw.cell(r, 1).value)
    if isinstance(v, str):
        cleaned = v.strip()
        if cleaned and not cleaned.startswith("=") and len(cleaned) <= 80:
            return cleaned
    return None


def _build_row_alignment(
    ws_s_raw: Any,
    ws_t_raw: Any,
    s_max_row: int,
    t_max_row: int,
    start_row: int,
) -> tuple[bool, list[tuple[int | None, int | None]]]:
    s_rows = [(r, _row_key_str(ws_s_raw, r)) for r in range(start_row, s_max_row + 1)]
    t_rows = [(r, _row_key_str(ws_t_raw, r)) for r in range(start_row, t_max_row + 1)]

    s_keys = [k for _, k in s_rows if k is not None]
    t_keys = [k for _, k in t_rows if k is not None]

    # Use key-based alignment only when col 1 contains clean unique labels with shared rows
    if (
        len(s_keys) >= 2
        and len(t_keys) >= 2
        and len(s_keys) == len(set(s_keys))
        and len(t_keys) == len(set(t_keys))
        and len(set(s_keys) & set(t_keys)) >= 2
    ):
        s_tokens = [k if k is not None else f"__ROW_S_{r}" for r, k in s_rows]
        t_tokens = [k if k is not None else f"__ROW_T_{r}" for r, k in t_rows]
        matcher = SequenceMatcher(None, s_tokens, t_tokens, autojunk=False)
        pairs: list[tuple[int | None, int | None]] = []
        if start_row == 2:
            pairs.append((1, 1))
        for tag, i1, i2, j1, j2 in matcher.get_opcodes():
            if tag == "equal":
                for offset in range(i2 - i1):
                    pairs.append((s_rows[i1 + offset][0], t_rows[j1 + offset][0]))
            elif tag == "delete":
                for idx in range(i1, i2):
                    pairs.append((s_rows[idx][0], None))
            elif tag == "insert":
                for idx in range(j1, j2):
                    pairs.append((None, t_rows[idx][0]))
            elif tag == "replace":
                # Keep positional pairing inside a small replace span only if neither side is blank spacer
                span = min(i2 - i1, j2 - j1)
                for offset in range(span):
                    pairs.append((s_rows[i1 + offset][0], t_rows[j1 + offset][0]))
                for idx in range(i1 + span, i2):
                    pairs.append((s_rows[idx][0], None))
                for idx in range(j1 + span, j2):
                    pairs.append((None, t_rows[idx][0]))
        return True, pairs

    max_row = max(s_max_row, t_max_row)
    return False, [(r if r <= s_max_row else None, r if r <= t_max_row else None) for r in range(1, max_row + 1)]


class ExcelComparisonEngine(BaseComparisonEngine):
    def __init__(self, limits: FileSafetyLimits | None = None):
        self.limits = limits or FileSafetyLimits(max_bytes=50 * 1024 * 1024)

    def compare(self, source_bytes: bytes, target_bytes: bytes, metadata: dict[str, Any]) -> ComparisonOutput:
        inspect_zip_safety(source_bytes, self.limits)
        inspect_zip_safety(target_bytes, self.limits)

        src_raw = load_workbook(BytesIO(source_bytes), data_only=False)
        tgt_raw = load_workbook(BytesIO(target_bytes), data_only=False)
        src_val = load_workbook(BytesIO(source_bytes), data_only=True)
        tgt_val = load_workbook(BytesIO(target_bytes), data_only=True)

        try:
            src_sheets = set(src_raw.sheetnames)
            tgt_sheets = set(tgt_raw.sheetnames)

            added_sheets = [s for s in tgt_raw.sheetnames if s not in src_sheets]
            removed_sheets = [s for s in src_raw.sheetnames if s not in tgt_sheets]
            common_sheets = [s for s in tgt_raw.sheetnames if s in src_sheets]

            added_count = 0
            removed_count = 0
            modified_count = 0
            changes: list[dict[str, Any]] = []
            sheet_summaries: list[dict[str, Any]] = []
            row_changes: list[dict[str, Any]] = []

            for sheet_name in added_sheets:
                ws = tgt_raw[sheet_name]
                count = sum(
                    1
                    for row in ws.iter_rows(values_only=True)
                    for v in row
                    if _norm(v) is not None
                )
                added_count += max(count, 1)
                sheet_summaries.append({"sheet": sheet_name, "status": "added", "addedCells": count})

            for sheet_name in removed_sheets:
                ws = src_raw[sheet_name]
                count = sum(
                    1
                    for row in ws.iter_rows(values_only=True)
                    for v in row
                    if _norm(v) is not None
                )
                removed_count += max(count, 1)
                sheet_summaries.append({"sheet": sheet_name, "status": "removed", "removedCells": count})

            for sheet_name in common_sheets:
                ws_s_raw = src_raw[sheet_name]
                ws_t_raw = tgt_raw[sheet_name]
                ws_s_val = src_val[sheet_name]
                ws_t_val = tgt_val[sheet_name]

                s_max_row = ws_s_raw.max_row or 0
                t_max_row = ws_t_raw.max_row or 0
                max_col = max(ws_s_raw.max_column or 0, ws_t_raw.max_column or 0)

                src_headers = _detect_headers(ws_s_raw, max_col)
                tgt_headers = _detect_headers(ws_t_raw, max_col)
                headers = {**src_headers, **tgt_headers}
                start_row = 2 if headers else 1

                s_eval_cache: dict[tuple[int, int], Any] = {}
                t_eval_cache: dict[tuple[int, int], Any] = {}

                _, row_pairs = _build_row_alignment(
                    ws_s_raw, ws_t_raw, s_max_row, t_max_row, start_row
                )

                s_add = 0
                s_rem = 0
                s_mod = 0

                for sr, tr in row_pairs:
                    row_label = (
                        (_row_key_str(ws_t_raw, tr) if tr else None)
                        or (_row_key_str(ws_s_raw, sr) if sr else None)
                    )
                    row_field_diffs: list[dict[str, Any]] = []
                    row_has_nonempty_added = False
                    row_has_nonempty_removed = False

                    for c in range(1, max_col + 1):
                        col_label = headers.get(c)
                        display_ctx = (
                            f"{row_label} • {col_label}"
                            if row_label and col_label and c > 1
                            else (row_label or col_label or None)
                        )

                        if sr is None and tr is not None:
                            tc = ws_t_raw.cell(tr, c)
                            tv = _norm(tc.value)
                            t_eval = _eval_sheet_cell(ws_t_raw, ws_t_val, tr, c, t_eval_cache, set())
                            if tv is None:
                                continue
                            row_has_nonempty_added = True
                            s_add += 1
                            added_count += 1
                            coord = f"{get_column_letter(c)}{tr}"
                            if len(changes) < 500:
                                changes.append({
                                    "sheet": sheet_name,
                                    "cell": coord,
                                    "kind": "added",
                                    "oldValue": None,
                                    "newValue": tv,
                                    "evaluatedNewValue": t_eval,
                                    "rowLabel": row_label,
                                    "columnLabel": col_label,
                                    "displayLabel": display_ctx,
                                })
                            row_field_diffs.append({
                                "column": col_label or get_column_letter(c),
                                "cell": coord,
                                "kind": "added",
                                "oldValue": None,
                                "newValue": tv,
                                "evaluatedNewValue": t_eval,
                            })
                            continue

                        if sr is not None and tr is None:
                            sc = ws_s_raw.cell(sr, c)
                            sv = _norm(sc.value)
                            s_eval = _eval_sheet_cell(ws_s_raw, ws_s_val, sr, c, s_eval_cache, set())
                            if sv is None:
                                continue
                            row_has_nonempty_removed = True
                            s_rem += 1
                            removed_count += 1
                            coord = f"{get_column_letter(c)}{sr}"
                            if len(changes) < 500:
                                changes.append({
                                    "sheet": sheet_name,
                                    "cell": coord,
                                    "kind": "removed",
                                    "oldValue": sv,
                                    "newValue": None,
                                    "evaluatedOldValue": s_eval,
                                    "rowLabel": row_label,
                                    "columnLabel": col_label,
                                    "displayLabel": display_ctx,
                                })
                            row_field_diffs.append({
                                "column": col_label or get_column_letter(c),
                                "cell": coord,
                                "kind": "removed",
                                "oldValue": sv,
                                "newValue": None,
                                "evaluatedOldValue": s_eval,
                            })
                            continue

                        assert sr is not None and tr is not None
                        sc = ws_s_raw.cell(sr, c)
                        tc = ws_t_raw.cell(tr, c)
                        sv = _norm(sc.value)
                        tv = _norm(tc.value)
                        s_eval = _eval_sheet_cell(ws_s_raw, ws_s_val, sr, c, s_eval_cache, set())
                        t_eval = _eval_sheet_cell(ws_t_raw, ws_t_val, tr, c, t_eval_cache, set())
                        s_fmt = _format_sig(sc)
                        t_fmt = _format_sig(tc)

                        if sv is None and tv is None and s_fmt == t_fmt:
                            continue

                        coord = f"{get_column_letter(c)}{tr}" if sr == tr else f"{get_column_letter(c)}{sr}→{tr}"
                        if sv is None and tv is not None:
                            s_add += 1
                            added_count += 1
                            if len(changes) < 500:
                                changes.append({
                                    "sheet": sheet_name,
                                    "cell": coord,
                                    "kind": "added",
                                    "oldValue": None,
                                    "newValue": tv,
                                    "evaluatedNewValue": t_eval,
                                    "rowLabel": row_label,
                                    "columnLabel": col_label,
                                    "displayLabel": display_ctx,
                                })
                            row_field_diffs.append({
                                "column": col_label or get_column_letter(c),
                                "cell": coord,
                                "kind": "added",
                                "oldValue": None,
                                "newValue": tv,
                                "evaluatedNewValue": t_eval,
                            })
                        elif sv is not None and tv is None:
                            s_rem += 1
                            removed_count += 1
                            if len(changes) < 500:
                                changes.append({
                                    "sheet": sheet_name,
                                    "cell": coord,
                                    "kind": "removed",
                                    "oldValue": sv,
                                    "newValue": None,
                                    "evaluatedOldValue": s_eval,
                                    "rowLabel": row_label,
                                    "columnLabel": col_label,
                                    "displayLabel": display_ctx,
                                })
                            row_field_diffs.append({
                                "column": col_label or get_column_letter(c),
                                "cell": coord,
                                "kind": "removed",
                                "oldValue": sv,
                                "newValue": None,
                                "evaluatedOldValue": s_eval,
                            })
                        else:
                            raw_changed = sv != tv
                            eval_changed = s_eval != t_eval
                            fmt_changed = s_fmt != t_fmt
                            if raw_changed or eval_changed or fmt_changed:
                                s_mod += 1
                                modified_count += 1
                                is_formula = (isinstance(sv, str) and sv.startswith("=")) or (
                                    isinstance(tv, str) and tv.startswith("=")
                                )
                                kind = (
                                    "formula_change"
                                    if (raw_changed and is_formula)
                                    else ("value_change" if (raw_changed or eval_changed) else "format_change")
                                )
                                if len(changes) < 500:
                                    changes.append({
                                        "sheet": sheet_name,
                                        "cell": coord,
                                        "kind": kind,
                                        "oldValue": sv,
                                        "newValue": tv,
                                        "evaluatedOldValue": s_eval,
                                        "evaluatedNewValue": t_eval,
                                        "formatChanged": fmt_changed,
                                        "rowLabel": row_label,
                                        "columnLabel": col_label,
                                        "displayLabel": display_ctx,
                                    })
                                row_field_diffs.append({
                                    "column": col_label or get_column_letter(c),
                                    "cell": coord,
                                    "kind": kind,
                                    "oldValue": sv,
                                    "newValue": tv,
                                    "evaluatedOldValue": s_eval,
                                    "evaluatedNewValue": t_eval,
                                })

                    if len(row_changes) < 150 and row_label:
                        if sr is None and tr is not None and row_has_nonempty_added:
                            row_changes.append({
                                "sheet": sheet_name,
                                "rowKey": row_label,
                                "status": "added",
                                "changedFields": row_field_diffs,
                            })
                        elif sr is not None and tr is None and row_has_nonempty_removed:
                            row_changes.append({
                                "sheet": sheet_name,
                                "rowKey": row_label,
                                "status": "removed",
                                "changedFields": row_field_diffs,
                            })
                        elif sr is not None and tr is not None and row_field_diffs:
                            row_changes.append({
                                "sheet": sheet_name,
                                "rowKey": row_label,
                                "status": "modified",
                                "changedFields": row_field_diffs,
                            })

                sheet_status = "modified" if (s_add + s_rem + s_mod) > 0 else "unchanged"
                sheet_summaries.append({
                    "sheet": sheet_name,
                    "status": sheet_status,
                    "addedCells": s_add,
                    "removedCells": s_rem,
                    "modifiedCells": s_mod,
                })

            summary = (
                f"Excel workbook comparison across {len(sheet_summaries)} sheet(s): "
                f"+{added_count} added, -{removed_count} removed, ~{modified_count} modified."
            )

            return ComparisonOutput(
                status="completed",
                engine_name="excel",
                added_count=added_count,
                removed_count=removed_count,
                modified_count=modified_count,
                summary=summary,
                result_json={
                    "engine": "excel",
                    "addedSheets": added_sheets,
                    "removedSheets": removed_sheets,
                    "sheetsSummary": sheet_summaries,
                    "rowChanges": row_changes,
                    "totalChanges": added_count + removed_count + modified_count,
                    "changes": changes,
                    "changesTruncated": (added_count + removed_count + modified_count) > len(changes),
                },
            )
        finally:
            src_raw.close()
            tgt_raw.close()
            src_val.close()
            tgt_val.close()
