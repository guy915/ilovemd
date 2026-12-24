"""
Marker PDF Converter: PDF to Markdown on Modal.com serverless GPUs.

Only the Modal wiring is here; the code is in marker_backend/. It is imported inside the
functions so that deploying needs nothing installed but `modal`.
"""

from pathlib import Path

import modal

app = modal.App("marker-pdf-converter")

PYTHON_VERSION = "3.14"
# Marker reads each page with the Surya model, which vLLM runs on the GPU
VLLM_IMAGE = "vllm/vllm-openai:v0.35.0"
# From 5.18, transformers breaks Surya's tokenizer: accented letters are lost
TRANSFORMERS_VERSION = "5.17.0"
SURYA_REPO = "datalab-to/surya-ocr-2.5"
SURYA_REVISION = "4b3f4752bd4d40680afdf756f8fced3b3b55e714"
# Pages that one GPU reads at the same time. With 32, an A10 is 10% slower. 96 is not faster.
PAGES_PER_GPU = 64
VLLM_COMMAND = [
    *("vllm", "serve", "/models/surya", "--served-model-name", SURYA_REPO),
    *("--host", "127.0.0.1", "--port", "8000"),
    *("--dtype", "bfloat16", "--max-model-len", "24576"),
    *("--max-num-seqs", str(PAGES_PER_GPU), "--max-num-batched-tokens", "8192"),
    *("--gpu-memory-utilization", "0.88"),
    # The image sizes that Surya was trained with
    *("--mm-processor-kwargs", '{"min_pixels": 3136, "max_pixels": 6291456}'),
    # These two make it 15% faster, with the same score on Surya's own benchmark. Pages have
    # nothing in common to cache.
    *("--mamba-ssm-cache-dtype", "float16", "--no-enable-prefix-caching"),
    # Prepare the pictures of several pages at the same time. With one, the GPU waits for them. The
    # cache doesn't allow more than one, and would only help if a page came back.
    *("--renderer-num-workers", "4", "--mm-processor-cache-gb", "0"),
    # To leave the empty cache out of the memory snapshot
    "--enable-sleep-mode",
    "--disable-uvicorn-access-log",
]
HERE = Path(__file__).parent

reader_image = (
    modal.Image.from_registry(
        VLLM_IMAGE,
        # Modal looks for "python", and this image has only "python3"
        setup_dockerfile_commands=["RUN ln -s $(which python3) /usr/local/bin/python"],
    )
    # The original one starts vLLM instead of Modal
    .entrypoint([])
    .run_commands(f"uv pip install --system transformers=={TRANSFORMERS_VERSION}")
    # Part of the image, so a cold start doesn't download the model
    .run_commands(
        f"hf download {SURYA_REPO} --revision {SURYA_REVISION} --local-dir /models/surya"
    )
    .env(
        {
            "HF_HUB_OFFLINE": "1",
            # Turns on the sleep and wake-up requests
            "VLLM_SERVER_DEV_MODE": "1",
            # More threads can make a memory snapshot fail (Modal's documentation)
            "TORCHINDUCTOR_COMPILE_THREADS": "1",
            # For more than one GPU. After a snapshot, its connection is gone, and it wrote errors
            # to the log every second.
            "TORCH_NCCL_ENABLE_MONITORING": "0",
            "TORCH_NCCL_DUMP_ON_TIMEOUT": "0",
        }
    )
    .add_local_python_source("marker_backend")
)
converter_image = (
    modal.Image.debian_slim(python_version=PYTHON_VERSION)
    .pip_install_from_requirements(str(HERE / "requirements.txt"))
    .add_local_python_source("marker_backend")
)
web_image = (
    modal.Image.debian_slim(python_version=PYTHON_VERSION)
    .pip_install_from_requirements(str(HERE / "requirements-web.txt"))
    .add_local_python_source("marker_backend")
)

# The secret the access tokens are signed with (see marker_backend/access.py). Create it
# once, with the same value as MODAL_TOKEN_SECRET on Vercel:
#   modal secret create ilovemd-modal-token MODAL_TOKEN_SECRET=<random string>
token_secret = modal.Secret.from_name("ilovemd-modal-token")
rate_limits = modal.Dict.from_name("ilovemd-rate-limits", create_if_missing=True)

# Where Modal keeps calls, their data and Dicts. From another region, each of these steps takes 3 to
# 8 times as long. Not for the GPUs: they are most of the cost, and a fixed region costs more.
REGION = "us-east"

_gpu_clocks = {}


def gpu_clock():
    """This container's one GpuClock (see marker_backend/access.py)."""
    from marker_backend.access import GpuClock

    # setdefault, because the first conversions can arrive at the same moment
    return _gpu_clocks.setdefault("gpu", GpuClock(rate_limits))


READER_OPTIONS = {
    "image": reader_image,
    # Preparing the pages for the GPU takes this much. With less, the GPU waits.
    "cpu": 4,
    "timeout": 900,
    # Starting vLLM takes minutes, but only once per version and type of machine: other containers
    # start from a snapshot of its memory
    "enable_memory_snapshot": True,
    "experimental_options": {"enable_gpu_snapshot": True},
    "startup_timeout": 900,
    # Idle time is billed like work. It costs about as much as starting again.
    "scaledown_window": 20,
}


class Reader:
    @modal.enter(snap=True)
    def start(self):
        from marker_backend.reader import ModelServer

        self.server = ModelServer(VLLM_COMMAND)
        self.server.start()
        self.server.warm_up(SURYA_REPO)
        self.server.post("/sleep?level=1")

    @modal.enter(snap=False)
    def wake_up(self):
        self.server.post("/wake_up")

    @modal.method()
    async def ask(self, request: dict, pictures: modal.Dict, key: str) -> dict:
        """Answer one request to the model: usually, to read a page. The picture is in the Dict
        under this key. See marker_backend/ocr.py."""
        from marker_backend.reader import add_picture

        add_picture(request, await pictures.get.aio(key))
        async with gpu_clock():
            try:
                return await self.server.ask(request)
            except Exception:
                if await self.server.wait_for_exit():
                    import modal.experimental

                    # The request is sent again, and must not come back here
                    modal.experimental.stop_fetching_inputs()
                raise

    @modal.method()
    async def prepare(self):
        """Does nothing, but starts a GPU if there is none, and returns when it is ready."""


# Two classes and not one with both types: then Modal chooses the type, and a visitor waited minutes
# for the one without a snapshot, while the other had one. convert_pdf uses the first that is ready.
# Another GPU of a type starts when there are more pages than the others can read at the same time.
# max_containers is the hard cap. Each extra GPU is also paid for its start and for its idle time.
@app.cls(gpu="L40S", max_containers=4, **READER_OPTIONS)  # $1.99 per hour, and twice as fast as an A10
@modal.concurrent(max_inputs=PAGES_PER_GPU)
class PageReader(Reader):
    pass


@app.cls(gpu="A10", max_containers=2, **READER_OPTIONS)  # $0.99 per hour
@modal.concurrent(max_inputs=PAGES_PER_GPU)
class SparePageReader(Reader):
    pass


with converter_image.imports():
    # Here, so that it is in the memory snapshot
    from marker_backend.conversion import prepare_marker

    prepare_marker()


@app.function(
    image=converter_image,
    region=REGION,
    # Makes the pictures faster than four GPUs read them
    cpu=4,
    memory=2048,
    timeout=7200,  # Safe buffer for very large or complex academic PDFs
    enable_memory_snapshot=True,
    scaledown_window=60,
    # One PDF each: they are cheap, and a crash or a cancelled conversion doesn't stop another one
    max_containers=20,
)
def convert_pdf(pdf_bytes: bytes, **options) -> dict:
    """Convert a PDF. For the options, see convert() in marker_backend/conversion.py."""
    from marker_backend.conversion import convert
    from marker_backend.gpus import FirstReadyReader

    ask = FirstReadyReader([PageReader(), SparePageReader()])
    return convert(pdf_bytes, ask, **options)


@app.function(
    image=web_image,
    region=REGION,
    secrets=[token_secret],
    # Stay warm for 15 minutes after the last request (covers typical sessions).
    # This container has no GPU.
    scaledown_window=900,
)
# Without this, a container answers one request at a time, and each file of a batch that is
# checked or uploaded at the same moment starts another container
@modal.concurrent(max_inputs=50)
@modal.asgi_app()
def create_app():
    from marker_backend.web import build_web_app

    return build_web_app(convert_pdf, PageReader().prepare, rate_limits)


@app.local_entrypoint()
def test():
    """Convert tests/test.pdf on Modal, without deploying. Fails if the result is wrong."""
    pdf = HERE / "tests" / "test.pdf"
    result = convert_pdf.remote(pdf_bytes=pdf.read_bytes())
    print(result.get("error") or result["markdown"])
    missing = [
        text
        for text in ("# Test Document", "**bold**", "E = mc^2", "| Alpha |", "![](")
        if text not in result.get("markdown", "")
    ]
    if missing or not result.get("images"):
        raise SystemExit(f"Test conversion failed. Missing: {missing or 'the picture'}")
