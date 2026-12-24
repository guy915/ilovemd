"""Corrects what the OCR model writes twice or what Marker leaves out or adds: the signs in front of
list items, checkboxes, formulas within code or bold cells, and spaces around formulas. Only for the converter container (needs its packages)."""

import re

from bs4 import BeautifulSoup, NavigableString, Tag
from marker.renderers.markdown import Markdownify

BULLET = re.compile(r"\s*([•◦‣⁃∙·▪▫■□●○➢➤►▶❖✓✔–—*-])(?:\s+|$)")
MARKER = re.compile(r"\s*\(?(\d{1,3}|[a-zA-Z]|[ivx]{1,5})[.)](?:\s+|$)")


def _first_text(item: Tag) -> NavigableString | None:
    """The text at the start of a list item, unless a list or a formula comes first."""
    for node in item.descendants:
        if isinstance(node, Tag) and node.name in (
            "ul",
            "ol",
            "math",
            "table",
            "input",
            "img",
        ):
            return None
        if isinstance(node, NavigableString) and node.strip():
            return node
    return None


def _tidy_list(tag: Tag) -> None:
    """The model writes a list as one, but often also the bullet or number that is on the page, and
    Markdown then shows both."""
    items = tag.find_all("li", recursive=False)
    texts = [_first_text(item) for item in items]

    bullets = [BULLET.match(text) if text else None for text in texts]
    # Different ones mean something, like the chosen answer of a question
    if len({match[1] for match in bullets if match}) == 1:
        for text, match in zip(texts, bullets):
            if match:
                text.replace_with(text[match.end() :])
        return

    markers = [MARKER.match(text) if text else None for text in texts]
    if not items or not all(markers):
        return
    names = [match[1] for match in markers]
    first = int(names[0]) if names[0].isdigit() else None
    if first is not None and names == [str(first + n) for n in range(len(names))]:
        for text, match in zip(texts, markers):
            text.replace_with(text[match.end() :])
        tag.name = "ol"
        tag["start"] = str(first)
    else:
        # Markdown has only numbers, so "a." stays as text
        tag.name = "ul"


def _tidy_code(soup: BeautifulSoup, tag: Tag) -> None:
    """Formulas don't work within a code block, so write such a block (mostly an algorithm) as
    normal lines, with their indentation."""
    if not tag.find("math"):
        return
    for text in list(tag.find_all(string=True)):
        if text.find_parent("math"):
            continue
        # Also spaces within a line, as an algorithm often has its indentation after the line number
        first, *others = re.sub(r"(?<=\n) +| {2,}", lambda m: "\u00a0" * len(m[0]), text).split("\n")
        nodes = [NavigableString(first)]
        for line in others:
            nodes += [soup.new_tag("br"), NavigableString(line)]
        text.replace_with(*nodes)
    for code in tag.find_all("code"):
        code.unwrap()
    tag.name = "p"


def tidy(html: str) -> str:
    soup = BeautifulSoup(html, "html.parser")
    for box in soup.find_all("input"):
        signs = {"checkbox": "☐☒", "radio": "○●"}.get(str(box.get("type", "")).lower())
        if signs:
            space = "" if str(box.next_sibling or "")[:1].isspace() else " "
            box.replace_with(signs[box.has_attr("checked")] + space)
    soup.smooth()
    for tag in soup.find_all(["ul", "ol"]):
        _tidy_list(tag)
    for tag in soup.find_all("pre"):
        _tidy_code(soup, tag)
    # A heading cell is bold already, and Markdown would show the tags
    for cell in soup.find_all("th"):
        for bold in cell.find_all(["b", "strong"]):
            bold.unwrap()
    # In a cell, Marker only finds the formulas that are not within another tag
    for formula in soup.select("td math, th math"):
        while formula.parent.name not in ("td", "th"):
            formula.parent.unwrap()
    return str(soup)


NEEDS_TIDYING = re.compile(
    r"<(?:li|input|th)\b|<(?:pre|td)\b.*<math\b", re.DOTALL | re.IGNORECASE
)


def _touches(sibling, end: int) -> bool:
    """Whether a formula needs a space on this side, or Markdown wouldn't see that it is one."""
    if isinstance(sibling, NavigableString):
        return bool(sibling) and (sibling[end].isalnum() or sibling[end] in "$\\")
    return sibling is not None and sibling.name != "br"


def _convert_math(self, el, text, parent_tags, convert=Markdownify.convert_math):
    """Marker puts a space on both sides of each formula, also before a comma or a full stop."""
    result = convert(self, el, text, parent_tags)
    if el.get("display") == "block":
        return result
    before = " " if _touches(el.previous_sibling, -1) else ""
    after = " " if _touches(el.next_sibling, 0) else ""
    return before + result.strip() + after


Markdownify.convert_math = _convert_math
