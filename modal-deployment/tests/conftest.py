"""Fixtures for the tests of modal_app.py and marker_backend/.

Everything that depends on how modal_app is laid out inside (importing it, reaching its functions)
is in this file, so that the tests themselves don't.
"""

import asyncio
import base64
import hashlib
import hmac
import importlib
import sys
import time
from pathlib import Path

import pytest
from fake_modal import build_fake_modal
from fastapi.testclient import TestClient

APP_DIR = Path(__file__).resolve().parent.parent

_real_sleep = asyncio.sleep
_real_time = time.time


class Clock:
    """Frozen time.time(), moved only by the test."""

    def __init__(self):
        self.now = float(int(_real_time()))

    def time(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


@pytest.fixture(autouse=True)
def clock(monkeypatch):
    clock = Clock()
    monkeypatch.setattr(time, "time", clock.time)
    return clock


@pytest.fixture(autouse=True)
def sleeps(monkeypatch):
    """Make asyncio.sleep instant, and record the delays that were asked for."""
    delays = []

    async def fast_sleep(delay, result=None):
        delays.append(delay)
        return await _real_sleep(0, result)

    monkeypatch.setattr(asyncio, "sleep", fast_sleep)
    return delays


@pytest.fixture
def fake_modal(monkeypatch):
    module = build_fake_modal()
    monkeypatch.setitem(sys.modules, "modal", module)
    return module


def _forget_app_modules():
    """Drop modal_app (and any modules split out of it) so module state is fresh."""
    for name, module in list(sys.modules.items()):
        file = getattr(module, "__file__", None)
        if not file:
            continue
        path = Path(file).resolve()
        if APP_DIR in path.parents and (APP_DIR / "tests") not in path.parents:
            del sys.modules[name]


@pytest.fixture
def modal_app(fake_modal, monkeypatch):
    monkeypatch.delenv("MODAL_TOKEN_SECRET", raising=False)
    monkeypatch.syspath_prepend(str(APP_DIR))
    _forget_app_modules()
    yield importlib.import_module("modal_app")
    _forget_app_modules()


@pytest.fixture
def access(modal_app):
    return importlib.import_module("marker_backend.access")


@pytest.fixture
def conversion(modal_app):
    return importlib.import_module("marker_backend.conversion")


@pytest.fixture
def web(modal_app):
    return importlib.import_module("marker_backend.web")


@pytest.fixture
def check(access, rate_limits):
    """Verify and claim a token; return the refusal message, or None if accepted."""

    def check(token):
        try:
            access.claim(access.verify_token(token, time.time()), rate_limits)
        except access.AccessDenied as e:
            return e.message
        return None

    return check


@pytest.fixture
def web_app(modal_app):
    return modal_app.create_app()


@pytest.fixture
def client(web_app):
    with TestClient(web_app) as client:
        yield client


@pytest.fixture
def spawn(modal_app):
    return modal_app.convert_pdf.spawn


@pytest.fixture
def rate_limits(fake_modal):
    return fake_modal.dicts["ilovemd-rate-limits"]


@pytest.fixture
def secret(monkeypatch, modal_app):
    value = "test-secret"
    monkeypatch.setenv("MODAL_TOKEN_SECRET", value)
    return value


@pytest.fixture
def make_token(clock, secret):
    """Sign a token the way src/server/marker/modalToken.ts does."""
    counter = [0]

    def make(expires_at=None, nonce=None, ip_hash="iphash-a", key=None):
        counter[0] += 1
        if expires_at is None:
            expires_at = int(clock.now) + 600
        nonce = nonce or f"nonce{counter[0]}"
        payload = f"{expires_at}.{nonce}.{ip_hash}"
        digest = hmac.new((key or secret).encode(), payload.encode(), hashlib.sha256).digest()
        return f"{payload}.{base64.urlsafe_b64encode(digest).rstrip(b'=').decode()}"

    return make


@pytest.fixture
def submit():
    def submit(client, filename="doc.pdf", content=b"%PDF-1.4 test", **data):
        return client.post(
            "/marker",
            files={"file": (filename, content, "application/pdf")},
            data=data,
        )

    return submit


@pytest.fixture
def wait_for():
    """Wait (in real time) for something a background task does."""

    def wait_for(predicate, timeout=2.0):
        deadline = time.monotonic() + timeout
        while not predicate():
            assert time.monotonic() < deadline, "condition not met in time"
            time.sleep(0.001)

    return wait_for
