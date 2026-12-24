"""GET /status/{id} and POST /cancel/{id}."""

import asyncio

import pytest
from fake_modal import (
    CancelledCallError,
    FunctionTimeoutError,
    InputCancellation,
    InternalError,
    OutputExpiredError,
    RemoteError,
    ResourceExhaustedError,
    ServiceError,
)
from fake_modal import ConnectionError_ as ModalConnectionError
from fake_modal import TimeoutError_ as ModalTimeoutError
from fastapi.testclient import TestClient

CANCELLED = "Conversion cancelled"
RESULT = {"success": True, "markdown": "# Title", "images": {"a.png": "aGk="}}
COMPLETE = {"status": "complete", "markdown": "# Title", "images": {"a.png": "aGk="}}


@pytest.fixture
def start(client, submit, spawn):
    """Submit a job; return (request_id, fake call)."""

    def start():
        request_id = submit(client).json()["request_id"]
        return request_id, spawn.calls[-1]

    return start


def status(client, request_id):
    response = client.get(f"/status/{request_id}")
    assert response.status_code == 200
    return response.json()


# --- /status -----------------------------------------------------------------


def changed(request_id):
    call_id, started, signature = request_id.split(".")
    return [
        "nope",
        call_id,
        f"{call_id}.{started}",
        f"fc-other.{started}.{signature}",
        f"{call_id}.{int(started) + 1}.{signature}",
        f"{request_id}x",
        f"{call_id}.{started}.\u00e9",
    ]


def test_unknown_id(client, start):
    request_id, call = start()
    for other in changed(request_id):
        response = client.get(f"/status/{other}")
        assert response.status_code == 404
        assert response.json() == {"status": "error", "error": "Conversion job not found"}
        response = client.post(f"/cancel/{other}")
        assert response.status_code == 404
        assert response.json() == {"error": "Conversion job not found"}
    assert call.cancel_count == 0


def test_id_is_signed_with_the_secret(client, start, monkeypatch):
    request_id, _ = start()
    monkeypatch.setenv("MODAL_TOKEN_SECRET", "another")
    assert client.get(f"/status/{request_id}").status_code == 404


def test_processing_then_complete(client, start, capsys):
    request_id, call = start()
    capsys.readouterr()
    assert status(client, request_id) == {"status": "processing"}
    assert call.get_timeouts == [0]
    assert capsys.readouterr().out == ""  # Not a line for every poll
    call.finish(RESULT)
    for _ in range(3):
        assert status(client, request_id) == COMPLETE


def test_another_web_container_knows_the_job(client, start, modal_app):
    request_id, call = start()
    call.finish(RESULT)
    with TestClient(modal_app.create_app()) as other:
        assert status(other, request_id) == COMPLETE


def test_complete_with_missing_fields(client, start):
    request_id, call = start()
    call.finish({"success": True, "images": None})
    assert status(client, request_id) == {"status": "complete", "markdown": "", "images": {}}


def test_warning_is_passed_on(client, start):
    request_id, call = start()
    call.finish({**RESULT, "warning": "Partly improved"})
    assert status(client, request_id) == {**COMPLETE, "warning": "Partly improved"}


@pytest.mark.parametrize(
    "result, message",
    [
        ({"success": False, "error": "Unexpected error: boom"}, "Unexpected error: boom"),
        ({"success": False}, "Conversion failed"),
        ({}, "No result returned"),
        (None, "No result returned"),
    ],
)
def test_error_results(client, start, result, message):
    request_id, call = start()
    call.finish(result)
    assert status(client, request_id) == {"status": "error", "error": message}


@pytest.mark.parametrize(
    "exception, message",
    [
        (FunctionTimeoutError(), "Conversion timed out"),
        (RuntimeError("boom"), "Conversion error: boom"),
        (OutputExpiredError("gone"), "Conversion result expired. Please try again."),
        (CancelledCallError(), CANCELLED),
        (InputCancellation(), CANCELLED),
        (RemoteError("Function call was cancelled"), CANCELLED),
        # Only the type decides, not the message of an arbitrary exception
        (RuntimeError("was cancelled"), "Conversion error: was cancelled"),
    ],
)
def test_failed_call(client, start, exception, message):
    request_id, call = start()
    call.fail(exception)
    assert status(client, request_id) == {"status": "error", "error": message}


TRANSIENT = [
    ConnectionError("network blip"),
    OSError("network blip"),
    TimeoutError(),
    ModalTimeoutError(),
    ModalConnectionError(),
    ServiceError(),
    InternalError(),
    ResourceExhaustedError(),
]


@pytest.mark.parametrize("exception", TRANSIENT)
def test_transient_error_is_retried_on_the_next_poll(client, start, exception):
    request_id, call = start()
    call.fail(exception)
    assert status(client, request_id) == {"status": "processing"}
    call.exception = None
    call.result = RESULT
    assert status(client, request_id) == COMPLETE


def test_asyncio_cancellation_is_not_swallowed(web):
    from marker_backend.jobs import get_job

    class Call:
        class get:
            @staticmethod
            async def aio(timeout):
                raise asyncio.CancelledError

    with pytest.raises(asyncio.CancelledError):
        asyncio.run(get_job(Call()))


# --- /cancel -----------------------------------------------------------------


def test_cancel_running_job(client, start):
    request_id, call = start()
    response = client.post(f"/cancel/{request_id}")
    assert (response.status_code, response.json()) == (200, {"status": "cancelled"})
    assert status(client, request_id) == {"status": "error", "error": CANCELLED}
    # A second cancel reports the status ("error", not "cancelled")
    assert client.post(f"/cancel/{request_id}").json() == {"status": "error"}
    assert call.cancel_count == 1


def test_cancel_finished_job(client, start):
    request_id, call = start()
    call.finish(RESULT)
    assert client.post(f"/cancel/{request_id}").json() == {"status": "complete"}
    assert call.cancel_count == 0
    assert status(client, request_id) == COMPLETE


def test_failed_cancel_leaves_the_job_running(client, start):
    request_id, call = start()
    call.cancel_error = RuntimeError("modal unavailable")
    response = client.post(f"/cancel/{request_id}")
    assert response.status_code == 502
    assert response.json() == {"error": "Could not cancel the conversion. Please try again."}
    assert status(client, request_id) == {"status": "processing"}


def test_cancel_failing_because_the_call_just_finished(client, start, monkeypatch):
    request_id, call = start()

    async def cancel():
        call.finish(RESULT)
        raise RuntimeError("already finished")

    monkeypatch.setattr(call.cancel, "aio", cancel)
    assert client.post(f"/cancel/{request_id}").json() == {"status": "complete"}
    assert status(client, request_id) == COMPLETE
