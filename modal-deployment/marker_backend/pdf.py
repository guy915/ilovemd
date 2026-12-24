"""Reading a PDF before Marker does: its page count and its web links.

PDFium is not thread-safe, so callers must hold conversion.py's PDF lock.
"""

import ctypes
from typing import NamedTuple
from urllib.parse import urlsplit

LINK_SCHEMES = ("http", "https", "mailto")
MAX_URL_BYTES = 8192


class PdfError(Exception):
    """The PDF can't be converted, for a reason its owner can understand."""


class Link(NamedTuple):
    text: str
    url: str


def keep_pages_open(document) -> None:
    """Keep the pages of this document until it is closed, which closes them too. Otherwise
    Python's garbage collector closes them, at any moment and in any thread, so without the PDF
    lock. If another thread is using PDFium then, the whole container crashes (exit code 139)."""
    get_page = document.get_page
    pages = []

    def get_page_and_keep_it(index):
        page = get_page(index)
        pages.append(page)
        return page

    document.get_page = get_page_and_keep_it


def parse_page_range(page_range: str) -> list[tuple[int, int]]:
    """Parse "0-4,7" (pages count from 0). Raises ValueError if it is anything else."""
    ranges = []
    for part in page_range.split(","):
        first, _, last = part.partition("-")
        if not all(number.isdecimal() and len(number) <= 6 for number in (first, last or first)):
            raise ValueError(page_range)
        ranges.append((int(first), int(last or first)))
        if ranges[-1][0] > ranges[-1][1]:
            raise ValueError(page_range)
    return ranges


def select_pages(page_range: str | None, page_count: int) -> list[int] | None:
    """The pages of a range that the PDF has, or None for all pages."""
    if not page_range:
        return None
    pages = {
        page
        for first, last in parse_page_range(page_range)
        for page in range(first, min(last + 1, page_count))
    }
    if not pages:
        count = "1 page" if page_count == 1 else f"{page_count} pages"
        raise PdfError(f"This PDF has only {count}, so there is nothing to convert.")
    return sorted(pages)


def read_pdf(path: str, page_range: str | None) -> tuple[list[int] | None, dict[int, list[Link]]]:
    """Return the pages to convert (None for all) and the web links on each of them."""
    import pypdfium2

    try:
        document = pypdfium2.PdfDocument(path)
    except pypdfium2.PdfiumError as e:
        if "password" in str(e).lower():
            raise PdfError("This PDF is protected with a password. Remove it and try again.") from e
        raise PdfError("This file is damaged or is not a PDF.") from e
    with document:
        if not len(document):
            raise PdfError("This PDF has no pages.")
        pages = select_pages(page_range, len(document))
        links = {}
        for index in pages if pages is not None else range(len(document)):
            try:
                links[index] = _read_links(document, index)
            except pypdfium2.PdfiumError as e:
                print(f"[read_pdf] No links from page {index}: {e}")
        return pages, links


def _read_links(document, index: int) -> list[Link]:
    """The links of a page. One that goes on in the next line gives one link per line."""
    import pypdfium2.raw as pdfium

    page = document[index]
    links: list[Link] = []
    try:
        text_page = None
        position, annotation = ctypes.c_int(0), pdfium.FPDF_LINK()
        while pdfium.FPDFLink_Enumerate(page, position, annotation):
            url = _get_url(document, annotation)
            box = pdfium.FS_RECTF()
            if not url or not pdfium.FPDFLink_GetAnnotRect(annotation, box):
                continue
            text_page = text_page or page.get_textpage()
            text = text_page.get_text_bounded(box.left, box.bottom, box.right, box.top)
            links.append(Link(text, url))
    finally:
        page.close()  # And its text page. See keep_pages_open for what happens without this.
    return links


def _get_url(document, annotation) -> str | None:
    import pypdfium2.raw as pdfium

    action = pdfium.FPDFLink_GetAction(annotation)
    if not action:
        return None
    size = pdfium.FPDFAction_GetURIPath(document, action, None, 0)
    if not 1 < size <= MAX_URL_BYTES:
        return None
    buffer = ctypes.create_string_buffer(size)
    pdfium.FPDFAction_GetURIPath(document, action, buffer, size)
    url = buffer.value.decode("utf-8", "replace").strip()
    try:
        return url if urlsplit(url).scheme.lower() in LINK_SCHEMES else None
    except ValueError:
        return None
