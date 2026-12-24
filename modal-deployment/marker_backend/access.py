"""Abuse protection for the public /marker endpoint.

The browser calls it directly for large PDFs, so it only accepts a short-lived token signed
by the iLoveMD server with a shared secret (see src/server/marker/modalToken.ts). Each token
works once, and conversions are counted per client IP (hashed) and in total per day to cap
GPU spending. The GPU containers also add up the time they spend converting, per day and per
month.
"""

import asyncio
import base64
import hmac
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import NamedTuple

MAX_CONVERSIONS_PER_IP_PER_HOUR = 20
MAX_CONVERSIONS_PER_DAY = 150
# Counting conversions is not enough, as long PDFs could use up the month's Modal credit. This is
# GPU time spent converting. An L40S with its CPU and memory costs about $2.25 an hour, and there
# are $30 of credits a month, roughly 13 hours. Start-up and idle time are billed too but not
# counted, so the month's cap is lower than that.
MAX_GPU_SECONDS_PER_DAY = 3 * 3600
MAX_GPU_SECONDS_PER_MONTH = 10 * 3600
# Starting a GPU before there is a PDF, which costs about $0.01 if none follows
MAX_EARLY_STARTS_PER_IP_PER_HOUR = 10
MAX_EARLY_STARTS_PER_DAY = 60
TOKEN_MAX_TTL_SECONDS = 15 * 60

INVALID_TOKEN = "Invalid access token. Please reload the page and try again."
IP_LIMIT_REACHED = "Too many conversions from your network. Please try again in an hour."
DAY_LIMIT_REACHED = (
    "The free converter has reached its daily limit. Please try again tomorrow, "
    "or use your own Marker API key."
)
DAY_TIME_REACHED = (
    "The free converter has used up its time for today. Please try again tomorrow, "
    "or use your own Datalab API key."
)
MONTH_TIME_REACHED = (
    "The free converter has used up its time for this month. Please try again next month, "
    "or use your own Datalab API key."
)


class AccessDenied(Exception):
    def __init__(self, status: int, message: str, retry_after: int | None = None):
        super().__init__(message)
        self.status = status
        self.message = message
        # Seconds until the same request can work. The website then waits instead of giving up.
        self.retry_after = retry_after


class Token(NamedTuple):
    expires_at: int
    nonce: str
    ip_hash: str


def verify_token(token: str | None, now: float) -> Token | None:
    """Check signature and expiry. now is when the request arrived: the token can expire while a
    large PDF is uploaded. Returns None when no secret is configured."""
    secret = os.environ.get("MODAL_TOKEN_SECRET", "").strip()
    if not secret:
        # Not configured (e.g. a personal test deployment): allow everything
        return None
    if not token:
        raise AccessDenied(401, "Missing access token. Please reload the page and try again.")

    parts = token.split(".")
    if len(parts) != 4:
        raise AccessDenied(401, INVALID_TOKEN)
    expires_at_str, nonce, ip_hash, signature = parts
    payload = f"{expires_at_str}.{nonce}.{ip_hash}"
    digest = hmac.digest(secret.encode(), payload.encode(), "sha256")
    # Bytes, because compare_digest rejects non-ASCII str
    if not hmac.compare_digest(base64.urlsafe_b64encode(digest).rstrip(b"="), signature.encode()):
        raise AccessDenied(401, INVALID_TOKEN)

    try:
        expires_at = int(expires_at_str)
    except ValueError:
        raise AccessDenied(401, INVALID_TOKEN) from None
    if expires_at < int(now) or expires_at > now + TOKEN_MAX_TTL_SECONDS:
        raise AccessDenied(401, "Access token expired. Please reload the page and try again.")
    return Token(expires_at, nonce, ip_hash)


def _seconds_keys(now: float) -> tuple[str, str]:
    month = time.strftime("%Y-%m", time.gmtime(now))
    return f"gpu-seconds:day:{int(now) // 86400}", f"gpu-seconds:month:{month}"


class GpuClock:
    """Adds up the time during which this GPU container reads anything.

    One per container, used as `async with clock:` around each request: requests that run at
    the same time are counted once. A thread adds the time while they run, so one that is
    killed (for example by the timeout) is counted too. A soft limit: a Modal Dict has no
    atomic add, so two containers that add at the same moment can lose one of the amounts.
    Never raises.
    """

    def __init__(self, rate_limits, interval: float = 60, timer=time.monotonic):
        self.rate_limits = rate_limits
        self.interval = interval
        self.timer = timer
        self._lock = threading.Lock()
        self._running = 0
        self._since = 0.0
        self._stop = threading.Event()

    def __enter__(self):
        with self._lock:
            if self._running == 0:
                self._since = self.timer()
                self._stop = threading.Event()
                try:
                    threading.Thread(target=self._tick, args=(self._stop,), daemon=True).start()
                except Exception as e:  # noqa: BLE001 (the time is still added at the end)
                    print(f"[access] Could not start the GPU clock: {e}")
            self._running += 1

    def __exit__(self, *exc_info):
        with self._lock:
            self._running -= 1
            if self._running == 0:
                self._stop.set()
                self._add()

    async def __aenter__(self):
        self.__enter__()

    async def __aexit__(self, *exc_info):
        # In a thread, because the Dict's answer takes a moment
        await asyncio.to_thread(self.__exit__, *exc_info)

    def _tick(self, stop: threading.Event) -> None:
        while not stop.wait(self.interval):
            with self._lock:
                if not stop.is_set():
                    self._add()

    def _add(self) -> None:
        """Add the time since the last call to the totals. The caller holds the lock."""
        now = self.timer()
        seconds, self._since = now - self._since, now
        try:
            for key in _seconds_keys(time.time()):
                self.rate_limits.put(key, self.rate_limits.get(key, 0) + seconds)
        except Exception as e:  # noqa: BLE001
            print(f"[access] Could not count {seconds:.0f} s of GPU time: {e}")


def claim(token: Token | None, rate_limits, early_start: bool = False) -> None:
    """Use up the token and count one conversion against both limits. early_start: it is not for a
    conversion, but to start a GPU before one, which has limits of its own."""
    if token is None:
        return
    if not rate_limits.put(f"nonce:{token.nonce}", token.expires_at, skip_if_exists=True):
        raise AccessDenied(401, "Access token already used. Please try again.")

    now = int(time.time())
    day_seconds, month_seconds = _seconds_keys(now)
    ip_key, day_key = f"ip:{token.ip_hash}:{now // 3600}", f"day:{now // 86400}"
    ip_maximum, day_maximum = MAX_CONVERSIONS_PER_IP_PER_HOUR, MAX_CONVERSIONS_PER_DAY
    if early_start:
        ip_key, day_key = f"early-{ip_key}", f"early-{day_key}"
        ip_maximum, day_maximum = MAX_EARLY_STARTS_PER_IP_PER_HOUR, MAX_EARLY_STARTS_PER_DAY
    # Only the hourly limit ends soon enough to wait for
    limits = (
        # The month first: when it is used up, "try again tomorrow" would be wrong
        (month_seconds, MAX_GPU_SECONDS_PER_MONTH, MONTH_TIME_REACHED, None),
        (day_seconds, MAX_GPU_SECONDS_PER_DAY, DAY_TIME_REACHED, None),
        (ip_key, ip_maximum, IP_LIMIT_REACHED, 3600 - now % 3600),
        (day_key, day_maximum, DAY_LIMIT_REACHED, None),
    )

    # A Modal Dict has no atomic increment, so each conversion takes a numbered slot.
    # The counter is only a hint of where the free slots start.
    def take_slot(limit: tuple, count: int) -> bool:
        key, maximum, *_ = limit
        for slot in range(count, maximum):
            if rate_limits.put(f"{key}:{slot}", True, skip_if_exists=True):
                rate_limits.put(key, slot + 1)
                return True
        return False

    # At the same time, because each call to the Dict takes a moment
    with ThreadPoolExecutor(len(limits)) as executor:
        # Reading the GPU time on every claim also keeps it from expiring (after 7 idle days)
        counts = list(executor.map(lambda limit: rate_limits.get(limit[0], 0), limits))
        # All of them before taking a slot, so a full day does not use up an IP slot
        for (_, maximum, message, retry_after), count in zip(limits, counts):
            if count >= maximum:
                raise AccessDenied(429, message, retry_after)
        for (_, _, message, retry_after), taken in zip(
            limits[2:], executor.map(take_slot, limits[2:], counts[2:])
        ):
            if not taken:
                raise AccessDenied(429, message, retry_after)
