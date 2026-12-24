"""GET /health and CORS for the web app's origin."""

import pytest

ORIGIN = "https://ilovemd.app"
# On simple responses Starlette sends "*" or echoes the origin, depending on its version
# (the deployed image does not pin it). Either works for the web app's fetches.
ALLOWED = ("*", ORIGIN)


def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "online",
        "service": "Marker PDF Converter (Modal)",
        "version": "1.0.0",
        "gpu": "NVIDIA L40S",
        "platform": "Modal.com",
    }


@pytest.mark.parametrize("path", ["/health", "/status/nope"])
def test_cors_on_get(client, path):
    response = client.get(path, headers={"Origin": ORIGIN})
    assert response.headers["access-control-allow-origin"] in ALLOWED
    assert "access-control-allow-credentials" not in response.headers


@pytest.mark.parametrize(
    "method, path", [("GET", "/status/x"), ("POST", "/marker"), ("POST", "/cancel/x")]
)
def test_preflight(client, method, path):
    response = client.options(
        path,
        headers={
            "Origin": ORIGIN,
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] in ALLOWED
    assert "access-control-allow-credentials" not in response.headers
    assert response.headers["access-control-allow-methods"] == "GET, POST"
    assert response.headers["access-control-allow-headers"] == "content-type"


def test_cors_on_error_responses(client, submit, secret):
    response = client.post(
        "/marker",
        files={"file": ("a.pdf", b"x", "application/pdf")},
        headers={"Origin": ORIGIN},
    )
    assert response.status_code == 401
    assert response.headers["access-control-allow-origin"] in ALLOWED


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_docs_are_off(client, path):
    assert client.get(path).status_code == 404


def test_too_large_upload_is_refused_by_its_length(client, spawn):
    # Only the header says it is too large: the answer does not wait for the body
    response = client.post(
        "/marker",
        content=b"x",
        headers={"Origin": ORIGIN, "Content-Length": str(201 * 1024 * 1024 + 1)},
    )
    assert response.status_code == 413
    assert response.json() == {"error": "File size exceeds 200 MB"}
    assert response.headers["access-control-allow-origin"] in ALLOWED
    assert spawn.kwargs == []


def test_largest_allowed_length_reaches_the_route(client):
    response = client.post(
        "/marker", content=b"", headers={"Content-Length": str(201 * 1024 * 1024)}
    )
    assert response.status_code == 422
