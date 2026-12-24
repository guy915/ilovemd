"""Access tokens, rate limits, and how /marker reports refusals."""

import time

import pytest
from starlette.datastructures import UploadFile
from starlette.requests import Request

MISSING = "Missing access token. Please reload the page and try again."
INVALID = "Invalid access token. Please reload the page and try again."
EXPIRED = "Access token expired. Please reload the page and try again."
USED = "Access token already used. Please try again."
PER_IP = "Too many conversions from your network. Please try again in an hour."
PER_DAY = (
    "The free converter has reached its daily limit. Please try again tomorrow, "
    "or use your own Marker API key."
)

# Golden vector shared with the TypeScript signer (src/server/marker/modalToken.ts).
# Computed with node from the format documented there:
#   ipHash    = sha256("ilovemd:" + ip).hex[0:32]
#   payload   = "<expiresAtUnix>.<nonce>.<ipHash>"
#   signature = base64url(HMAC-SHA256(secret, payload)), no padding
# The web side must produce exactly this token for these inputs.
GOLDEN_SECRET = "golden-test-secret"
GOLDEN_IP = "203.0.113.7"
GOLDEN_EXPIRES_AT = 1900000000
GOLDEN_NONCE = "000102030405060708090a0b0c0d0e0f"
GOLDEN_IP_HASH = "1512ed403c7a58f88df8a44c48b5fd72"
GOLDEN_TOKEN = (
    "1900000000.000102030405060708090a0b0c0d0e0f.1512ed403c7a58f88df8a44c48b5fd72."
    "E8VDix4gtYX_cYw5q62FWhOrTdgTN2_W5hbymL689dY"
)


@pytest.mark.parametrize("secret_value", [None, "", "   "])
@pytest.mark.parametrize("token", [None, "", "garbage"])
def test_without_secret_everything_is_allowed(check, rate_limits, monkeypatch, secret_value, token):
    if secret_value is not None:
        monkeypatch.setenv("MODAL_TOKEN_SECRET", secret_value)
    assert check(token) is None
    assert rate_limits.data == {}


def test_golden_vector_is_accepted(check, clock, rate_limits, monkeypatch):
    monkeypatch.setenv("MODAL_TOKEN_SECRET", GOLDEN_SECRET)
    clock.now = float(GOLDEN_EXPIRES_AT - 600)
    assert check(GOLDEN_TOKEN) is None
    hour = int(clock.now) // 3600
    day = int(clock.now) // 86400
    assert rate_limits.data == {
        f"nonce:{GOLDEN_NONCE}": GOLDEN_EXPIRES_AT,
        f"ip:{GOLDEN_IP_HASH}:{hour}": 1,
        f"ip:{GOLDEN_IP_HASH}:{hour}:0": True,
        f"day:{day}": 1,
        f"day:{day}:0": True,
    }


def test_golden_vector_matches_python_signing(make_token):
    token = make_token(
        expires_at=GOLDEN_EXPIRES_AT,
        nonce=GOLDEN_NONCE,
        ip_hash=GOLDEN_IP_HASH,
        key=GOLDEN_SECRET,
    )
    assert token == GOLDEN_TOKEN


def test_surrounding_whitespace_in_secret_is_ignored(check, make_token, secret, monkeypatch):
    token = make_token()
    monkeypatch.setenv("MODAL_TOKEN_SECRET", f"  {secret}\n")
    assert check(token) is None


@pytest.mark.parametrize("token", [None, ""])
def test_missing_token(check, secret, token):
    assert check(token) == MISSING


@pytest.mark.parametrize("token", ["a", "a.b.c", "a.b.c.d.e"])
def test_wrong_number_of_parts(check, secret, token):
    assert check(token) == INVALID


def test_bad_signature(check, make_token, rate_limits):
    assert check(make_token(key="another-secret")) == INVALID
    assert check(make_token()[:-1]) == INVALID
    assert rate_limits.data == {}


@pytest.mark.parametrize("part", [0, 1, 2])
def test_tampered_payload(check, make_token, part):
    parts = make_token().split(".")
    parts[part] += "1"
    assert check(".".join(parts)) == INVALID


@pytest.mark.parametrize("token", ["1.2.3.é", "é.2.3.x"])
def test_non_ascii_token_is_invalid(check, secret, token):
    assert check(token) == INVALID


@pytest.mark.parametrize("value", ["abc", "", "12x"])
def test_non_numeric_expiry(check, make_token, value):
    assert check(make_token(expires_at=value)) == INVALID


@pytest.mark.parametrize(
    "offset, expected",
    [(-1, EXPIRED), (0, None), (600, None), (900, None), (901, EXPIRED)],
)
def test_expiry_window(check, make_token, clock, offset, expected):
    assert check(make_token(expires_at=int(clock.now) + offset)) == expected


def test_replayed_token(check, make_token):
    token = make_token()
    assert check(token) is None
    assert check(token) == USED


def test_nonce_is_single_use_across_different_tokens(check, make_token):
    assert check(make_token(nonce="same")) is None
    assert check(make_token(nonce="same", ip_hash="iphash-b")) == USED


def test_twenty_per_ip_per_hour(check, make_token, clock, rate_limits):
    clock.now = float(int(clock.now) // 3600 * 3600 + 10)
    for _ in range(20):
        assert check(make_token()) is None
    rejected = make_token()
    assert check(rejected) == PER_IP
    # A rejected request is not counted, but its token is used up
    assert rate_limits.data[f"ip:iphash-a:{int(clock.now) // 3600}"] == 20
    assert rate_limits.data[f"day:{int(clock.now) // 86400}"] == 20
    assert check(rejected) == USED
    # Other networks are unaffected
    assert check(make_token(ip_hash="iphash-b")) is None
    # The limit is per clock hour, not a sliding window
    clock.advance(3590)
    assert check(make_token()) is None


def test_hundred_and_fifty_per_day(check, make_token, clock):
    clock.now = float(int(clock.now) // 86400 * 86400 + 10)
    for i in range(150):
        assert check(make_token(ip_hash=f"ip{i // 20}")) is None
    assert check(make_token(ip_hash="fresh")) == PER_DAY
    clock.advance(86400)
    assert check(make_token(ip_hash="fresh")) is None


def test_ip_limit_is_reported_before_daily_limit(check, make_token, clock, rate_limits):
    rate_limits.put(f"ip:iphash-a:{int(clock.now) // 3600}", 20)
    rate_limits.put(f"day:{int(clock.now) // 86400}", 150)
    assert check(make_token()) == PER_IP


# --- HTTP mapping on /marker -------------------------------------------------


@pytest.mark.parametrize(
    "case, status, message",
    [
        ("missing", 401, MISSING),
        ("parts", 401, INVALID),
        ("signature", 401, INVALID),
        ("non_numeric", 401, INVALID),
        ("expired", 401, EXPIRED),
        ("future", 401, EXPIRED),
        ("replayed", 401, USED),
        ("per_ip", 429, PER_IP),
        ("per_day", 429, PER_DAY),
    ],
)
def test_marker_token_errors(
    client, submit, make_token, clock, rate_limits, spawn, case, status, message
):
    now = int(clock.now)
    data = {}
    if case == "parts":
        data["token"] = "a.b"
    elif case == "signature":
        data["token"] = make_token(key="wrong")
    elif case == "non_numeric":
        data["token"] = make_token(expires_at="soon")
    elif case == "expired":
        data["token"] = make_token(expires_at=now - 1)
    elif case == "future":
        data["token"] = make_token(expires_at=now + 901)
    elif case != "missing":
        data["token"] = make_token(nonce="n")
        if case == "replayed":
            rate_limits.put("nonce:n", now + 600)
        elif case == "per_ip":
            rate_limits.put(f"ip:iphash-a:{now // 3600}", 20)
        else:
            rate_limits.put(f"day:{now // 86400}", 150)

    response = submit(client, **data)

    assert response.status_code == status
    # Only the hourly limit says when to come back, and the website then waits for it
    wait = {"retry_after": 3600 - now % 3600} if case == "per_ip" else {}
    assert response.json() == {"error": message, **wait}
    assert spawn.kwargs == []


def test_marker_accepts_a_valid_token_once(client, submit, make_token):
    token = make_token()
    assert submit(client, token=token).status_code == 200
    second = submit(client, token=token)
    assert (second.status_code, second.json()) == (401, {"error": USED})


def test_token_is_checked_before_the_file_type(client, submit, secret):
    assert submit(client, filename="a.txt").status_code == 401


@pytest.mark.parametrize("filename, size, status", [("a.txt", 1, 400), ("a.pdf", 200 * 1024 * 1024 + 1, 413)])
def test_rejected_upload_uses_neither_token_nor_quota(
    client, submit, make_token, rate_limits, monkeypatch, filename, size, status
):
    token = make_token()
    with monkeypatch.context() as patch:
        patch.setattr(UploadFile, "size", property(lambda s: size, lambda s, v: None), raising=False)
        assert submit(client, filename=filename, token=token).status_code == status
    assert rate_limits.data == {}
    assert submit(client, token=token).status_code == 200


def test_non_ascii_token_is_a_401_with_cors_headers(client, secret):
    response = client.post(
        "/marker",
        files={"file": ("a.pdf", b"x", "application/pdf")},
        data={"token": "1.2.3.é"},
        headers={"Origin": "https://ilovemd.app"},
    )
    assert (response.status_code, response.json()) == (401, {"error": INVALID})
    assert "access-control-allow-origin" in response.headers


# --- races -------------------------------------------------------------------


def test_verify_token_has_no_side_effects(access, make_token, rate_limits):
    token = make_token()
    assert access.verify_token(token, time.time()) == access.verify_token(token, time.time())
    assert rate_limits.data == {}


@pytest.mark.parametrize(
    "key, seconds, limit, message",
    [("ip:iphash-a", 3600, 20, PER_IP), ("day", 86400, 150, PER_DAY)],
)
def test_stale_counter_cannot_exceed_the_limit(
    check, make_token, clock, rate_limits, monkeypatch, key, seconds, limit, message
):
    counter = f"{key}:{int(clock.now) // seconds}"
    rate_limits.put(counter, limit - 1)
    # Every claim reads the same old value, as concurrent containers would
    stale = dict(rate_limits.data)
    monkeypatch.setattr(rate_limits, "get", lambda k, default=None: stale.get(k, default))
    assert check(make_token()) is None
    assert check(make_token()) == message
    assert rate_limits.data[counter] == limit


def test_stale_counter_moves_on_to_the_next_free_slot(check, make_token, clock, rate_limits, monkeypatch):
    monkeypatch.setattr(rate_limits, "get", lambda k, default=None: default)
    assert check(make_token()) is None
    assert check(make_token()) is None
    assert rate_limits.data[f"day:{int(clock.now) // 86400}"] == 2


def test_full_day_does_not_use_up_an_ip_slot(check, make_token, clock, rate_limits):
    rate_limits.put(f"day:{int(clock.now) // 86400}", 150)
    assert check(make_token()) == PER_DAY
    assert not any(k.startswith("ip:") for k in rate_limits.data)


def test_token_may_expire_during_the_upload(client, submit, make_token, clock, monkeypatch):
    """A large PDF on a slow connection takes longer to upload than a token lives."""
    token = make_token(expires_at=int(clock.now) + 5)
    parse = Request._get_form

    async def slow_upload(self, **limits):
        form = await parse(self, **limits)
        clock.advance(600)
        return form

    monkeypatch.setattr(Request, "_get_form", slow_upload)
    assert submit(client, token=token).status_code == 200
    assert submit(client, token=make_token(expires_at=int(clock.now) - 1)).status_code == 401
