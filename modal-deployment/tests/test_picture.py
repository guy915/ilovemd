"""Pictures as input. Turning one into a PDF needs Pillow and PDFium, which CI doesn't install."""

import io

import pytest


@pytest.fixture
def picture(conversion):
    from marker_backend import picture

    return picture


@pytest.mark.parametrize(
    "content, expected",
    [
        (b"\x89PNG\r\n\x1a\n...", True),
        (b"\xff\xd8\xff\xe0...", True),
        (b"RIFF\x00\x00\x00\x00WEBPVP8 ", True),
        (b"RIFF\x00\x00\x00\x00WAVEfmt ", False),
        (b"%PDF-1.7", False),
        (b"", False),
    ],
)
def test_is_picture(picture, content, expected):
    assert picture.is_picture(content) is expected


def encode(image, fmt, **options) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format=fmt, **options)
    return buffer.getvalue()


def render(pdf_bytes):
    pdfium = pytest.importorskip("pypdfium2")
    document = pdfium.PdfDocument(pdf_bytes)
    assert len(document) == 1
    return document[0].render(scale=192 / 72).to_pil()


@pytest.mark.parametrize("fmt", ["PNG", "JPEG", "WEBP"])
def test_keeps_the_pixels(picture, fmt):
    Image = pytest.importorskip("PIL.Image")
    page = render(picture.picture_to_pdf(encode(Image.new("RGB", (600, 400), "red"), fmt)))
    assert page.size == (600, 400)
    assert page.getpixel((300, 200))[0] > 240


def test_shrinks_a_large_photo_and_turns_it_upright(picture):
    Image = pytest.importorskip("PIL.Image")
    exif = Image.Exif()
    exif[0x0112] = 6  # Rotated by 90 degrees
    photo = encode(Image.new("RGB", (4000, 3000), "white"), "JPEG", exif=exif)
    page = render(picture.picture_to_pdf(photo))
    assert page.width < page.height
    assert abs(page.height - picture.MAX_SIDE) <= 1


def test_transparent_background_becomes_white(picture):
    Image = pytest.importorskip("PIL.Image")
    page = render(picture.picture_to_pdf(encode(Image.new("RGBA", (50, 50), (0, 0, 0, 0)), "PNG")))
    assert page.getpixel((25, 25)) == (255, 255, 255)


@pytest.mark.parametrize("content", [b"\x89PNG\r\n\x1a\nnonsense", None])
def test_damaged_picture(picture, content):
    Image = pytest.importorskip("PIL.Image")
    content = content or encode(Image.effect_noise((300, 300), 50), "PNG")[:5000]
    with pytest.raises(picture.PdfError, match="damaged"):
        picture.picture_to_pdf(content)


def test_ignores_the_page_range(conversion, monkeypatch):
    """The range is for the PDFs of the same batch."""
    seen = []

    def read_pdf(path, page_range):
        with open(path, "rb") as file:
            seen.append((file.read(), page_range))
        raise conversion.PdfError("stop")

    monkeypatch.setattr(conversion, "picture_to_pdf", lambda content: b"%PDF")
    monkeypatch.setattr(conversion, "read_pdf", read_pdf)
    conversion.convert(b"\xff\xd8\xff", None, page_range="3-4")
    assert seen == [(b"%PDF", None)]
