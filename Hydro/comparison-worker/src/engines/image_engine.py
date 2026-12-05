from io import BytesIO
from typing import Any
import cv2
import numpy as np
from PIL import Image
from src.engines.base import BaseComparisonEngine, ComparisonOutput
from src.utils.file_guards import ComparisonGuardError, FileSafetyLimits, enforce_image_dimensions


def render_visual_diff_png(src_rgb: np.ndarray, tgt_rgb: np.ndarray) -> tuple[bytes, int, float, list[dict[str, int]]]:
    h = max(src_rgb.shape[0], tgt_rgb.shape[0])
    w = max(src_rgb.shape[1], tgt_rgb.shape[1])

    src_canvas = np.full((h, w, 3), 255, dtype=np.uint8)
    tgt_canvas = np.full((h, w, 3), 255, dtype=np.uint8)
    src_canvas[: src_rgb.shape[0], : src_rgb.shape[1]] = src_rgb
    tgt_canvas[: tgt_rgb.shape[0], : tgt_rgb.shape[1]] = tgt_rgb

    diff_rgb = cv2.absdiff(src_canvas, tgt_canvas)
    diff_gray = cv2.cvtColor(diff_rgb, cv2.COLOR_RGB2GRAY)
    _, thresh = cv2.threshold(diff_gray, 15, 255, cv2.THRESH_BINARY)

    changed_pixels = int(np.count_nonzero(thresh))
    total_pixels = int(thresh.size) or 1
    changed_percent = round((changed_pixels * 100.0) / total_pixels, 4)

    kernel = np.ones((5, 5), np.uint8)
    dilated = cv2.dilate(thresh, kernel, iterations=2)
    contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    annotated = tgt_canvas.copy()
    regions: list[dict[str, int]] = []
    for contour in contours:
        x, y, cw, ch = cv2.boundingRect(contour)
        if cw * ch < 16:
            continue
        regions.append({"x": int(x), "y": int(y), "width": int(cw), "height": int(ch)})
        cv2.rectangle(annotated, (x, y), (x + cw, y + ch), (220, 38, 38), 2)

    heatmap = np.zeros_like(tgt_canvas)
    heatmap[:, :, 0] = thresh
    overlay = cv2.addWeighted(tgt_canvas, 0.75, heatmap, 0.25, 0)

    divider = np.full((h, 4, 3), 203, dtype=np.uint8)
    composite = np.concatenate([src_canvas, divider, annotated, divider, overlay], axis=1)

    max_composite_width = 2400
    if composite.shape[1] > max_composite_width:
        scale = max_composite_width / composite.shape[1]
        composite = cv2.resize(
            composite,
            (max_composite_width, max(1, int(composite.shape[0] * scale))),
            interpolation=cv2.INTER_AREA,
        )

    out_buf = BytesIO()
    Image.fromarray(composite).save(out_buf, format="PNG")
    return out_buf.getvalue(), changed_pixels, changed_percent, regions


class ImageComparisonEngine(BaseComparisonEngine):
    def __init__(self, limits: FileSafetyLimits | None = None):
        self.limits = limits or FileSafetyLimits(max_bytes=50 * 1024 * 1024)

    def compare(self, source_bytes: bytes, target_bytes: bytes, metadata: dict[str, Any]) -> ComparisonOutput:
        try:
            with Image.open(BytesIO(source_bytes)) as s_img, Image.open(BytesIO(target_bytes)) as t_img:
                enforce_image_dimensions(s_img.width, s_img.height, self.limits)
                enforce_image_dimensions(t_img.width, t_img.height, self.limits)
                src_size = {"width": s_img.width, "height": s_img.height}
                tgt_size = {"width": t_img.width, "height": t_img.height}
                src_rgb = np.array(s_img.convert("RGB"))
                tgt_rgb = np.array(t_img.convert("RGB"))
        except ComparisonGuardError:
            raise
        except Exception as exc:
            raise ComparisonGuardError("CORRUPT_IMAGE", f"Unable to decode image file: {exc}") from exc

        png_bytes, changed_pixels, changed_percent, regions = render_visual_diff_png(src_rgb, tgt_rgb)

        modified_count = len(regions) if regions else (1 if changed_pixels > 0 else 0)
        dimensions_changed = src_size != tgt_size

        artifacts: list[dict[str, Any]] = []
        upload_cb = metadata.get("upload_artifact")
        if callable(upload_cb) and (changed_pixels > 0 or dimensions_changed):
            artifact_prefix = metadata.get("artifactPrefix") or "comparisons/"
            storage_key = f"{artifact_prefix}visual_diff.png"
            upload_cb(storage_key, png_bytes, "image/png")
            artifacts.append({
                "artifactType": "visual_diff_image",
                "storageKey": storage_key,
                "mimeType": "image/png",
                "fileSize": len(png_bytes),
                "metadata": {
                    "changedRegions": len(regions),
                    "changedPercent": changed_percent,
                },
            })

        summary = (
            "Images are visually identical."
            if changed_pixels == 0 and not dimensions_changed
            else f"Image visual diff: {changed_percent}% pixels changed across {len(regions)} region(s)."
        )

        return ComparisonOutput(
            status="completed",
            engine_name="image",
            added_count=1 if tgt_size["width"] * tgt_size["height"] > src_size["width"] * src_size["height"] else 0,
            removed_count=1 if tgt_size["width"] * tgt_size["height"] < src_size["width"] * src_size["height"] else 0,
            modified_count=modified_count,
            summary=summary,
            result_json={
                "engine": "image",
                "sourceDimensions": src_size,
                "targetDimensions": tgt_size,
                "dimensionsChanged": dimensions_changed,
                "changedPixels": changed_pixels,
                "changedPercent": changed_percent,
                "changedRegions": regions[:100],
            },
            artifacts=artifacts,
        )
