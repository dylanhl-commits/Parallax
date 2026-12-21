"""Mocked end-to-end market route checks. No provider or AI calls."""
import json
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from market_feed import QuoteCache, SYMBOLS
from serve import dashboard, make_server


class DashboardTests(unittest.TestCase):
    def test_market_and_assistant_launchers(self):
        html, markets = dashboard()
        self.assertEqual(set(markets), {"demo-proxies"})
        for markets_only in (True, False):
            with self.subTest(markets_only=markets_only):
                requests = []

                def fetch(symbols):
                    requests.append(symbols)
                    return {s: {"error": "timeout"} for s in symbols}

                server = make_server(0, html, "secret-which-should-never-appear",
                                     markets={"demo-proxies": QuoteCache(fetch)},
                                     markets_only=markets_only)
                self.addCleanup(server.server_close)
                task = threading.Thread(target=server.serve_forever,
                                        kwargs={"poll_interval": .01}, daemon=True)
                task.start()
                self.addCleanup(task.join)
                self.addCleanup(server.shutdown)
                with urlopen(server.dashboard_url) as response:
                    page = response.read().decode()
                    self.assertIn("connect-src 'self'", page)
                    self.assertIn("Start market updates", page)
                    self.assertNotIn("secret-which-should-never-appear", page)
                    self.assertEqual("window.parallaxVoiceToken=" in page, not markets_only)
                self.assertFalse(requests)
                url = server.dashboard_url + "api/quotes"
                headers = {"X-Parallax": "demo-proxies"}
                for options in ({}, {"X-Parallax": "holdings"},
                                {**headers, "Origin": "https://example.invalid"}):
                    with self.assertRaises(HTTPError) as error:
                        urlopen(Request(url, headers=options))
                    self.assertEqual(error.exception.code, 403)
                self.assertFalse(requests)
                for _ in range(2):
                    with urlopen(Request(url, headers=headers)) as response:
                        body = json.load(response)
                    self.assertEqual(set(body["quotes"]), set(SYMBOLS))
                self.assertEqual(requests, [dict.fromkeys(SYMBOLS, "USD")])


if __name__ == "__main__":
    unittest.main()
