"""Starts the GPUs of the deployed converter, so that Modal saves their memory, and converts
tests/test.pdf. Without this, the first visitors after a deploy wait minutes for a GPU."""

import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import modal

APP = "marker-pdf-converter"
READERS = ("PageReader", "SparePageReader")
# Modal has 2 or 3 types of machines with the same GPU, and each needs its own snapshot. We can't
# choose the type, so start until a few starts in a row had one.
FAST_STARTS = 3
MAX_STARTS = 7
RUNNING_SECONDS = 2  # Faster than any start: the GPU was still busy with a visitor's PDF
FAST_SECONDS = 60  # With a snapshot it takes about 10 seconds, without one over 2 minutes
PAUSE = 45  # Seconds, so that the GPU of the last start is gone


def save_memory(name: str) -> bool:
    """Whether the last starts of this reader were fast."""
    reader = modal.Cls.from_name(APP, name)()
    fast = 0
    for number in range(MAX_STARTS):
        if number:
            time.sleep(PAUSE)
        started = time.monotonic()
        reader.prepare.remote()
        seconds = time.monotonic() - started
        print(f"{name}, start {number + 1}: {seconds:.0f} s", flush=True)
        if seconds < RUNNING_SECONDS:
            continue
        fast = fast + 1 if seconds < FAST_SECONDS else 0
        if fast == FAST_STARTS:
            return True
    return False


with ThreadPoolExecutor() as executor:
    ready = dict(zip(READERS, executor.map(save_memory, READERS)))
for name, is_ready in ready.items():
    if not is_ready:
        print(f"{name}: not enough fast starts. Run this again when nobody converts.")

pdf = Path(__file__).parent / "tests" / "test.pdf"
result = modal.Function.from_name(APP, "convert_pdf").remote(pdf_bytes=pdf.read_bytes())
if not result["success"]:
    raise SystemExit(f"The test PDF was not converted: {result['error']}")
print("The test PDF is converted")
