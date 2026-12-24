"""The HTTP API."""

import asyncio
import time
from typing import Annotated

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .access import AccessDenied, claim, verify_token
from .jobs import create_id, find_call, get_job
from .pdf import parse_page_range
from .picture import PICTURE_EXTENSIONS

MAX_PDF_FILE_SIZE = 200 * 1024 * 1024
# The whole upload: the file plus the form fields around it
MAX_BODY_SIZE = MAX_PDF_FILE_SIZE + 1024 * 1024
TOO_LARGE = f"File size exceeds {MAX_PDF_FILE_SIZE // (1024 * 1024)} MB"


def _error(status: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": message})


def _is_true(value: str) -> bool:
    return value.lower() in ("true", "1", "yes", "on")


class BeforeUpload:
    """What has to happen before the body is read, which can take minutes: refuse a too large
    upload by its Content-Length, and note the time."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            length = dict(scope["headers"]).get(b"content-length", b"")
            if length.isdigit() and int(length) > MAX_BODY_SIZE:
                await _error(413, TOO_LARGE)(scope, receive, send)
                return
            scope["arrived_at"] = time.time()
        await self.app(scope, receive, send)


def build_web_app(convert_pdf, start_gpu, rate_limits) -> FastAPI:
    web_app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    # Added before CORS, so that CORS wraps it and the browser can read its refusal
    web_app.add_middleware(BeforeUpload)
    # Public API: any origin may call it, as large PDFs come straight from the browser.
    # Tokens protect it, so no cookies or other credentials are needed.
    web_app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )

    @web_app.exception_handler(AccessDenied)
    async def access_denied(request, e: AccessDenied):
        content = {"error": e.message}
        if e.retry_after is not None:
            content["retry_after"] = e.retry_after
        return JSONResponse(status_code=e.status, content=content)

    @web_app.post("/start-gpu")
    async def start_gpu_early(token: str | None = Form(None)):
        """The website calls this when a visitor adds a file, so that the GPU starts while they
        choose the options. It stops again if no conversion follows."""
        await asyncio.to_thread(claim, verify_token(token, time.time()), rate_limits, True)
        await start_gpu.spawn.aio()
        return {"status": "starting"}

    @web_app.post("/marker")
    async def marker_endpoint(
        request: Request,
        file: Annotated[UploadFile, File()],
        output_format: str = Form("markdown"),
        paginate: str = Form("false"),
        page_range: str = Form("", max_length=1000),  # Like "0-4,7": pages count from 0
        keep_headers_footers: str = Form("false"),
        use_llm: str = Form("false"),
        disable_image_extraction: str = Form("false"),
        describe_images: str | None = Form(None),
        redo_inline_math: str = Form("false"),
        api_key: str | None = Form(None),
        token: str | None = Form(None),
    ):
        """PDF conversion, matching the HuggingFace API format."""
        access_token = verify_token(token, request.scope["arrived_at"])
        if not file.filename or not file.filename.lower().endswith(
            (".pdf", *PICTURE_EXTENSIONS)
        ):
            return _error(400, "Only PDF, PNG, JPG and WebP files are supported")
        if file.size > MAX_PDF_FILE_SIZE:
            return _error(413, TOO_LARGE)
        if output_format != "markdown":
            return _error(400, "The only output format is markdown")
        try:
            if page_range:
                parse_page_range(page_range)
        except ValueError:
            return _error(400, "The page range is not valid")
        # Only now, so that a rejected upload uses neither the token nor quota. In a thread, because
        # the Dict calls block.
        await asyncio.to_thread(claim, access_token, rate_limits)

        content = await file.read()
        try:
            # Now, so that a GPU starts while the converter makes the pictures of the pages
            await start_gpu.spawn.aio()
        except Exception as e:  # noqa: BLE001 (the first page starts one too)
            print(f"[marker_endpoint] Failed to start a GPU: {e}")
        try:
            call = await convert_pdf.spawn.aio(
                pdf_bytes=content,
                paginate=_is_true(paginate),
                page_range=page_range or None,
                keep_headers_footers=_is_true(keep_headers_footers),
                extract_images=not _is_true(disable_image_extraction),
                # Older versions of the website have no describe_images: they replace images with
                # descriptions
                describe_images=_is_true(
                    disable_image_extraction if describe_images is None else describe_images
                ),
                use_llm=_is_true(use_llm),
                api_key=api_key,
                redo_inline_math=_is_true(redo_inline_math),
            )
        except Exception as e:  # noqa: BLE001
            print(f"[marker_endpoint] Failed to start conversion: {e}")
            return _error(503, "Could not start the conversion. Please try again.")

        # Without the request id: whoever has it can read the result
        print(f"[marker_endpoint] Started {call.object_id}, size={len(content)} bytes")
        request_id = create_id(call.object_id)
        return {
            "success": True,
            "request_id": request_id,
            "request_check_url": f"/status/{request_id}",
        }

    @web_app.post("/cancel/{request_id}")
    async def cancel_job(request_id: str):
        """Stop a running conversion, so it stops using the GPU."""
        call = find_call(request_id)
        if not call:
            return _error(404, "Conversion job not found")
        status = (await get_job(call))["status"]
        if status != "processing":
            return {"status": status}
        try:
            await call.cancel.aio()
        except Exception as e:  # noqa: BLE001
            print(f"[cancel_job] Cancel failed: {e}")
            status = (await get_job(call))["status"]
            if status != "processing":
                return {"status": status}
            return _error(502, "Could not cancel the conversion. Please try again.")
        return {"status": "cancelled"}

    @web_app.get("/status/{request_id}")
    async def check_status(request_id: str):
        call = find_call(request_id)
        if not call:
            return JSONResponse(
                status_code=404, content={"status": "error", "error": "Conversion job not found"}
            )
        return await get_job(call)

    @web_app.get("/health")
    def health():
        return {
            "status": "online",
            "service": "Marker PDF Converter (Modal)",
            "version": "1.0.0",
            "gpu": "NVIDIA L40S",
            "platform": "Modal.com",
        }

    return web_app
