"""Marker's PDF converter, changed to keep web links. The OCR model sees that a text is a link but
not where it goes, and writes "#". Imports Marker, so only for the GPU container."""

import re

from bs4 import BeautifulSoup
from marker.converters.pdf import PdfConverter
from marker.processors import BaseProcessor
from marker.processors.llm.llm_equation import LLMEquationProcessor
from marker.processors.llm.llm_image_description import LLMImageDescriptionProcessor

from .pdf import Link
from .processors import EquationProcessor, ImageDescriptionProcessor
from .tidy import NEEDS_TIDYING, tidy

MIN_LIKENESS = 0.4


def _letters(text: str) -> str:
    return re.sub(r"[\W_]+", "", text).casefold()


def _likeness(a: str, b: str) -> float:
    """1 for the same text, less the smaller the part of it that the other one is."""
    if a and b and (a in b or b in a):
        return min(len(a), len(b)) / max(len(a), len(b))
    return 0


def find_link(text: str, links: list[Link]) -> Link | None:
    """The link whose text is most like this one, the first if several are. OCR and PDF text
    differ in spaces and punctuation, and a link's box can cover more or less than its words."""
    wanted = _letters(text)
    scores = [_likeness(wanted, _letters(link.text)) for link in links]
    best = max(scores, default=0)
    # Below this, a wrong address is more likely than a right one
    return links[scores.index(best)] if best >= MIN_LIKENESS else None


def restore_links(html: str, links: list[Link]) -> str:
    """Fill in the address of each link in the HTML of one page. A link without an address
    becomes plain text."""
    unused = list(links)  # First, so that the same words can link to different places
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup.find_all("a"):
        text = tag.get_text()
        link = find_link(text, unused)
        if not link or _letters(link.text) != _letters(text):
            link = find_link(text, links)
        if link:
            tag["href"] = link.url
            if link in unused:
                unused.remove(link)
        elif tag.get("href", "").strip() in ("", "#"):
            tag.unwrap()
    return str(soup)


class LinkProcessor(BaseProcessor):
    pdf_links = None  # Page number -> links, from read_pdf

    def __call__(self, document):
        for page in document.pages:
            links = list((self.pdf_links or {}).get(page.page_id, []))
            for block in page.children or []:
                html = getattr(block, "html", None)
                if html and "<a" in html:
                    block.html = restore_links(html, links)


class TidyProcessor(BaseProcessor):
    def __call__(self, document):
        for page in document.pages:
            for block in page.children or []:
                html = getattr(block, "html", None)
                if html and NEEDS_TIDYING.search(html):
                    block.html = tidy(html)


# Marker's steps that are replaced by our versions of them
OWN_PROCESSORS = {
    LLMEquationProcessor: EquationProcessor,
    LLMImageDescriptionProcessor: ImageDescriptionProcessor,
}


class LinkKeepingConverter(PdfConverter):
    default_processors = (
        *(OWN_PROCESSORS.get(step, step) for step in PdfConverter.default_processors),
        LinkProcessor,
        TidyProcessor,
    )
