"""Marker's Gemini client, changed to think as little as possible and to say what it
skipped. Imports Marker, so only for the GPU container."""

import threading
from typing import Annotated

from google.genai.errors import APIError
from google.genai.types import ThinkingConfig
from marker.services.gemini import GoogleGeminiService

# The lowest level that the model has: it can't be turned off. Thinking costs as much as output.
THINKING = ThinkingConfig(thinking_level="MINIMAL")
# A free key gets a few requests per minute, so waiting this long is always enough for more
MAX_RETRY_DELAY_SECONDS = 65


class DailyLimitReached(Exception):
    """The key has no requests left today."""


class GeminiService(GoogleGeminiService):
    # Annotated again because Marker only checks that a class's own settings are filled in
    gemini_api_key: Annotated[str, "The user's key"] = None

    def __init__(self, config=None):
        super().__init__(config)
        self._lock = threading.Lock()  # Marker sends several requests at once
        self.requests = 0
        self.skipped = 0
        self.used_up = False  # No requests left today

    def __call__(self, *args, **kwargs):
        # Marker returns {} for a request that failed, and leaves that part as it was
        answer = super().__call__(*args, **kwargs)
        with self._lock:
            self.requests += 1
            self.skipped += not answer
        return answer

    def get_google_client(self, timeout: int):
        client = super().get_google_client(timeout)
        generate = client.models.generate_content

        def generate_content(*, config, **kwargs):
            if self.used_up:
                raise DailyLimitReached
            # Marker has only thinking_budget, which Gemini 3 and later replaced with levels
            config = {**config, "thinking_config": THINKING}
            try:
                return generate(config=config, **kwargs)
            except APIError as e:
                # Marker would wait and try again, for every request that is left
                if e.code == 429 and "PerDay" in str(e.details):
                    self.used_up = True
                    raise DailyLimitReached from e
                raise

        client.models.generate_content = generate_content
        return client

    @staticmethod
    def _get_retry_delay(error: APIError) -> float | None:
        delay = GoogleGeminiService._get_retry_delay(error)
        return delay and min(delay, MAX_RETRY_DELAY_SECONDS)

    def warning(self) -> str | None:
        """What to tell the user about the skipped requests."""
        if not self.skipped:
            return None
        reason = (
            "your Gemini key reached its daily limit"
            if self.used_up
            else "it was busy, too slow or over its limit"
        )
        return (
            f"Gemini skipped {self.skipped} of {self.requests} improvements because "
            f"{reason}. Those parts were converted without it."
        )
