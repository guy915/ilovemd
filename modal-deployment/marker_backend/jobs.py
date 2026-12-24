"""Conversion jobs. Modal keeps the state and the result of each conversion call, so nothing is
stored here: a job's id says which call it is."""

import asyncio
import hmac
import os
import time
from typing import Any

import modal

# A client can ask for a result until this long after the start. Modal itself deletes it within
# 7 days.
JOB_TTL_SECONDS = 6 * 60 * 60

# Errors that say nothing about the conversion itself, so a later poll can try again.
# OSError covers the builtin ConnectionError and TimeoutError.
_TRANSIENT_ERRORS = (OSError,) + tuple(
    getattr(modal.exception, name)
    for name in ("ConnectionError", "ServiceError", "InternalError", "ResourceExhaustedError")
    # Older Modal clients lack some of these
    if hasattr(modal.exception, name)
)

Job = dict[str, Any]
RUNNING: Job = {"status": "processing"}


def _signature(text: str) -> str:
    secret = os.environ.get("MODAL_TOKEN_SECRET", "").strip()
    return hmac.digest(secret.encode(), f"job:{text}".encode(), "sha256").hex()[:32]


def create_id(call_id: str) -> str:
    """The signature keeps anybody from asking for another call, or for an expired one."""
    text = f"{call_id}.{int(time.time())}"
    return f"{text}.{_signature(text)}"


def find_call(request_id: str):
    """The job's call, or None if the id is wrong or expired."""
    text, _, signature = request_id.rpartition(".")
    if not hmac.compare_digest(_signature(text).encode(), signature.encode()):
        return None
    call_id, _, started = text.rpartition(".")
    if time.time() - int(started) > JOB_TTL_SECONDS:
        return None
    return modal.FunctionCall.from_id(call_id)


async def get_job(call) -> Job:
    """What /status answers."""
    try:
        result = await call.get.aio(timeout=0)
    except asyncio.CancelledError:
        raise
    except BaseException as e:  # noqa: BLE001 (InputCancellation is not an Exception)
        return _job_from_error(e)
    if not result or not result.get("success"):
        default = "Conversion failed" if result else "No result returned"
        return {"status": "error", "error": (result or {}).get("error") or default}
    job = {
        "status": "complete",
        "markdown": result.get("markdown", ""),
        "images": result.get("images") or {},
    }
    if result.get("warning"):
        job["warning"] = result["warning"]
    return job


def _job_from_error(e: BaseException) -> Job:
    errors = modal.exception
    if type(e) is TimeoutError:  # Still running
        return RUNNING
    print(f"[jobs] {type(e).__name__}: {e}")
    if isinstance(e, errors.FunctionTimeoutError):
        message = "Conversion timed out"
    elif isinstance(e, errors.OutputExpiredError):
        message = "Conversion result expired. Please try again."
    elif "cancel" in type(e).__name__.lower() or (
        type(e) is errors.RemoteError and "cancel" in str(e).lower()
    ):
        message = "Conversion cancelled"
    elif isinstance(e, (errors.TimeoutError, *_TRANSIENT_ERRORS)):
        return RUNNING
    elif isinstance(e, Exception):
        message = f"Conversion error: {e}"
    else:
        raise e
    return {"status": "error", "error": message}
