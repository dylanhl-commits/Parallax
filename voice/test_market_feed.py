"""Offline proxy feed tests. All outbound HTTP is mocked."""
from concurrent.futures import ThreadPoolExecutor
from email.utils import formatdate
from io import BytesIO
import json
from threading import Event
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError

import market_feed as feed


NOW = 1_797_550_000


class Response(BytesIO):
    status = 200


def body(**values):
    meta = {"symbol": "VT", "currency": "USD", "regularMarketTime": NOW - 5,
            "regularMarketPrice": 11, "previousClose": 10, "chartPreviousClose": 9,
            "range": "1d", "dataGranularity": "5m"}
    meta.update(values)
    return json.dumps({"chart": {"result": [{"meta": meta}], "error": None}}).encode()


class FeedTests(unittest.TestCase):
    def setUp(self):
        for host, key, value in ((feed, "_retry_at", 0), (feed.time, "time", Mock(return_value=NOW)),
                                 (feed, "build_opener", Mock())):
            p = patch.object(host, key, value)
            p.start()
            self.addCleanup(p.stop)
        self.open = feed.build_opener.return_value.open

    def fetch(self, raw):
        self.open.return_value = Response(raw)
        return feed.fetch_quotes({"VT": "USD"})["VT"]

    def test_fixed_symbols(self):
        self.open.side_effect = lambda req, timeout: Response(
            body(symbol=req.full_url.split("/")[-1].split("?")[0].replace("%3D", "=")))
        result = feed.QuoteCache().get()
        self.assertEqual(set(result["quotes"]), {"VT", "VB", "GOVT", "LQD", "GLD", "GBPUSD=X"})
        self.assertEqual(result["checked"], NOW)
        for symbol, q in result["quotes"].items():
            self.assertEqual(q, {"currency": "USD", "price": 11, "time": NOW - 5, "previous": 10})
        self.assertEqual(self.open.call_count, 6)
        for call in self.open.call_args_list:
            request = call.args[0]
            self.assertTrue(request.full_url.startswith("https://query1.finance.yahoo.com/v8/finance/chart/"))
            self.assertTrue(request.full_url.endswith("?range=1d&interval=5m&includePrePost=false"))
            self.assertIsNone(request.data)
            self.assertEqual(request.get_method(), "GET")
            self.assertLessEqual(call.kwargs["timeout"], feed._REQUEST_TIMEOUT)
        self.assertIsInstance(feed.build_opener.call_args.args[0], feed._NoRedirect)
        self.assertIsNone(feed._NoRedirect().redirect_request(
            request, None, 302, "Found", {}, "https://example.invalid/"))
        self.open.reset_mock()
        rows = feed.fetch_quotes({"VT": "EUR", "GOLD": "USD", "https://example.invalid/": "USD"})
        self.assertTrue(all(q == {"error": "invalid"} for q in rows.values()))
        self.open.assert_not_called()

    def test_invalid_quotes(self):
        for bad in ({"regularMarketTime": NOW + 121}, {"regularMarketTime": -1},
                    {"regularMarketTime": True}, {"regularMarketTime": "yesterday"},
                    {"symbol": "GOVT"}, {"currency": "GBp"},
                    *({"regularMarketPrice": p} for p in
                      [None, "11", 0, -25, True, float("nan"), float("inf")])):
            self.assertEqual(self.fetch(body(**bad)), {"error": "invalid"})
        for data in (b"bad", b"{}", b"[]", b"null", b" " * feed._LIMIT + body()):
            self.assertEqual(self.fetch(data), {"error": "invalid"})
        self.assertEqual(self.fetch(b'{"chart":{"error":{"description":"secret"}}}'),
                         {"error": "unavailable"})
        self.assertEqual(self.fetch(body(previousClose=None))["previous"], 9)
        for opts in ({"range": "5d"}, {"dataGranularity": "1d"}, {"chartPreviousClose": 0}):
            self.assertIsNone(self.fetch(body(previousClose=None, **opts))["previous"])

    def test_fault_isolation(self):
        for exc, message in ((URLError("secret"), "network"), (TimeoutError(), "timeout"),
                             (HTTPError("", 503, "", {}, None), "unavailable"),
                             (HTTPError("", 302, "", {}, None), "unavailable")):
            def respond(req, timeout):
                if "/VB?" in req.full_url:
                    raise exc
                return Response(body())
            self.open.side_effect = respond
            rows = feed.fetch_quotes({"VB": "USD", "VT": "USD"})
            self.assertEqual(rows["VB"], {"error": message})
            self.assertEqual(rows["VT"]["price"], 11)

    def test_rate_limit(self):
        for header, delay in (("600", 600), (formatdate(NOW + 480, usegmt=True), 480),
                              ("invalid", 300), ("3", 300)):
            feed._retry_at = 0
            self.open.reset_mock()
            self.open.side_effect = HTTPError("", 429, "", {"Retry-After": header}, None)
            result = feed.QuoteCache().get()
            self.assertTrue(all(q == {"error": "rate_limited"} for q in result["quotes"].values()))
            self.assertGreaterEqual(result["wait"], delay - 1)
            self.assertLessEqual(self.open.call_count, 4)
            self.open.reset_mock()
            self.assertEqual(feed.fetch_quotes({"VT": "USD"})["VT"], {"error": "rate_limited"})
            self.open.assert_not_called()

    def test_deadline(self):
        stop = Event()
        def delayed(req, timeout):
            stop.wait(1)
            return Response(body())
        self.open.side_effect = delayed
        try:
            with patch.object(feed, "_BUDGET", 0.05):
                rows = feed.fetch_quotes({"VT": "USD"})
                self.assertEqual(rows["VT"], {"error": "timeout"})
        finally:
            stop.set()

    def test_cache_shared_across_tabs(self):
        fetch = Mock(return_value={"VT": {"time": NOW - 10}})
        cache = feed.QuoteCache(fetch)
        with patch.object(feed.time, "monotonic", return_value=0) as clock:
            with ThreadPoolExecutor(max_workers=6) as pool:
                results = list(pool.map(lambda _: cache.get(), range(6)))
            fetch.assert_called_once_with(dict.fromkeys(feed.SYMBOLS, "USD"))
            self.assertTrue(all(x["wait"] == 300 for x in results))
            clock.return_value = 299
            feed.time.time.return_value = NOW + 299
            self.assertEqual(cache.get(), {**results[0], "wait": 1})
            clock.return_value = 300
            feed.time.time.return_value = NOW + 300
            fetch.side_effect = RuntimeError("secret")
            current = cache.get()
            self.assertEqual(fetch.call_count, 2)
            self.assertEqual(current["checked"], NOW + 300)
            self.assertEqual(current["quotes"]["VT"], {"error": "unavailable"})


if __name__ == "__main__":
    unittest.main()
