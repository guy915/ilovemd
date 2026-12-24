"""Two of Marker's Gemini steps, changed to cost less and to lose nothing. Imports Marker, so only
for the converter container."""

import re

from marker.processors.llm.llm_equation import LLMEquationProcessor
from marker.processors.llm.llm_image_description import LLMImageDescriptionProcessor
from PIL import Image, ImageChops

# Pictures are compared at this size. Two crops of the same logo differ by a few pixels at their
# edges, because the OCR model draws each box anew.
COMPARED_SIZE = (64, 64)
MAX_DIFFERENCE = 40  # Of 255, at the point where they differ most
MAX_SIZE_DIFFERENCE = 0.03


def without_margin(image: Image.Image) -> Image.Image:
    """Cut off the empty space around a picture: the color of its top left corner."""
    image = image.convert("RGB")
    background = Image.new("RGB", image.size, image.getpixel((0, 0)))
    difference = ImageChops.difference(image, background).convert("L")
    box = difference.point(lambda value: 255 * (value > 24)).getbbox()
    return image.crop(box) if box else image


def is_same_picture(a: Image.Image, b: Image.Image) -> bool:
    """Whether these are the same picture, both without their margin."""
    for size_a, size_b in zip(a.size, b.size):
        if abs(size_a - size_b) > max(2, MAX_SIZE_DIFFERENCE * size_a):
            return False
    difference = ImageChops.difference(a.resize(COMPARED_SIZE), b.resize(COMPARED_SIZE))
    return max(high for _, high in difference.getextrema()) <= MAX_DIFFERENCE


class ImageDescriptionProcessor(LLMImageDescriptionProcessor):
    """Asks for the description of a picture once, also if it is on every slide, like a logo."""

    def __init__(self, config=None):
        super().__init__(config)
        self._copies = {}  # Block id of a described picture -> the other blocks with it

    def block_prompts(self, document):
        first = []  # (picture, prompt)
        for prompt in super().block_prompts(document):
            picture = without_margin(prompt["image"])
            for other, other_prompt in first:
                if is_same_picture(other, picture):
                    self._copies[other_prompt["block"].id].append(prompt["block"])
                    break
            else:
                first.append((picture, prompt))
                self._copies[prompt["block"].id] = []
        return [prompt for _, prompt in first]

    def rewrite_block(self, response, prompt_data, document):
        super().rewrite_block(response, prompt_data, document)
        block = prompt_data["block"]
        for copy in self._copies.get(block.id, []):
            copy.description = block.description


def _symbols(html: str) -> list[str]:
    """What an equation says, without how it is written: its letters, numbers and signs."""
    html = re.sub(r"</?\w+[^>]*>", "", html)
    html = re.sub(r"\\[dt]frac\b", r"\\frac", html)
    layout = r"\\(?:left|right|displaystyle|quad|qquad|[,;:! ])(?![a-zA-Z])|[\s{}&$]|\\\\"
    return re.findall(r"\\[a-zA-Z]+|\S", re.sub(layout, " ", html))


def lost_a_part(old: str, new: str) -> bool:
    """Whether the new equation is the old one with something left out, like "w" for "w/2"."""
    before, after = _symbols(old), _symbols(new)
    rest = iter(before)
    return len(after) < len(before) and all(symbol in rest for symbol in after)


class EquationProcessor(LLMEquationProcessor):
    """Keeps the OCR model's equation if Gemini's correction only leaves out a part of it."""

    def rewrite_block(self, response, prompt_data, document):
        old = prompt_data["block"].html
        new = (response or {}).get("corrected_equation") or ""
        unchanged = "no corrections needed" in new.lower()
        if old and new and not unchanged and lost_a_part(old, new):
            print("[processors] Gemini left out a part of an equation, so the original stays")
            return
        super().rewrite_block(response, prompt_data, document)
