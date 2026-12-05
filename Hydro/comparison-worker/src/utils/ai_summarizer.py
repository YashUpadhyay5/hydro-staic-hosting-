import json
import urllib.error
import urllib.request
from typing import Any
from src.config import WorkerConfig
from src.engines.base import ComparisonOutput
from src.utils.logger import get_logger

logger = get_logger("ai_summarizer")


def _format_num(val: Any) -> str:
    if isinstance(val, bool):
        return str(val)
    if isinstance(val, (int, float)):
        if isinstance(val, float) and val.is_integer():
            return f"{int(val):,}"
        if isinstance(val, int):
            return f"{val:,}"
        return f"{val:,.2f}".rstrip("0").rstrip(".")
    return str(val)


def build_deterministic_insights(
    output: ComparisonOutput,
    source_filename: str = "",
    target_filename: str = "",
) -> dict[str, Any]:
    rj = output.result_json or {}
    highlights: list[str] = []

    if output.engine_name == "excel":
        row_changes = rj.get("rowChanges") or []
        added_rows = [rc for rc in row_changes if rc.get("status") == "added"]
        removed_rows = [rc for rc in row_changes if rc.get("status") == "removed"]
        modified_rows = [rc for rc in row_changes if rc.get("status") == "modified"]

        for rc in added_rows[:3]:
            highlights.append(f"Added '{rc.get('rowKey')}' row in {rc.get('sheet')}")
        for rc in modified_rows[:5]:
            fields = rc.get("changedFields") or []
            details = []
            for f in fields[:2]:
                old_v = f.get("evaluatedOldValue") if f.get("evaluatedOldValue") is not None else f.get("oldValue")
                new_v = f.get("evaluatedNewValue") if f.get("evaluatedNewValue") is not None else f.get("newValue")
                col = f.get("column") or "value"
                if old_v is not None and new_v is not None:
                    details.append(f"{col}: {_format_num(old_v)} -> {_format_num(new_v)}")
                elif new_v is not None:
                    details.append(f"{col}: {_format_num(new_v)}")
            if details:
                highlights.append(f"{rc.get('sheet')} • {rc.get('rowKey')}: {'; '.join(details)}")
        for rc in removed_rows[:2]:
            highlights.append(f"Removed '{rc.get('rowKey')}' from {rc.get('sheet')}")

        headline_parts = []
        if added_rows:
            headline_parts.append(
                f"{len(added_rows)} new row(s) added ({', '.join(r.get('rowKey', '') for r in added_rows[:2])})"
            )
        if modified_rows:
            headline_parts.append(
                f"{len(modified_rows)} row(s) updated ({', '.join(r.get('rowKey', '') for r in modified_rows[:2])})"
            )
        if removed_rows:
            headline_parts.append(f"{len(removed_rows)} row(s) removed")

        headline = (
            f"{'; '.join(headline_parts)}."
            if headline_parts
            else output.summary
        )
    else:
        headline = output.summary or f"Compared {source_filename} -> {target_filename}."
        if output.engine_name == "pdf":
            for p in (rj.get("pages") or [])[:4]:
                if p.get("status") != "unchanged":
                    highlights.append(
                        f"Page {p.get('page')}: +{p.get('addedLines', 0)} / -{p.get('removedLines', 0)} lines"
                    )
        elif output.engine_name == "word":
            for tc in (rj.get("tableChanges") or [])[:3]:
                highlights.append(
                    f"Table {tc.get('tableIndex')}: {tc.get('oldValue')} -> {tc.get('newValue')}"
                )

    if not highlights and output.summary:
        highlights.append(output.summary)

    suggested_actions = []
    if output.removed_count > 0:
        suggested_actions.append("Please confirm why previous rows/notes were removed.")
    if output.engine_name == "excel" and any(
        c.get("kind") == "formula_change" for c in (rj.get("changes") or [])
    ):
        suggested_actions.append("Please verify updated formula ranges and totals.")
    if not suggested_actions:
        suggested_actions.append("Changes look consistent with the previous version.")

    return {
        "source": "semantic_engine",
        "model": None,
        "headline": headline,
        "deterministicHeadline": headline,
        "highlights": highlights[:6],
        "suggestedReviewComments": suggested_actions,
    }


def _call_ollama_narrative(cfg: WorkerConfig, prompt: str) -> tuple[str, str] | None:
    base = cfg.ollama_base_url.rstrip("/")
    tags_req = urllib.request.Request(f"{base}/api/tags", method="GET")
    try:
        with urllib.request.urlopen(tags_req, timeout=0.6) as resp:
            tags_data = json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None

    models = [m.get("name") for m in (tags_data.get("models") or []) if m.get("name")]
    if not models:
        return None

    chosen = cfg.ollama_model if cfg.ollama_model in models else models[0]
    body = json.dumps({
        "model": chosen,
        "prompt": prompt,
        "stream": False,
        "keep_alive": "30s",
        "options": {"temperature": 0.1, "num_predict": 140},
    }).encode("utf-8")

    gen_req = urllib.request.Request(
        f"{base}/api/generate",
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(gen_req, timeout=10.0) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            text = (payload.get("response") or "").strip()
            return (text, chosen) if text else None
    except Exception as exc:
        logger.debug(f"Ollama enrichment skipped cleanly: {exc}")
        return None


def _call_hf_api_narrative(cfg: WorkerConfig, prompt: str) -> tuple[str, str] | None:
    if not cfg.hf_api_token:
        return None

    url = f"https://router.huggingface.co/hf-inference/models/{cfg.hf_model_id}/v1/chat/completions"
    body = json.dumps({
        "model": cfg.hf_model_id,
        "messages": [
            {"role": "system", "content": "You summarize spreadsheet and document version diffs concisely for a manager in 2 plain sentences."},
            {"role": "user", "content": prompt},
        ],
        "max_tokens": 140,
        "temperature": 0.1,
    }).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {cfg.hf_api_token}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=10.0) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            choices = payload.get("choices") or []
            if choices:
                content = (choices[0].get("message", {}).get("content") or "").strip()
                if content:
                    return (content, cfg.hf_model_id)
    except Exception as exc:
        logger.debug(f"Hugging Face API enrichment skipped cleanly: {exc}")
    return None


def enrich_output_with_ai_insights(
    output: ComparisonOutput,
    cfg: WorkerConfig,
    source_filename: str = "",
    target_filename: str = "",
) -> ComparisonOutput:
    if output.status != "completed":
        return output

    insights = build_deterministic_insights(output, source_filename, target_filename)
    provider = (cfg.ai_summary_provider or "off").lower()

    if provider != "off":
        prompt = (
            f"Summarize these file version changes from '{source_filename}' to '{target_filename}' "
            f"for a manager in 1-2 short clear sentences without inventing any numbers:\n"
            f"Counts: +{output.added_count} added, -{output.removed_count} removed, ~{output.modified_count} modified.\n"
            f"Key highlights:\n- " + "\n- ".join(insights["highlights"])
        )

        llm_res = None
        if provider in ("auto", "ollama"):
            llm_res = _call_ollama_narrative(cfg, prompt)
            if llm_res:
                insights["headline"] = llm_res[0]
                insights["source"] = "ollama_local"
                insights["model"] = llm_res[1]
        if not llm_res and provider in ("auto", "hf_api"):
            llm_res = _call_hf_api_narrative(cfg, prompt)
            if llm_res:
                insights["headline"] = llm_res[0]
                insights["source"] = "huggingface_api"
                insights["model"] = llm_res[1]

    enriched_json = dict(output.result_json or {})
    enriched_json["insights"] = insights
    return ComparisonOutput(
        status=output.status,
        engine_name=output.engine_name,
        added_count=output.added_count,
        removed_count=output.removed_count,
        modified_count=output.modified_count,
        summary=output.summary,
        result_json=enriched_json,
        artifacts=output.artifacts,
        error_message=output.error_message,
    )
