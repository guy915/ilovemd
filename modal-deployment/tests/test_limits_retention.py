"""The GPU-time limits, and how long results are kept."""

import time
import types

import pytest

DAY_TIME = (
    "The free converter has used up its time for today. Please try again tomorrow, "
    "or use your own Datalab API key."
)
MONTH_TIME = (
    "The free converter has used up its time for this month. Please try again next month, "
    "or use your own Datalab API key."
)
HOUR = 3600
TTL = 6 * HOUR
RESULT = {"success": True, "markdown": "m"}


def keys(clock):
    month = time.strftime("%Y-%m", time.gmtime(clock.now))
    return f"gpu-seconds:day:{int(clock.now) // 86400}", f"gpu-seconds:month:{month}"


# --- GPU time -----------------------------------------------------------------

@pytest.mark.parametrize(
    "which, limit, message", [(0, 3 * HOUR, DAY_TIME), (1, 10 * HOUR, MONTH_TIME)]
)
def test_time_limit(check, make_token, clock, rate_limits, which, limit, message):
    key = keys(clock)[which]
    rate_limits.put(key, limit - 1)
    assert check(make_token()) is None
    rate_limits.put(key, limit)
    rejected = make_token(nonce="late")
    before = dict(rate_limits.data)
    assert check(rejected) == message
    # No slot was taken
    assert rate_limits.data == {**before, "nonce:late": int(clock.now) + 600}


def test_month_is_reported_before_day(check, make_token, clock, rate_limits):
    for key in keys(clock):
        rate_limits.put(key, 20 * HOUR)
    assert check(make_token()) == MONTH_TIME


def test_time_limit_is_a_429(client, submit, make_token, clock, rate_limits, spawn):
    rate_limits.put(keys(clock)[0], 6 * HOUR)
    response = submit(client, token=make_token())
    assert (response.status_code, response.json()) == (429, {"error": DAY_TIME})
    assert spawn.kwargs == []


@pytest.fixture
def start(client, submit, spawn):
    def start():
        request_id = submit(client).json()["request_id"]
        return request_id, spawn.calls[-1]

    return start


@pytest.fixture
def timer():
    """The GpuClock's time, moved only by the test."""
    return types.SimpleNamespace(now=0.0)


@pytest.fixture
def make_clock(access, rate_limits, timer):
    def make_clock(interval=3600):
        return access.GpuClock(rate_limits, interval=interval, timer=lambda: timer.now)

    return make_clock


def totals(rate_limits, clock):
    return [rate_limits.data.get(key) for key in keys(clock)]


def test_overlapping_conversions_are_counted_once(make_clock, timer, clock, rate_limits):
    gpu = make_clock()
    gpu.__enter__()
    timer.now = 10
    gpu.__enter__()
    timer.now = 30
    gpu.__exit__(None, None, None)
    assert totals(rate_limits, clock) == [None, None]
    timer.now = 50
    gpu.__exit__(None, None, None)
    assert totals(rate_limits, clock) == [50, 50]
    # The time between conversions is not counted
    timer.now = 1000
    with gpu:
        timer.now = 1005
    assert totals(rate_limits, clock) == [55, 55]


def test_running_conversion_is_counted(make_clock, timer, clock, rate_limits, wait_for):
    gpu = make_clock(interval=0.001)
    with gpu:
        timer.now = 100
        wait_for(lambda: totals(rate_limits, clock) == [100, 100])
        timer.now = 130
    assert totals(rate_limits, clock) == [130, 130]


def test_failed_conversion_is_counted(make_clock, timer, clock, rate_limits):
    with pytest.raises(RuntimeError, match="boom"), make_clock():
        timer.now = 20
        raise RuntimeError("boom")
    assert totals(rate_limits, clock) == [20, 20]


def test_dict_failure_does_not_reach_the_conversion(make_clock, rate_limits, monkeypatch, capsys):
    def broken(*args, **kwargs):
        raise RuntimeError("Dict is down")

    monkeypatch.setattr(rate_limits, "put", broken)
    with make_clock():
        pass
    assert "Dict is down" in capsys.readouterr().out


def test_one_gpu_clock_per_container(modal_app):
    assert modal_app.gpu_clock() is modal_app.gpu_clock()


# --- retention ----------------------------------------------------------------


def test_expired_result_is_not_found(client, start, clock):
    request_id, call = start()
    call.finish(RESULT)
    clock.advance(TTL)
    assert client.get(f"/status/{request_id}").status_code == 200
    clock.advance(1)
    assert client.get(f"/status/{request_id}").status_code == 404
    assert client.post(f"/cancel/{request_id}").status_code == 404
