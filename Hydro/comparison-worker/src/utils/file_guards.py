from dataclasses import dataclass
from io import BytesIO
import zipfile


class ComparisonGuardError(Exception):
    """Raised when an input file violates size, format, or security constraints."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class FileSafetyLimits:
    max_bytes: int
    max_zip_uncompressed_bytes: int = 120 * 1024 * 1024
    max_zip_entries: int = 5000
    max_zip_ratio: int = 100
    max_image_pixels: int = 40_000_000
    max_pdf_pages: int = 200


def enforce_file_size(byte_length: int, limits: FileSafetyLimits) -> None:
    if byte_length <= 0:
        raise ComparisonGuardError("EMPTY_FILE", "File is empty and cannot be compared.")
    if byte_length > limits.max_bytes:
        raise ComparisonGuardError(
            "FILE_TOO_LARGE",
            f"File size ({byte_length} bytes) exceeds limit ({limits.max_bytes} bytes).",
        )


def inspect_zip_safety(file_bytes: bytes, limits: FileSafetyLimits) -> None:
    try:
        with zipfile.ZipFile(BytesIO(file_bytes), "r") as zf:
            infos = zf.infolist()
            if len(infos) > limits.max_zip_entries:
                raise ComparisonGuardError(
                    "ZIP_TOO_MANY_ENTRIES",
                    f"Archive contains {len(infos)} entries, exceeding safe limit ({limits.max_zip_entries}).",
                )
            total_uncompressed = 0
            total_compressed = max(len(file_bytes), 1)
            for info in infos:
                if info.file_size < 0:
                    raise ComparisonGuardError("INVALID_ARCHIVE", "Negative archive member size detected.")
                total_uncompressed += info.file_size
                if total_uncompressed > limits.max_zip_uncompressed_bytes:
                    raise ComparisonGuardError(
                        "ZIP_BOMB_DETECTED",
                        "Archive uncompressed payload exceeds safe safety ceiling.",
                    )
            if total_uncompressed / total_compressed > limits.max_zip_ratio and total_uncompressed > 10 * 1024 * 1024:
                raise ComparisonGuardError(
                    "ZIP_BOMB_DETECTED",
                    "Suspicious archive compression ratio detected.",
                )
    except zipfile.BadZipFile as exc:
        raise ComparisonGuardError("CORRUPT_ARCHIVE", "Document archive structure is invalid or corrupt.") from exc


def enforce_image_dimensions(width: int, height: int, limits: FileSafetyLimits) -> None:
    if width <= 0 or height <= 0:
        raise ComparisonGuardError("INVALID_IMAGE", "Image has invalid zero dimensions.")
    if width * height > limits.max_image_pixels:
        raise ComparisonGuardError(
            "IMAGE_TOO_LARGE",
            f"Image pixel count ({width}x{height}) exceeds safe ceiling ({limits.max_image_pixels}).",
        )
