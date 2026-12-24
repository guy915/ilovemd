"""Page ranges. The rest of marker_backend/pdf.py and links.py needs PDFium and Marker, which are
not installed here: test_links.py covers it where they are."""

import pytest


@pytest.fixture
def pdf(conversion):
    from marker_backend import pdf

    return pdf


@pytest.mark.parametrize(
    "page_range, page_count, pages",
    [
        (None, 3, None),
        ("0", 3, [0]),
        ("0-1,4,1", 9, [0, 1, 4]),
        ("1-99,200", 3, [1, 2]),
    ],
)
def test_select_pages(pdf, page_range, page_count, pages):
    assert pdf.select_pages(page_range, page_count) == pages


@pytest.mark.parametrize("page_count, text", [(1, "1 page"), (3, "3 pages")])
def test_no_pages_left(pdf, page_count, text):
    with pytest.raises(pdf.PdfError, match=f"This PDF has only {text}, so"):
        pdf.select_pages("5-8", page_count)
