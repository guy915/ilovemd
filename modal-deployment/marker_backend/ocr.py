"""Surya's model, as Marker uses it, but in other containers: the GPU ones. Each page is a call of
its own, so a long PDF is spread over the GPUs, and PDFs that are converted at the same time share
them. Imports Surya, so only for the converter container."""

import io
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import modal
import surya.recognition
from marker.builders.document import DocumentBuilder
from PIL import Image, ImageChops
from surya.common import blank
from surya.inference.backends import openai_client
from surya.inference.prompts import PROMPT_TYPE_HIGH_ACCURACY_BBOX
from surya.inference.schema import BatchInputItem
from surya.settings import settings

from .conversion import OcrError

# More than one GPU reads at a time, so that a long PDF starts the second one
MAX_PAGES_AT_ONCE = 128
# A larger picture is sent as PNG, so that the GPU container doesn't wait for the network
MAX_TIFF_BYTES = 3_000_000


def is_blank_region(image: Image.Image) -> bool:
    """The same answer as Surya's function of this name, which took half of the time that a
    conversion needs after the pages are read: mostly near white, or one colour."""
    if image.mode != "RGB":
        image = image.convert("RGB")
    pixels = image.width * image.height
    if not pixels:
        return False

    def white_enough(histogram: list[int]) -> bool:
        return sum(histogram[blank.BLANK_WHITE_THRESHOLD :]) / pixels > blank.BLANK_PIXEL_FRACTION

    counts = image.histogram()
    channels = [counts[start : start + 256] for start in (0, 256, 512)]
    # Each channel can be white enough without the pixels being so, but not the other way around
    if all(map(white_enough, channels)):
        red, green, blue = image.split()
        if white_enough(ImageChops.darker(ImageChops.darker(red, green), blue).histogram()):
            return True

    def deviation(histogram: list[int]) -> float:
        mean = sum(value * count for value, count in enumerate(histogram)) / pixels
        squares = sum(value * value * count for value, count in enumerate(histogram)) / pixels
        return max(squares - mean * mean, 0) ** 0.5

    return max(map(deviation, channels)) < blank.UNIFORM_COLOR_STD


surya.recognition.is_blank_region = is_blank_region

_full_page_ocr = surya.recognition.RecognitionPredictor._full_page_ocr


def _full_page_ocr_with_notes(self, images: list, *args, **kwargs) -> list:
    """Marker leaves out what the model couldn't read, and only logs it, so tell the model."""
    results = _full_page_ocr(self, images, *args, **kwargs)
    if isinstance(self.manager, RemoteModel):
        self.manager.incomplete_pages = [
            number
            for number, page in enumerate(results)
            if any(block.error for block in page.blocks)
            # Without a failed request, there is just nothing on it that the model knows
            or (self.manager.failed and not page.blocks and not is_blank_region(images[number]))
        ]
    return results


surya.recognition.RecognitionPredictor._full_page_ocr = _full_page_ocr_with_notes


def encode_picture(image: Image.Image) -> tuple[str, bytes]:
    """Its type and its bytes, without loss. TIFF with PackBits is 10 times faster to write than PNG
    and 3 times faster to read, but only small if the page is mostly empty paper, as most are."""
    buffer = io.BytesIO()
    image.save(buffer, "TIFF", compression="packbits")
    if buffer.tell() <= MAX_TIFF_BYTES:
        return "image/tiff", buffer.getvalue()
    buffer = io.BytesIO()
    image.save(buffer, "PNG", compress_level=1)
    return "image/png", buffer.getvalue()


def _build_messages(image: Image.Image, prompt: str) -> list[dict]:
    """Surya's function writes the picture into the text of the request. We send it separately."""
    content = [{"type": "image_url", "image_url": image}, {"type": "text", "text": prompt}]
    return [{"role": "user", "content": content}]


openai_client._build_messages = _build_messages

_build = DocumentBuilder.__call__
_build_document = DocumentBuilder.build_document


def _build_while_reading(self, provider, layout_builder, line_builder, ocr_builder):
    """Marker makes the pictures of all pages before it reads the first one, which takes 17 seconds
    with 300 pages. Send each page to the GPU as soon as its picture is ready."""
    model = ocr_builder.recognition_model.manager
    if isinstance(model, RemoteModel):
        self.page_pictures = []
        with provider.get_doc() as pdf:
            for page in provider.page_range:
                picture = provider._render_image(
                    pdf, page, self.highres_image_dpi, provider.flatten_pdf
                )
                self.page_pictures.append(picture)
                model.start_reading(picture)
    return _build(self, provider, layout_builder, line_builder, ocr_builder)


def _build_document_with_pictures(self, provider):
    document = _build_document(self, provider)
    # Marker makes only the pictures that are missing
    for page, picture in zip(document.pages, getattr(self, "page_pictures", ())):
        page.highres_image = picture
    return document


DocumentBuilder.__call__ = _build_while_reading
DocumentBuilder.build_document = _build_document_with_pictures


class Cancelled(BaseException):
    """The conversion was cancelled. Not an Exception, because Surya sends a request again after one."""


class RemoteModel:
    """Stands in for SuryaInferenceManager. `ask` is a Modal function that answers one request.
    Use it as a context manager: at the end, it takes back the pages that are not read yet."""

    def __init__(self, ask):
        self._ask = ask
        self._dict = modal.Dict.ephemeral()
        self._pictures = None
        self._executor = ThreadPoolExecutor(MAX_PAGES_AT_ONCE)
        self._started = {}  # id of a picture -> the picture and its answer, before Surya asks for it
        self._calls = set()
        self._lock = threading.Lock()
        self._cancelled = False
        self._answered = False
        self.failed = False  # Whether a request got no answer, also after repeating it
        self.incomplete_pages: list[int] = []  # Counted from the first converted page
        # The part of the OpenAI client that Surya uses
        completions = SimpleNamespace(create=self._create)
        self._client = SimpleNamespace(chat=SimpleNamespace(completions=completions))

    def __enter__(self):
        self._pictures = self._dict.__enter__()
        return self

    def __exit__(self, *exc_info):
        try:
            self._cancel()
            # Without waiting: when there is no GPU yet, a cancelled page takes long to end, and
            # Modal stops a container that isn't done 30 seconds after it is cancelled
            self._executor.shutdown(wait=False, cancel_futures=True)
        finally:
            self._dict.__exit__(*exc_info)

    def capacity(self) -> int:
        return MAX_PAGES_AT_ONCE

    def start_reading(self, picture: Image.Image) -> None:
        """Read this page now. Surya asks for it later, with the same picture."""
        page = BatchInputItem(
            image=picture,
            prompt_type=PROMPT_TYPE_HIGH_ACCURACY_BBOX,
            max_tokens=settings.SURYA_MAX_TOKENS_FULL_PAGE,
        )
        self._started[id(picture)] = picture, self._executor.submit(self._read, page)

    def generate(self, batch: list) -> list:
        """Read these images. Surya makes the requests, and repeats one that failed or that gave
        the same words over and over."""
        # In threads, because a cancelled conversion gets its exception in the main thread, which
        # would then wait for all pages
        reading = []
        for item in batch:
            started = None
            if item.prompt_type == PROMPT_TYPE_HIGH_ACCURACY_BBOX:
                _, started = self._started.pop(id(item.image), (None, None))
            reading.append(started or self._executor.submit(self._read, item))
        answers = []
        for item, future in zip(batch, reading):
            answer = future.result()
            answer.metadata = item.metadata
            answers.append(answer)
        self.failed = self.failed or any(answer.error for answer in answers)
        self._answered = self._answered or not all(answer.error for answer in answers)
        # Without this, an empty document would be a success. One page that can't be read, which
        # Surya sends again in a batch of its own, must not stop the others.
        if answers and not self._answered:
            raise OcrError("The OCR model stopped responding. Please try again.")
        return answers

    def _read(self, item: BatchInputItem):
        (answer,) = openai_client.chat_completions_batch(
            [item],
            client=self._client,
            model_name=settings.SURYA_MODEL_CHECKPOINT,
            request_logprobs_default=False,  # Marker doesn't use them in our mode
        )
        return answer

    def _create(self, *, timeout=None, extra_body=None, **request):
        if self._cancelled:
            raise Cancelled
        # A GPU container receives its calls one after the other, each with everything in it. With the
        # pictures in the calls, one far away got only one page per second. It fetches these itself,
        # many at the same time.
        content = request["messages"][0]["content"][0]
        content["image_url"], picture = encode_picture(content["image_url"])
        key = uuid.uuid4().hex
        self._pictures.put(key, picture)
        call = self._ask.spawn({**request, **(extra_body or {})}, self._pictures, key)
        with self._lock:
            self._calls.add(call)
        try:
            # Cancelled just now, so _cancel may have missed this call
            if self._cancelled:
                call.cancel()
                raise Cancelled
            answer = call.get()
        except Exception:
            if self._cancelled:
                raise Cancelled from None
            raise
        finally:
            with self._lock:
                self._calls.discard(call)
        choice = SimpleNamespace(
            message=SimpleNamespace(content=answer["text"]), finish_reason=answer["finish_reason"]
        )
        usage = SimpleNamespace(completion_tokens=answer["tokens"])
        return SimpleNamespace(choices=[choice], usage=usage)

    def _cancel(self) -> None:
        """Take back the pages that are not read yet."""
        self._cancelled = True
        with self._lock:
            calls = list(self._calls)
        with ThreadPoolExecutor(16) as executor:
            for call in calls:
                executor.submit(call.cancel)
