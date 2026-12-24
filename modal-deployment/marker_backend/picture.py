"""Pictures of documents (photos, scans, screenshots), turned into a one-page PDF for Marker."""

import io

from .pdf import PdfError

PICTURE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp")
PICTURE_FORMATS = ("PNG", "JPEG", "WEBP")
# Marker reads pages at this resolution, so a picture keeps its own pixels
PAGE_DPI = 192
# About an A4 page at PAGE_DPI. The OCR model gains nothing from the rest of a large photo.
MAX_SIDE = 2300


def is_picture(content: bytes) -> bool:
    """Whether the file is a PNG, JPEG or WebP, whatever its name says."""
    return content.startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff")) or (
        content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    )


def picture_to_pdf(content: bytes) -> bytes:
    from PIL import Image, ImageOps

    try:
        with Image.open(io.BytesIO(content), formats=PICTURE_FORMATS) as picture:
            # Much less memory for a large JPEG
            picture.draft("RGB", (MAX_SIDE, MAX_SIDE))
            picture.thumbnail((MAX_SIDE, MAX_SIDE))
            # Phones store the rotation of a photo next to its pixels
            upright = ImageOps.exif_transpose(picture).convert("RGBA")
    except Image.DecompressionBombError as e:
        raise PdfError("This picture is too large. Make it smaller and try again.") from e
    except (OSError, SyntaxError, ValueError) as e:
        raise PdfError("This picture is damaged and can't be read.") from e

    # Text on a transparent background would turn black on black
    page = Image.new("RGB", upright.size, "white")
    page.paste(upright, mask=upright.getchannel("A"))
    pdf = io.BytesIO()
    page.save(pdf, format="PDF", resolution=PAGE_DPI, quality=95)
    return pdf.getvalue()
