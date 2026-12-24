"""GeminiService, on a small stand-in for Marker's Gemini client."""

import importlib
import sys
import types

import pytest


class APIError(Exception):
    def __init__(self, code, details=None, delay=None):
        self.code, self.details, self.delay = code, details, delay


DAILY_LIMIT = APIError(429, {"error": {"details": [{"violations": [{"quotaId": "RequestsPerDay-Free"}]}]}})


@pytest.fixture
def make_service(modal_app, monkeypatch):
    """Build a service; `answers` are what Gemini returns or raises, in order."""

    class GoogleGeminiService:
        def __init__(self, config):
            for key, value in config.items():
                setattr(self, key, value)

        def get_google_client(self, timeout):
            def generate_content(*, model, config):
                self.sent.append((model, config))
                answer = self.answers.pop(0)
                if isinstance(answer, Exception):
                    raise answer
                return answer

            return types.SimpleNamespace(models=types.SimpleNamespace(generate_content=generate_content))

        @staticmethod
        def _get_retry_delay(error):
            return error.delay

        def __call__(self):
            try:
                client = self.get_google_client(timeout=30)
                return client.models.generate_content(model="lite", config={"temperature": 0})
            except Exception:  # noqa: BLE001 (like Marker)
                return {}

    for name, attributes in {
        "google": {},
        "google.genai": {},
        "google.genai.errors": {"APIError": APIError},
        "google.genai.types": {"ThinkingConfig": dict},
        "marker": {},
        "marker.services": {},
        "marker.services.gemini": {"GoogleGeminiService": GoogleGeminiService},
    }.items():
        module = types.ModuleType(name)
        module.__dict__.update(attributes)
        monkeypatch.setitem(sys.modules, name, module)
    # It is already there if the real Marker is installed
    monkeypatch.delitem(sys.modules, "marker_backend.gemini", raising=False)
    gemini = importlib.import_module("marker_backend.gemini")

    def make(*answers, **config):
        return gemini.GeminiService({"answers": list(answers), "sent": [], **config})

    return make


def test_no_warning_when_everything_is_answered(make_service):
    service = make_service({"a": 1})
    assert service() == {"a": 1}
    config = {"temperature": 0, "thinking_config": {"thinking_level": "MINIMAL"}}
    assert service.sent == [("lite", config)]
    assert service.warning() is None


def test_skipped_requests_are_counted(make_service):
    service = make_service({"a": 1}, APIError(503), {"a": 1})
    for _ in range(3):
        service()
    assert service.warning() == (
        "Gemini skipped 1 of 3 improvements because it was busy, too slow or over "
        "its limit. Those parts were converted without it."
    )


def test_nothing_is_sent_after_the_daily_limit(make_service):
    service = make_service({"a": 1}, DAILY_LIMIT)
    for _ in range(4):
        service()
    assert len(service.sent) == 2
    assert "skipped 3 of 4 improvements because your Gemini key reached its daily limit" in service.warning()


@pytest.mark.parametrize("delay, expected", [(None, None), (20, 20), (40000, 65)])
def test_long_waits_are_capped(make_service, delay, expected):
    assert make_service()._get_retry_delay(APIError(429, delay=delay)) == expected
