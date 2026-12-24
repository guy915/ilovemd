"""PDF to Markdown conversion with Marker. Runs in the converter container, which has no GPU: it
sends the pages to the containers that have one (see ocr.py)."""

import base64
import contextlib
import functools
import io
import json
import re
import tempfile
import threading
import traceback
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from .pdf import PdfError, keep_pages_open, read_pdf
from .picture import is_picture, picture_to_pdf

# Works with free keys. Its lowest thinking level is set in gemini.py.
GEMINI_MODEL = "gemini-3.5-flash-lite"
GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models"

_pdf_lock = threading.Lock()

# Marker writes "Image /page/1/Figure/4 description: A bar chart ..."
_DESCRIPTION_LABEL = re.compile(r"Image /page/\d+/\w+/\d+ description: ")


class OcrError(Exception):
    """The OCR model gave no answers."""


class GeminiKeyError(Exception):
    """Gemini doesn't accept the user's key."""


def check_gemini_key(api_key: str) -> None:
    """Ask Gemini about the model, which is free. Marker only logs a failed Gemini request, so
    with a wrong key it would return a document without LLM enhancement as a success."""
    request = urllib.request.Request(
        f"{GEMINI_API_URL}/{GEMINI_MODEL}", headers={"x-goog-api-key": api_key}
    )
    try:
        with urllib.request.urlopen(request, timeout=10):
            return
    except urllib.error.HTTPError as e:
        # A rate limit or an outage says nothing about the key
        if e.code == 429 or e.code >= 500:
            print(f"[check_gemini_key] Not checked: {e}")
            return
        try:
            reason = json.load(e)["error"]["message"]
        except (ValueError, KeyError, TypeError):
            reason = f"error {e.code}"
        raise GeminiKeyError(f"Gemini did not accept the API key: {reason}") from e
    except OSError as e:
        print(f"[check_gemini_key] Not checked: {e}")


def read_pdfs_one_at_a_time(provider_class) -> None:
    """Put a lock around Marker's use of PDFium, which is not thread-safe: Marker's threads for
    Gemini can read pages at the same time, which crashes the container."""
    get_doc = provider_class.get_doc

    @contextlib.contextmanager
    def locked_get_doc(self):
        with _pdf_lock, get_doc(self) as doc:
            keep_pages_open(doc)
            yield doc

    provider_class.get_doc = locked_get_doc


@functools.cache  # Once per container
def prepare_marker() -> None:
    """Import and set up Marker, which takes seconds. It is part of the container's memory
    snapshot, so that a conversion doesn't wait for it."""
    import marker.config.parser
    import marker.output  # noqa: F401
    from marker.providers.pdf import PdfProvider

    from . import gemini, links, ocr  # noqa: F401

    read_pdfs_one_at_a_time(PdfProvider)


def encode_images(images: dict[str, Any] | None) -> dict[str, str]:
    """Encode Marker's extracted images (name -> PIL image) as base64 strings."""
    encoded: dict[str, str] = {}
    for name, image in (images or {}).items():
        try:
            fmt = "PNG" if name.lower().endswith(".png") else "JPEG"
            if fmt == "JPEG" and image.mode not in ("RGB", "L"):
                image = image.convert("RGB")
            buffer = io.BytesIO()
            image.save(buffer, format=fmt)
            encoded[name] = base64.b64encode(buffer.getvalue()).decode("ascii")
        except Exception as e:  # noqa: BLE001
            print(f"[encode_images] Skipping image {name}: {e}")
    return encoded


def incomplete_pages_warning(pages: list[int]) -> str | None:
    """What to tell the user about these pages (counted from 0)."""
    if not pages:
        return None
    shown = ", ".join(str(page + 1) for page in pages[:20])
    if len(pages) > 20:
        shown += f" and {len(pages) - 20} more"
    if len(pages) == 1:
        return f"A part of page {shown} could not be read and is missing."
    return f"Parts of these pages could not be read and are missing: {shown}."


def convert(
    pdf_bytes: bytes,
    ask,
    paginate: bool = False,
    page_range: str | None = None,
    keep_headers_footers: bool = False,
    extract_images: bool = True,
    describe_images: bool = False,
    use_llm: bool = False,
    api_key: str | None = None,
    redo_inline_math: bool = False,
) -> dict:
    """ask is the Modal function of the GPU containers (see gpus.py and ocr.py).
    Return {success, markdown, images}, or {success, error}. A result with a page that is not
    complete, or that is only partly improved by Gemini, also has a warning. pdf_bytes may also be a picture. page_range is like
    "0-4,7"; describe_images and redo_inline_math need use_llm."""
    try:
        if is_picture(pdf_bytes):
            pdf_bytes = picture_to_pdf(pdf_bytes)
            page_range = None  # Meant for the PDFs of the same batch
        if use_llm and api_key:
            check_gemini_key(api_key)

        with tempfile.TemporaryDirectory() as temp_dir:
            input_file = Path(temp_dir) / "input.pdf"
            input_file.write_bytes(pdf_bytes)
            # Before Marker is loaded, so that a PDF that can't be read fails at once
            with _pdf_lock:
                pages, links = read_pdf(str(input_file), page_range)

            prepare_marker()
            from marker.config.parser import ConfigParser
            from marker.models import create_model_dict
            from marker.output import text_from_rendered

            from .links import LinkKeepingConverter
            from .ocr import RemoteModel

            # "vllm" is Marker's most accurate mode: the OCR model reads every page in full. The
            # other modes lost text, pictures and equations in our tests.
            config: dict[str, Any] = {"output_format": "markdown", "mode": "vllm"}
            if not extract_images:
                config["disable_image_extraction"] = True
            if paginate:
                config["paginate_output"] = True
            if keep_headers_footers:
                config["keep_headers_footers"] = True
            if use_llm:
                config["use_llm"] = True
                config["llm_service"] = "marker_backend.gemini.GeminiService"
                config["gemini_model_name"] = GEMINI_MODEL
                # Marker's own 3 make a file with many equations wait long. A free key gets 15 per
                # minute, so more of these have to be sent again.
                config["max_concurrency"] = 8
                config["max_retries"] = 5
                # Marker describes images only if it doesn't extract them, unless this says so
                config["ImageDescriptionProcessor_extract_images"] = not describe_images
                if redo_inline_math:
                    config["redo_inline_math"] = True
            # The Gemini key goes only into this request's config. Never set it in os.environ:
            # the container stays warm for the next requests, which could then use it.
            gemini = {"gemini_api_key": api_key} if use_llm and api_key else {}

            parser = ConfigParser({**config, **gemini})
            with RemoteModel(ask) as model:
                converter = LinkKeepingConverter(
                    # Indra is the model of Marker's faster, less accurate modes
                    artifact_dict=create_model_dict(inference_manager=model, load_indra=False),
                    config={
                        **parser.generate_config_dict(),
                        # Again, because ConfigParser may filter it out
                        **gemini,
                        # Not through ConfigParser, which expects text
                        "page_range": pages,
                        "pdf_links": links,
                    },
                    renderer=parser.get_renderer(),
                    llm_service=parser.get_llm_service(),
                )
                rendered = converter(str(input_file))
            markdown, _, images = text_from_rendered(rendered)
            markdown = _DESCRIPTION_LABEL.sub("Image description: ", markdown)

        result = {
            "success": True,
            "markdown": markdown,
            "images": encode_images(images) if extract_images else {},
        }
        incomplete = [pages[i] if pages else i for i in model.incomplete_pages]
        warnings = [incomplete_pages_warning(incomplete)]
        if use_llm:
            warnings.append(converter.llm_service.warning())
        if warning := " ".join(filter(None, warnings)):
            print(f"[convert] {warning}")
            result["warning"] = warning
        return result
    except (GeminiKeyError, OcrError, PdfError) as e:
        print(f"[convert] {e}")
        return {"success": False, "error": str(e)}
    except Exception as e:  # noqa: BLE001
        print(f"[convert] Error: {traceback.format_exc()}")
        message = str(e).lower()
        if "timeout" in message or "timed out" in message:
            return {"success": False, "error": "Conversion timed out"}
        return {"success": False, "error": f"Unexpected error: {e}"}
