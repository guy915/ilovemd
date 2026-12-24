"""encode_images and the PDF lock."""

import base64
import contextlib
import threading

import pytest


class FakeImage:
    def __init__(self, mode="RGB", fail=False):
        self.mode = mode
        self.fail = fail
        self.converted_to = None
        self.formats = []

    def convert(self, mode):
        self.converted_to = FakeImage(mode)
        return self.converted_to

    def save(self, buffer, format):
        if self.fail:
            raise OSError("cannot save")
        self.formats.append(format)
        buffer.write(f"{format}:{self.mode}".encode())


def b64(text):
    return base64.b64encode(text.encode()).decode()


@pytest.mark.parametrize("images", [None, {}])
def test_encode_no_images(conversion, images):
    assert conversion.encode_images(images) == {}


def test_encode_images_formats(conversion):
    png = FakeImage("RGBA")
    grey = FakeImage("L")
    rgba_jpeg = FakeImage("RGBA")
    encoded = conversion.encode_images(
        {"a.PNG": png, "b.jpg": grey, "c.jpeg": rgba_jpeg, "noext": FakeImage("P")}
    )
    assert encoded == {
        "a.PNG": b64("PNG:RGBA"),
        "b.jpg": b64("JPEG:L"),
        "c.jpeg": b64("JPEG:RGB"),
        "noext": b64("JPEG:RGB"),
    }
    assert png.converted_to is None and grey.converted_to is None
    assert rgba_jpeg.converted_to.formats == ["JPEG"]


def test_encode_images_skips_failures(conversion):
    encoded = conversion.encode_images({"bad.png": FakeImage(fail=True), "ok.png": FakeImage()})
    assert encoded == {"ok.png": b64("PNG:RGB")}


def test_pdfs_are_read_one_at_a_time(conversion):
    reading = []
    most = []

    class Document:
        def get_page(self, index):
            return f"page {index}"

    class PdfProvider:
        @contextlib.contextmanager
        def get_doc(self):
            reading.append(self)
            most.append(len(reading))
            yield Document()
            reading.remove(self)

    def read():
        with PdfProvider().get_doc() as doc:
            assert doc.get_page(2) == "page 2"
            threading.Event().wait(0.01)

    conversion.read_pdfs_one_at_a_time(PdfProvider)
    threads = [threading.Thread(target=read) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert most == [1, 1, 1, 1]
