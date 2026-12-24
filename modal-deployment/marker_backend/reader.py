"""The OCR model, served by vLLM inside the GPU container. Uses only what vLLM's image has."""

import asyncio
import base64
import json
import subprocess
import time
import urllib.request

ADDRESS = "http://127.0.0.1:8000"
START_TIMEOUT_SECONDS = 600
# A page of dense text takes about 20 seconds when the GPU is full
ANSWER_TIMEOUT_SECONDS = 600


def add_picture(request: dict, picture: bytes) -> None:
    """Put the picture in the request, where its type (like "image/png") is now."""
    content = request["messages"][0]["content"][0]
    url = f"data:{content['image_url']};base64,{base64.b64encode(picture).decode()}"
    content["image_url"] = {"url": url}


class ModelServer:
    def __init__(self, command: list[str]):
        self.command = command
        self.process: subprocess.Popen | None = None
        self.session = None

    def start(self) -> None:
        """Start the server and wait until it answers."""
        started = time.monotonic()
        self.process = subprocess.Popen(self.command)
        while not self._is_up():
            if self.process.poll() is not None:
                raise RuntimeError(f"The model server stopped with code {self.process.returncode}")
            if time.monotonic() - started > START_TIMEOUT_SECONDS:
                raise RuntimeError("The model server did not start in time")
            time.sleep(0.5)
        print(f"[reader] Model server ready in {time.monotonic() - started:.0f} s")

    def warm_up(self, model: str) -> None:
        """Read a small picture, for the work that the server does only with its first request."""
        import io

        from PIL import Image, ImageDraw

        picture = Image.new("RGB", (1200, 800), "white")
        ImageDraw.Draw(picture).text((100, 100), "Warm-up", fill="black", font_size=60)
        buffer = io.BytesIO()
        picture.save(buffer, "PNG")
        text = {"type": "text", "text": "OCR this image to HTML."}
        messages = [{"role": "user", "content": [{"type": "image_url", "image_url": "image/png"}, text]}]
        request = {"model": model, "messages": messages, "max_tokens": 200}
        add_picture(request, buffer.getvalue())
        self.post("/v1/chat/completions", request)

    def _is_up(self) -> bool:
        try:
            with urllib.request.urlopen(f"{ADDRESS}/health", timeout=5):
                return True
        except OSError:
            return False

    def is_running(self) -> bool:
        return self.process is not None and self.process.poll() is None

    def post(self, path: str, body: dict | None = None) -> bytes:
        """For the steps around a memory snapshot. Pages are read with ask()."""
        request = urllib.request.Request(
            ADDRESS + path,
            data=json.dumps(body or {}).encode(),
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request, timeout=ANSWER_TIMEOUT_SECONDS) as response:
            return response.read()

    async def ask(self, request: dict) -> dict:
        """Send a chat completion request. Returns {text, tokens, finish_reason}. If the caller is
        cancelled, the connection closes and the server stops working on this request."""
        import aiohttp

        if self.session is None:
            self.session = aiohttp.ClientSession(
                timeout=aiohttp.ClientTimeout(total=ANSWER_TIMEOUT_SECONDS),
                # The server closes a connection that is idle, also at the moment when it is used
                # again, so use each one once
                connector=aiohttp.TCPConnector(limit=0, force_close=True),
            )
        async with self.session.post(f"{ADDRESS}/v1/chat/completions", json=request) as response:
            answer = await response.json(content_type=None)
            if response.status != 200:
                raise RuntimeError(f"The model server answered {response.status}: {answer}"[:500])
        choice = answer["choices"][0]
        return {
            "text": choice["message"]["content"],
            "tokens": answer["usage"]["completion_tokens"],
            "finish_reason": choice["finish_reason"],
        }

    async def wait_for_exit(self, seconds: float = 2) -> bool:
        """Whether the server is gone. It closes its connections a moment before it exits."""
        deadline = time.monotonic() + seconds
        while self.is_running() and time.monotonic() < deadline:
            await asyncio.sleep(0.1)
        return not self.is_running()
