"""RemoteModel: pages are read by calls to another container. Needs the packages of
requirements.txt, so CI skips this."""

import importlib
import io
import threading
import time
from types import SimpleNamespace

import pytest

pytest.importorskip("surya")


class Call:
    def __init__(self, answer):
        self.answer = answer
        self.cancelled = threading.Event()

    def get(self):
        if self.answer is None:  # Not read before it is cancelled
            assert self.cancelled.wait(10)
            raise RuntimeError("cancelled")
        if isinstance(self.answer, Exception):
            raise self.answer
        return {"text": self.answer, "tokens": 1, "finish_reason": "stop"}

    def cancel(self):
        self.cancelled.set()


@pytest.fixture
def make_model(conversion, monkeypatch):
    ocr = importlib.import_module("marker_backend.ocr")
    reader = importlib.import_module("marker_backend.reader")
    from surya.inference.backends import openai_client

    monkeypatch.setattr(openai_client.time, "sleep", lambda seconds: None)
    models = []

    def make(answer):
        """`answer` gets the number of the request, and returns a text, an error or None."""
        model = ocr.RemoteModel(None)
        model.requests, model.calls = [], []

        def spawn(request, pictures, key):
            reader.add_picture(request, pictures.get(key))
            model.requests.append(request)
            model.calls.append(Call(answer(len(model.requests))))
            return model.calls[-1]

        model._ask = SimpleNamespace(spawn=spawn)
        models.append(model)
        return model.__enter__()

    yield make
    for model in models:
        model._executor.shutdown(wait=False)


@pytest.fixture
def pages():
    from PIL import Image
    from surya.inference.schema import BatchInputItem

    return [
        BatchInputItem(Image.new("RGB", (56, 56)), "high_accuracy_bbox", metadata={"page": page})
        for page in range(3)
    ]


def test_pages_are_read(make_model, pages):
    model = make_model(lambda number: "<div>text</div>")
    answers = model.generate(pages)
    assert [answer.raw for answer in answers] == ["<div>text</div>"] * 3
    assert [answer.metadata["page"] for answer in answers] == [0, 1, 2]
    image = model.requests[0]["messages"][0]["content"][0]
    assert image["type"] == "image_url"
    assert image["image_url"]["url"].startswith("data:image/tiff;base64,SUkq")
    assert model.generate([]) == []


def test_picture_is_sent_without_loss(conversion):
    from PIL import Image

    ocr = importlib.import_module("marker_backend.ocr")
    noise = Image.effect_noise((1600, 1600), 90).convert("RGB")
    for image, expected in ((Image.new("RGB", (900, 900), "white"), "tiff"), (noise, "png")):
        kind, data = ocr.encode_picture(image)
        assert kind == f"image/{expected}"
        assert Image.open(io.BytesIO(data)).convert("RGB").tobytes() == image.tobytes()


def test_pages_are_read_while_the_others_are_prepared(conversion, monkeypatch, tmp_path):
    """Through Marker, so that a new version of it that works in another way is noticed."""
    from marker.providers.pdf import PdfProvider
    from PIL import Image

    page = '<div data-bbox="0 0 900 900" data-label="Text"><p>{}</p></div>'
    texts = ["One little apple", "Two big trees", "Three old houses"]
    requests, read_before = [], []

    def spawn(request, pictures, key):
        requests.append(request)
        return Call(page.format(texts[len(requests) - 1]))

    render = PdfProvider._render_image

    def render_and_look(pdf, index, dpi, flatten):
        if dpi == 192 and index == 1:
            while not requests:  # The first page is sent before the second is prepared
                time.sleep(0.001)
            read_before.append(index)
        return render(pdf, index, dpi, flatten)

    monkeypatch.setattr(PdfProvider, "_render_image", staticmethod(render_and_look))

    # Surya leaves out what is on empty paper, so there must be something on it
    pictures = [Image.effect_noise((300, 400), 90 + number) for number in range(3)]
    pictures[0].save(tmp_path / "three.pdf", save_all=True, append_images=pictures[1:])
    pdf = (tmp_path / "three.pdf").read_bytes()
    result = conversion.convert(pdf, SimpleNamespace(spawn=spawn))
    assert all(text in result["markdown"] for text in texts), result
    assert read_before == [1]
    # Each page once: Marker got the answers of the pages that were already read
    assert len(requests) == 3


def test_failed_page_is_read_again(make_model, pages):
    model = make_model(lambda number: RuntimeError("busy") if number == 1 else "text")
    assert not any(answer.error for answer in model.generate(pages))
    assert len(model.requests) == 4


def test_no_answers_raise(make_model, pages, conversion):
    with pytest.raises(conversion.OcrError):
        make_model(lambda number: RuntimeError("gone")).generate(pages)


def test_cancelled_conversion_takes_its_pages_back(make_model, pages, monkeypatch):
    model = make_model(lambda number: None)

    class Cancelled(BaseException):
        pass

    def result(timeout=None):
        while len(model.calls) < 3:
            time.sleep(0.001)
        raise Cancelled

    submit = model._executor.submit

    def submit_and_cancel(*args):
        future = submit(*args)
        future.result = result
        return future

    monkeypatch.setattr(model._executor, "submit", submit_and_cancel)
    with pytest.raises(Cancelled):
        model.generate(pages)
    model.__exit__(None, None, None)
    assert all(call.cancelled.is_set() for call in model.calls)
    time.sleep(0.2)
    # Surya doesn't send them again
    assert len(model.requests) == 3


def test_blank_regions_are_found_like_surya_does(conversion):
    import surya.recognition
    from PIL import Image, ImageDraw
    from surya.common.blank import is_blank_region

    ours = importlib.import_module("marker_backend.ocr").is_blank_region
    assert surya.recognition.is_blank_region is ours

    def region(background, marks=(), mode="RGB"):
        image = Image.new("RGB", (100, 100), background)
        for size, colour in marks:
            ImageDraw.Draw(image).rectangle((0, 0, size - 1, 9), fill=colour)
        return image.convert(mode)

    regions = {
        "white": (region("white"), True),
        "less than 1% is dark": (region("white", [(9, "black")]), True),
        "more than 1% is dark": (region("white", [(11, "black")]), False),
        "one colour": (region((200, 50, 50)), True),
        "text on a colour": (region((200, 50, 50), [(50, "white")]), False),
        "yellow and cyan": (region("yellow", [(50, "cyan")]), False),
        # In each channel less than 1% is not white, but together more
        "coloured marks": (region("white", [(12, (255, 0, 255)), (6, (0, 255, 255))]), False),
        "grey picture": (region("white", mode="L"), True),
        "empty": (Image.new("RGB", (0, 5)), False),
    }
    for name, (image, blank) in regions.items():
        assert ours(image) == is_blank_region(image) == blank, name


def test_pages_that_are_not_complete_are_noted(make_model):
    from PIL import Image, ImageOps
    from surya.inference.util import scale_to_fit
    from surya.recognition import RecognitionPredictor

    # Has something on it, unlike a blank page
    images = [ImageOps.expand(Image.new("RGB", (80, 80), "black"), 60, "white") for _ in range(3)]
    page = '<div data-bbox="0 0 900 900" data-label="Text"><p>Hello world</p></div>'

    failing = set()

    def convert(answer):
        model = make_model(answer)
        spawn = model._ask.spawn

        def spawn_for_page(request, pictures, key):
            if pictures.get(key) in failing:
                return Call(RuntimeError("busy"))
            return spawn(request, pictures, key)

        model._ask = SimpleNamespace(spawn=spawn_for_page)
        RecognitionPredictor(model)(images=images, full_page=True)
        return model.incomplete_pages

    assert convert(lambda number: page) == []
    images[1] = ImageOps.expand(Image.new("RGB", (90, 80), "black"), 60, "white")
    ocr = importlib.import_module("marker_backend.ocr")
    failing.add(ocr.encode_picture(scale_to_fit(images[1]))[1])
    assert convert(lambda number: page) == [1]
