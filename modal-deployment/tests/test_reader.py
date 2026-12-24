"""The GPU container: its model server, and what happens when that stops."""

import asyncio
import importlib
import sys
import types

import pytest


@pytest.fixture
def reader(modal_app):
    return importlib.import_module("marker_backend.reader")


def test_server_that_stops_is_reported(reader):
    server = reader.ModelServer([sys.executable, "-c", "raise SystemExit(3)"])
    server._is_up = lambda: False
    with pytest.raises(RuntimeError, match="code 3"):
        server.start()
    assert not server.is_running()


@pytest.fixture
def page_reader(modal_app, fake_modal, monkeypatch):
    """A PageReader whose server fails; `stopped` tells if it still takes requests."""
    page_reader = modal_app.PageReader()
    page_reader.stopped = False

    def stop():
        page_reader.stopped = True

    experimental = types.ModuleType("modal.experimental")
    experimental.stop_fetching_inputs = stop
    fake_modal.experimental = experimental
    monkeypatch.setitem(sys.modules, "modal.experimental", experimental)

    async def ask(request):
        raise ConnectionError

    page_reader.server = types.SimpleNamespace(ask=ask)
    return page_reader


@pytest.fixture
def ask(page_reader, fake_modal):
    def ask():
        pictures = fake_modal.Dict.from_name("pictures")
        pictures.put("page", b"PNG")
        request = {"messages": [{"content": [{"type": "image_url", "image_url": "image/png"}, {"text": "Read"}]}]}
        return asyncio.run(page_reader.ask(request, pictures, "page"))

    return ask


@pytest.mark.parametrize("gone", [True, False])
def test_container_without_a_server_takes_no_more_pages(page_reader, ask, gone):
    async def wait_for_exit():
        return gone

    page_reader.server.wait_for_exit = wait_for_exit
    with pytest.raises(ConnectionError):
        ask()
    assert page_reader.stopped is gone


def test_time_is_counted(page_reader, ask, rate_limits):
    async def answer(request):
        return {"text": request["messages"][0]["content"][0]["image_url"]["url"]}

    page_reader.server.ask = answer
    assert ask() == {"text": "data:image/png;base64,UE5H"}
    assert any(key.startswith("gpu-seconds:day") for key in rate_limits.data)
