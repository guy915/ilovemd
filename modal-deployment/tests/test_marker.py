"""POST /marker."""

import pytest
from starlette.datastructures import UploadFile

MB = 1024 * 1024
START_FAILED = "Could not start the conversion. Please try again."


def test_success_body(client, submit, spawn):
    response = submit(client, filename="paper.pdf")

    assert response.status_code == 200
    body = response.json()
    request_id = body["request_id"]
    assert request_id.startswith(f"{spawn.calls[0].object_id}.")
    assert body == {
        "success": True,
        "request_id": request_id,
        "request_check_url": f"/status/{request_id}",
    }


def test_file_name_and_request_id_are_not_printed(client, submit, spawn, capsys):
    request_id = submit(client, filename="secret-name.pdf").json()["request_id"]
    output = capsys.readouterr()
    assert spawn.calls[0].object_id in output.out
    assert "secret-name" not in output.out + output.err
    # Whoever has the id can read the result
    assert request_id not in output.out + output.err


def test_gpu_starts_with_the_upload(client, submit, spawn, modal_app):
    start_gpu = modal_app.PageReader.prepare.spawn
    submit(client, filename="notes.txt")
    assert start_gpu.calls == []
    submit(client)
    assert len(start_gpu.calls) == 1
    # The conversion doesn't need this call
    start_gpu.error = RuntimeError("no capacity")
    assert submit(client).status_code == 200
    assert len(spawn.calls) == 2


def test_gpu_can_start_before_the_upload(client, submit, modal_app, make_token, rate_limits, clock, secret):
    start_gpu = modal_app.PageReader.prepare.spawn
    assert client.post("/start-gpu").status_code == 401
    assert start_gpu.calls == []
    token = make_token()
    assert client.post("/start-gpu", data={"token": token}).status_code == 200
    assert len(start_gpu.calls) == 1
    # The token is used up, but no conversion is
    assert submit(client, token=token).status_code == 401
    assert rate_limits.get(f"day:{int(clock.now) // 86400}", 0) == 0
    for _ in range(9):
        assert client.post("/start-gpu", data={"token": make_token()}).status_code == 200
    assert client.post("/start-gpu", data={"token": make_token()}).status_code == 429
    assert submit(client, token=make_token()).status_code == 200


def test_default_spawn_kwargs(client, submit, spawn):
    submit(client, content=b"%PDF-bytes")
    assert spawn.kwargs == [
        {
            "pdf_bytes": b"%PDF-bytes",
            "paginate": False,
            "page_range": None,
            "keep_headers_footers": False,
            "extract_images": True,
            "describe_images": False,
            "use_llm": False,
            "api_key": None,
            "redo_inline_math": False,
        }
    ]


def test_all_form_fields(client, submit, spawn):
    """The browser client's full field set. Fields that older versions of the website
    send, such as langs and gemini_model, are ignored."""
    submit(
        client,
        output_format="markdown",
        langs="en,es",
        format_lines="true",
        paginate="true",
        page_range="0-4,7",
        keep_headers_footers="true",
        describe_images="true",
        use_llm="true",
        disable_image_extraction="true",
        redo_inline_math="true",
        api_key="gemini-key",
        gemini_model="gemini-helium",
    )
    assert spawn.kwargs == [
        {
            "pdf_bytes": b"%PDF-1.4 test",
            "paginate": True,
            "page_range": "0-4,7",
            "keep_headers_footers": True,
            "extract_images": False,
            "describe_images": True,
            "use_llm": True,
            "api_key": "gemini-key",
            "redo_inline_math": True,
        }
    ]


@pytest.mark.parametrize(
    "fields, message",
    [
        ({"output_format": "html"}, "The only output format is markdown"),
        ({"page_range": "4-1"}, "The page range is not valid"),
        ({"page_range": "1,,2"}, "The page range is not valid"),
        ({"page_range": "-1"}, "The page range is not valid"),
        ({"page_range": "a"}, "The page range is not valid"),
        ({"page_range": "1234567"}, "The page range is not valid"),
    ],
)
def test_unknown_values_are_refused(client, submit, spawn, fields, message):
    response = submit(client, **fields)
    assert response.status_code == 400
    assert response.json() == {"error": message}
    assert spawn.kwargs == []


def test_older_website_replaces_images_with_descriptions(client, submit, spawn):
    submit(client, disable_image_extraction="true")
    submit(client, disable_image_extraction="true", describe_images="false")
    assert [kwargs["describe_images"] for kwargs in spawn.kwargs] == [True, False]


@pytest.mark.parametrize(
    "value, expected",
    [
        ("true", True), ("TRUE", True), ("1", True), ("yes", True), ("On", True),
        ("false", False), ("0", False), ("no", False), ("", False), (" true", False),
    ],
)
def test_boolean_parsing(client, submit, spawn, value, expected):
    submit(client, paginate=value, use_llm=value, disable_image_extraction=value)
    kwargs = spawn.kwargs[0]
    assert kwargs["paginate"] is expected
    assert kwargs["use_llm"] is expected
    assert kwargs["extract_images"] is (not expected)


@pytest.mark.parametrize("filename", ["notes.txt", "pdf", "a.pdf.exe", "a.pdf "])
def test_non_pdf_name(client, submit, spawn, filename):
    response = submit(client, filename=filename)
    assert response.status_code == 400
    assert response.json() == {"error": "Only PDF, PNG, JPG and WebP files are supported"}
    assert spawn.kwargs == []


@pytest.mark.parametrize("filename", ["A.PDF", ".pdf", "../../x.pdf"])
def test_pdf_names_are_accepted(client, submit, spawn, filename):
    assert submit(client, filename=filename).status_code == 200


def test_file_content_is_not_checked(client, submit):
    assert submit(client, content=b"").status_code == 200


def test_missing_file_is_422(client):
    response = client.post("/marker", data={"output_format": "markdown"})
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "file"]


def fake_upload_size(monkeypatch, size):
    """Make the uploaded content report `size` bytes without allocating them."""

    class Sized(bytes):
        def __len__(self):
            return size

    async def read(self, size=-1):
        return Sized(b"x")

    monkeypatch.setattr(UploadFile, "read", read)
    reported = property(lambda self: size, lambda self, value: None)
    monkeypatch.setattr(UploadFile, "size", reported, raising=False)


def test_exactly_200_mb_is_accepted(client, submit, spawn, monkeypatch):
    fake_upload_size(monkeypatch, 200 * MB)
    assert submit(client).status_code == 200
    assert len(spawn.kwargs[0]["pdf_bytes"]) == 200 * MB


def test_over_200_mb(client, submit, spawn, monkeypatch):
    fake_upload_size(monkeypatch, 200 * MB + 1)

    async def read(self, size=-1):
        raise AssertionError("an oversized file must not be read")

    monkeypatch.setattr(UploadFile, "read", read)
    response = submit(client)
    assert response.status_code == 413
    assert response.json() == {"error": "File size exceeds 200 MB"}
    assert spawn.kwargs == []


def test_spawn_failure(client, submit, spawn):
    spawn.error = RuntimeError("no capacity")

    response = submit(client)

    assert response.status_code == 503
    assert response.json() == {"error": START_FAILED}
