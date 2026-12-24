"""Our versions of Marker's Gemini steps. Needs the packages of requirements.txt, so CI skips
this."""

import importlib
from types import SimpleNamespace

import pytest

pytest.importorskip("marker")
from PIL import Image, ImageDraw  # noqa: E402


@pytest.fixture
def processors(modal_app):
    return importlib.import_module("marker_backend.processors")


@pytest.mark.parametrize(
    "old, new, lost",
    [
        ("<math>w/2</math>", "<math>w</math>", True),
        (r"<math>\frac{w}{2}</math>", "<math>w</math>", True),
        (r"<math>\dfrac{a}{b}</math>", r'<math display="block">\frac{a}{b}</math>', False),
        (r"<math>\left(a+b\right)^2</math>", "<math>(a + b)^{2}</math>", False),
        ("<math>a+c</math>", "<math>a-c</math>", False),
        ("<math>w</math>", "<math>w/2</math>", False),
    ],
)
def test_lost_a_part(processors, old, new, lost):
    assert processors.lost_a_part(old, new) is lost


def test_equation_that_lost_a_part_is_not_used(processors):
    block = SimpleNamespace(html="<math>w/2</math>", update_metadata=lambda **_: None)
    step = processors.EquationProcessor()
    step.rewrite_block({"corrected_equation": "<math>w</math>"}, {"block": block}, None)
    assert block.html == "<math>w/2</math>"
    step.rewrite_block({"corrected_equation": "<math>w/3</math>"}, {"block": block}, None)
    assert block.html == "<math>w/3</math>"


def picture(shift=0, text="Logo", size=(200, 80)):
    image = Image.new("RGB", size, "white")
    draw = ImageDraw.Draw(image)
    draw.ellipse((10 + shift, 10, 60 + shift, 60), fill="blue")
    draw.text((80 + shift, 20), text, fill="black", font_size=30)
    return image


def test_same_picture(processors):
    def same(a, b):
        return processors.is_same_picture(*map(processors.without_margin, (a, b)))

    # The same logo, but its box was drawn a little different
    assert same(picture(), picture(shift=2, size=(206, 84)))
    assert not same(picture(), picture(text="Loga"))
    assert not same(picture(), picture(text="A longer text"))
    empty = Image.new("RGB", (50, 50), "white")
    assert same(empty, empty)


def test_repeated_picture_is_described_once(processors, monkeypatch):
    blocks = [SimpleNamespace(id=number, description=None) for number in range(3)]
    images = [picture(), picture(text="Chart"), picture(shift=1)]
    prompts = [{"block": block, "image": image} for block, image in zip(blocks, images)]
    monkeypatch.setattr(
        processors.LLMImageDescriptionProcessor, "block_prompts", lambda self, document: prompts
    )
    step = processors.ImageDescriptionProcessor()
    asked = step.block_prompts(None)
    assert [prompt["block"].id for prompt in asked] == [0, 1]
    step.rewrite_block({"image_description": "The logo of a university"}, asked[0], None)
    assert [block.description for block in blocks] == [
        "The logo of a university",
        None,
        "The logo of a university",
    ]
