"""Fixed public proxy quotes for the optional synthetic dashboard.

Only these six instruments are queried. Provider timestamps and the cache's
own check time are separate. Use only where access is permitted.
"""
from concurrent.futures import ThreadPoolExecutor, wait
from email.utils import parsedate_to_datetime
from http.client import HTTPException
import json
import math
from threading import Lock
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import build_opener, HTTPRedirectHandler, Request


_URL = "https://query1.finance.yahoo.com/v8/finance/chart/"
_LIMIT = 256 * 1024
SYMBOLS = ("VT", "VB", "GOVT", "LQD", "GLD", "GBPUSD=X")
_REFRESH = 300
_BUDGET = 25.0
_REQUEST_TIMEOUT = 12.0
_POOL = ThreadPoolExecutor(max_workers=4, thread_name_prefix="quotes")
_LOCK = Lock()
_retry_at = 0.0


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _pause(retry_after):
    """Honour Retry-After (delay or HTTP date) across refreshes in this process."""
    global _retry_at
    delay = _REFRESH
    if retry_after:
        try:
            value = retry_after.strip()
            seconds = int(value) if value.isdigit() else (
                parsedate_to_datetime(value).timestamp() - time.time()
            )
            delay = max(delay, float(seconds)) if math.isfinite(seconds) else delay
        except (ValueError, TypeError, OSError, OverflowError):
            pass
    with _LOCK:
        _retry_at = max(_retry_at, time.monotonic() + delay)


def _price(value):
    return type(value) in (int, float) and 0 < value < 1e15 and math.isfinite(value)


def _parse(body, ticker, currency):
    chart = json.loads(body)["chart"]
    if chart.get("error") or not chart.get("result"):
        return {"error": "unavailable"}
    result, = chart["result"]
    meta = result["meta"]
    price, stamp = meta["regularMarketPrice"], meta["regularMarketTime"]
    if (meta["symbol"] != ticker or meta["currency"] != currency
            or not _price(price) or type(stamp) is not int
            or not 946684800 <= stamp <= time.time() + 120):
        return {"error": "invalid"}
    # chartPreviousClose is for the *start* of the requested chart. It only
    # represents the previous session when the response covers a single day.
    one_day = meta.get("range", "1d") == "1d" and meta.get("dataGranularity", "5m") == "5m"
    previous = meta.get("previousClose")
    if not _price(previous) and one_day:
        previous = meta.get("chartPreviousClose")
    return {"currency": currency, "price": price, "time": stamp,
            "previous": previous if _price(previous) else None}


def _fetch(ticker, currency, deadline):
    if ticker not in SYMBOLS or currency != "USD":
        return {"error": "invalid"}
    with _LOCK:
        if time.monotonic() < _retry_at:
            return {"error": "rate_limited"}
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        return {"error": "timeout"}
    url = _URL + quote(ticker, safe="") + "?range=1d&interval=5m&includePrePost=false"
    request = Request(url, headers={"User-Agent": "Parallax/1.0", "Accept": "application/json"})
    try:
        with build_opener(_NoRedirect()).open(request, timeout=min(_REQUEST_TIMEOUT, remaining)) as response:
            if response.status != 200:
                return {"error": "unavailable"}
            body = response.read(_LIMIT + 1)
        if len(body) > _LIMIT:
            return {"error": "invalid"}
        return _parse(body, ticker, currency)
    except HTTPError as exc:
        with exc:
            if exc.code == 429:
                _pause((exc.headers or {}).get("Retry-After"))
                return {"error": "rate_limited"}
            return {"error": "timeout" if exc.code in (408, 504) else "unavailable"}
    except URLError as exc:
        return {"error": "timeout" if isinstance(exc.reason, TimeoutError) else "network"}
    except TimeoutError:
        return {"error": "timeout"}
    except (HTTPException, OSError):
        return {"error": "network"}
    except (AttributeError, IndexError, KeyError, OverflowError, RecursionError,
            TypeError, ValueError):
        return {"error": "invalid"}


def fetch_quotes(symbols):
    """Return one quote or short error per symbol, without per-symbol retries.

    A shared pool bounds concurrency even if an OS resolver or slow upstream
    outlives a batch. Never wait on a worker beyond the common deadline.
    """
    deadline = time.monotonic() + _BUDGET
    jobs = {key: _POOL.submit(_fetch, key, currency, deadline)
            for key, currency in symbols.items()}
    done, pending = wait(jobs.values(), timeout=max(0, deadline - time.monotonic()))
    for job in pending:
        job.cancel()
    return {key: job.result() if job in done else {"error": "timeout"}
            for key, job in jobs.items()}


class QuoteCache:
    """One in-memory batch per launcher, shared across concurrent tabs."""

    def __init__(self, fetch=fetch_quotes):
        self.fetch = fetch
        self.lock = Lock()
        self.batch = None
        self.due = 0

    def get(self):
        with self.lock:
            if self.batch is None or time.monotonic() >= self.due:
                try:
                    prices = self.fetch(dict.fromkeys(SYMBOLS, "USD"))
                except Exception:
                    # Never expose network details or re-date a cached quote.
                    prices = {s: {"error": "unavailable"} for s in SYMBOLS}
                self.batch = {"checked": int(time.time()), "quotes": prices}
                with _LOCK:
                    self.due = max(time.monotonic() + _REFRESH, _retry_at)
            return dict(self.batch, wait=max(0, math.ceil(self.due - time.monotonic())))
