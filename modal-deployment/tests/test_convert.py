"""convert(), with a faked `marker` package."""

import importlib
import io
import os
import sys
import types
import urllib.error
from pathlib import Path

import pytest


@pytest.fixture
def marker(modal_app, conversion, monkeypatch):
    """Records what convert() hands to Marker; set `error` to make the conversion fail."""
    seen = types.SimpleNamespace(error=None, parser_config=None, config=None, path=None, warning=None, markdown="# md")

    class ConfigParser:
        def __init__(self, config):
            seen.parser_config = config

        def generate_config_dict(self):
            # Like the real one, may drop the key
            return {k: v for k, v in seen.parser_config.items() if k != "gemini_api_key"}

        def get_renderer(self):
            return "renderer"

        def get_llm_service(self):
            return seen.parser_config.get("llm_service")

    class LinkKeepingConverter:
        def __init__(self, artifact_dict, config, renderer, llm_service):
            seen.config = config
            self.llm_service = llm_service and types.SimpleNamespace(warning=lambda: seen.warning)
            seen.models = artifact_dict

        def __call__(self, path):
            seen.path = Path(path)
            seen.content = seen.path.read_bytes()
            if seen.error:
                raise seen.error
            return "rendered"

    class RemoteModel(types.SimpleNamespace):
        __enter__ = lambda self: self
        __exit__ = lambda self, *exc_info: None

        def __init__(self, ask):
            super().__init__(ask=ask, incomplete_pages=seen.incomplete_pages)

    modules = {
        "marker": {},
        "marker.config": {},
        "marker.config.parser": {"ConfigParser": ConfigParser},
        "marker_backend.links": {"LinkKeepingConverter": LinkKeepingConverter},
        "marker.models": {"create_model_dict": lambda **options: options},
        "marker_backend.ocr": {"RemoteModel": RemoteModel},
        "marker.output": {"text_from_rendered": lambda rendered: (seen.markdown, None, {})},
    }
    for name, attributes in modules.items():
        module = types.ModuleType(name)
        module.__dict__.update(attributes)
        monkeypatch.setitem(sys.modules, name, module)
    monkeypatch.setattr(conversion.urllib.request, "urlopen", lambda *_, **__: io.BytesIO())
    monkeypatch.setattr(conversion, "prepare_marker", lambda: None)
    seen.incomplete_pages = []
    gpus = importlib.import_module("marker_backend.gpus")
    monkeypatch.setattr(gpus, "FirstReadyReader", lambda readers: [type(r) for r in readers])
    monkeypatch.setattr(conversion, "read_pdf", lambda path, page_range: (page_range, {}))
    return seen


FIRST_20 = ", ".join(map(str, range(1, 21)))
NO_OPTIONS = {"output_format": "markdown", "mode": "vllm", "page_range": None, "pdf_links": {}}


def test_success(modal_app, marker):
    result = modal_app.convert_pdf(b"%PDF")
    assert result == {"success": True, "markdown": "# md", "images": {}}
    assert marker.config == NO_OPTIONS
    assert marker.content == b"%PDF"
    assert not marker.path.parent.exists()
    assert marker.models["inference_manager"].ask == [modal_app.PageReader, modal_app.SparePageReader]
    assert marker.models["load_indra"] is False


def test_options_reach_the_config(modal_app, marker):
    environment = dict(os.environ)
    modal_app.convert_pdf(
        b"x",
        paginate=True,
        page_range="0-4",
        keep_headers_footers=True,
        extract_images=False,
        describe_images=True,
        use_llm=True,
        api_key="gemini-key",
        redo_inline_math=True,
    )
    assert marker.config == {
        **NO_OPTIONS,
        "paginate_output": True,
        "page_range": "0-4",
        "keep_headers_footers": True,
        "disable_image_extraction": True,
        "ImageDescriptionProcessor_extract_images": False,
        "use_llm": True,
        "gemini_api_key": "gemini-key",
        "llm_service": "marker_backend.gemini.GeminiService",
        "gemini_model_name": "gemini-3.5-flash-lite",
        "max_concurrency": 8,
        "max_retries": 5,
        "redo_inline_math": True,
    }
    assert marker.parser_config["gemini_api_key"] == "gemini-key"
    assert dict(os.environ) == environment


def test_images_are_only_described_when_asked(conversion, marker):
    conversion.convert(b"x", "ask", extract_images=False, use_llm=True, api_key="gemini-key")
    assert marker.config["ImageDescriptionProcessor_extract_images"] is True


def test_gemini_options_need_the_llm(conversion, marker):
    conversion.convert(b"x", "ask", describe_images=True, redo_inline_math=True)
    assert marker.config == NO_OPTIONS


def test_description_label_has_no_block_id(conversion, marker):
    marker.markdown = "Image /page/1/Figure/4 description: A chart."
    assert conversion.convert(b"x", "ask")["markdown"] == "Image description: A chart."


def test_unreadable_pdf_is_explained_without_starting_a_gpu(conversion, marker, monkeypatch):
    def fail(path, page_range):
        raise conversion.PdfError("Protected")

    monkeypatch.setattr(conversion, "read_pdf", fail)
    assert conversion.convert(b"x", "ask") == {"success": False, "error": "Protected"}


def test_skipped_gemini_requests_are_reported(conversion, marker):
    marker.warning = "Skipped 1 of 2"
    result = conversion.convert(b"x", "ask", use_llm=True, api_key="gemini-key")
    assert result == {"success": True, "markdown": "# md", "images": {}, "warning": "Skipped 1 of 2"}


def test_key_is_not_used_without_llm(conversion, marker):
    conversion.convert(b"x", "ask", api_key="gemini-key")
    assert "gemini_api_key" not in marker.config


@pytest.mark.parametrize(
    "error, message",
    [
        (RuntimeError("boom"), "Unexpected error: boom"),
        (RuntimeError("Read timed out"), "Conversion timed out"),
        (RuntimeError("Timeout waiting"), "Conversion timed out"),
    ],
)
def test_errors(conversion, marker, error, message):
    marker.error = error
    assert conversion.convert(b"x", "ask") == {"success": False, "error": message}
    assert not marker.path.parent.exists()


def test_ocr_error_is_reported(conversion, marker):
    marker.error = conversion.OcrError("No answers")
    assert conversion.convert(b"x", "ask") == {"success": False, "error": "No answers"}


def gemini_answers(conversion, monkeypatch, code, body=b""):
    def urlopen(request, timeout):
        assert request.get_header("X-goog-api-key") == "gemini-key"
        raise urllib.error.HTTPError(request.full_url, code, "reason", {}, io.BytesIO(body))

    monkeypatch.setattr(conversion.urllib.request, "urlopen", urlopen)


@pytest.mark.parametrize(
    "code, body, reason",
    [
        (400, b'{"error": {"message": "API key not valid."}}', "API key not valid."),
        (403, b"not JSON", "error 403"),
    ],
)
def test_rejected_gemini_key_is_reported(conversion, marker, monkeypatch, code, body, reason):
    gemini_answers(conversion, monkeypatch, code, body)
    result = conversion.convert(b"x", "ask", use_llm=True, api_key="gemini-key")
    assert result == {"success": False, "error": f"Gemini did not accept the API key: {reason}"}
    assert marker.path is None
    # Without the LLM the key doesn't matter
    assert conversion.convert(b"x", "ask", api_key="gemini-key")["success"]


@pytest.mark.parametrize("code", [429, 503])
def test_busy_gemini_does_not_stop_the_conversion(conversion, marker, monkeypatch, code):
    gemini_answers(conversion, monkeypatch, code)
    assert conversion.convert(b"x", "ask", use_llm=True, api_key="gemini-key")["success"]


@pytest.mark.parametrize(
    "pages, incomplete, warning",
    [
        (None, [2], "A part of page 3 could not be read and is missing."),
        ([4, 9], [0, 1], "Parts of these pages could not be read and are missing: 5, 10."),
        (
            None,
            list(range(22)),
            f"Parts of these pages could not be read and are missing: {FIRST_20} and 2 more.",
        ),
    ],
)
def test_incomplete_pages_give_a_warning(modal_app, marker, pages, incomplete, warning):
    marker.incomplete_pages.extend(incomplete)
    result = modal_app.convert_pdf(b"%PDF", page_range=pages)
    assert result["success"]
    assert result["warning"] == warning


def test_both_warnings(modal_app, marker):
    marker.incomplete_pages.append(0)
    marker.warning = "Gemini skipped 1."
    result = modal_app.convert_pdf(b"%PDF", use_llm=True, api_key="k")
    page = "A part of page 1 could not be read and is missing."
    assert result["warning"] == f"{page} Gemini skipped 1."
