"""Which GPU gets the pages of a PDF."""

import importlib
import threading
from types import SimpleNamespace

import pytest


@pytest.fixture
def gpus(modal_app, monkeypatch):
    gpus = importlib.import_module("marker_backend.gpus")
    monkeypatch.setattr(gpus, "SLOW_START_SECONDS", 0.05)
    return gpus


class Reader:
    """Is ready when the test says so."""

    def __init__(self, name, error=None):
        self.started, self.ready = threading.Event(), threading.Event()
        self.error = error
        self.prepare = SimpleNamespace(remote=self._prepare)
        self.ask = SimpleNamespace(spawn=lambda *args: (name, *args))

    def _prepare(self):
        self.started.set()
        if self.error:
            raise self.error
        assert self.ready.wait(5)


@pytest.fixture
def readers():
    readers = [Reader("first"), Reader("spare")]
    yield readers
    for reader in readers:
        reader.ready.set()


def test_ready_reader_gets_the_pages(gpus, readers):
    readers[0].ready.set()
    ask = gpus.FirstReadyReader(readers)
    assert ask.spawn("page") == ("first", "page")
    assert not readers[1].started.is_set()


def test_spare_reader_replaces_a_slow_one(gpus, readers, wait_for):
    readers[1].ready.set()
    ask = gpus.FirstReadyReader(readers)
    assert ask.spawn("page 1") == ("spare", "page 1")
    # The better one reads the rest
    readers[0].ready.set()
    wait_for(lambda: ask.spawn("page 2") == ("first", "page 2"))


def test_first_reader_can_still_be_ready_first(gpus, readers):
    ask = gpus.FirstReadyReader(readers)
    assert readers[1].started.wait(5)
    readers[0].ready.set()
    assert ask.spawn("page") == ("first", "page")


def test_spare_reader_replaces_a_failed_one(gpus, readers, monkeypatch):
    monkeypatch.setattr(gpus, "SLOW_START_SECONDS", 60)
    readers[0].error = RuntimeError("no GPU")
    readers[1].ready.set()
    assert gpus.FirstReadyReader(readers).spawn("page") == ("spare", "page")


def test_pages_get_the_error_when_no_reader_starts(gpus, readers):
    for reader in readers:
        reader.error = RuntimeError("no GPU")
    assert gpus.FirstReadyReader(readers).spawn("page") == ("first", "page")
