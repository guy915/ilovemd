"""PDFium's pages are closed only under the PDF lock. Needs the packages of requirements.txt, so
CI skips this."""

import gc
from pathlib import Path

import pytest

pytest.importorskip("marker")
pytest.importorskip("pypdfium2")

TEST_PDF = str(Path(__file__).parent / "test.pdf")


@pytest.fixture
def closed_without_lock(conversion, monkeypatch):
    """The PDFium objects that were closed while nobody held the lock."""
    from pypdfium2.internal import bases

    close = bases._close_template
    found = []

    def checked_close(info, owner):
        if not conversion._pdf_lock.locked():
            found.append(owner.type.__name__)
        close(info, owner)

    monkeypatch.setattr(bases, "_close_template", checked_close)
    return found


def test_reading_links(conversion, closed_without_lock):
    with conversion._pdf_lock:
        conversion.read_pdf(TEST_PDF, None)
    gc.collect()
    assert closed_without_lock == []


def test_rendering_pages(conversion, closed_without_lock):
    import pypdfium2
    from marker.providers.pdf import PdfProvider

    conversion.prepare_marker()
    provider = PdfProvider(TEST_PDF, {"force_ocr": True})
    assert provider.get_images([0], 96)
    with provider.get_doc() as document:
        document[0]
        # Nothing uses the page any more, but the document still has it
        gc.collect()
        assert [page().raw for page in document._kids if page()]
    gc.collect()
    assert closed_without_lock == []
    assert isinstance(document, pypdfium2.PdfDocument)
