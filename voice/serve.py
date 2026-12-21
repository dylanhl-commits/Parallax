"""Optional local Parallax assistant. No credentials or conversations on disk."""
import argparse
import getpass
import hmac
import json
import math
import os
from pathlib import Path
import re
import secrets
import sys
import threading
import time
import webbrowser
from http.client import HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPRedirectHandler

import assist
from market_feed import QuoteCache
from translation import exchange_translation, LANGUAGES

HERE = Path(__file__).resolve().parent
MODEL = "gpt-realtime-2.1"
API = "https://api.openai.com/v1/realtime/calls"
MAX_BODY = 65536

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def exchange(offer, key, safety_id):
    boundary = secrets.token_hex(24)
    session = json.dumps({
        "type": "realtime", "model": MODEL, "output_modalities": ["audio"],
        "max_output_tokens": 512,
        "audio": {"input": {"transcription": {"model": "gpt-4o-mini-transcribe"},
                            "turn_detection": {"type": "semantic_vad"}},
                  "output": {"voice": "marin"}},
        "instructions": "You are Parallax's read-only financial modelling assistant. "
                        "Use tools for portfolio calculations. Explain assumptions and uncertainty. "
                        "Never claim to execute trades or change holdings. No personalised trade instructions."
    }).encode()
    body = b"".join(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'.encode()
        + value + b"\r\n" for name, value in (("sdp", offer), ("session", session))
    ) + f"--{boundary}--\r\n".encode()
    req = Request(API, data=body, headers={
        "Authorization": "Bearer " + key, "OpenAI-Safety-Identifier": safety_id,
        "Content-Type": "multipart/form-data; boundary=" + boundary}, method="POST")
    with build_opener(NoRedirect()).open(req, timeout=30) as result:
        answer = result.read(MAX_BODY + 1)
        if len(answer) > MAX_BODY or not answer.startswith(b"v=0"):
            raise ValueError("Invalid answer")
        return answer


def render(source, token, configured=False):
    # Add the client only in memory. The standalone dashboard keeps its offline policy.
    source = source.replace("img-src data:;", "img-src data:; connect-src 'self'; media-src blob:;", 1)
    script = "\n".join((HERE / name).read_text(encoding="utf-8")
                       for name in ("adapter.js", "translation.js", "panel.js", "client.js"))
    css = (HERE / "panel.css").read_text(encoding="utf-8")
    if "</script" in (script + css).lower() or source.count("</body>") != 1:
        raise ValueError("Unexpected dashboard markup")
    settings = {"configured": configured, "css": css, "extensions": list(assist.AUDIO_TYPES),
                "maxAudio": assist.MAX_AUDIO, "maxQuestion": assist.MAX_QUESTION,
                "maxPrompt": assist.MAX_PROMPT}
    insert = ('<script>window.parallaxVoiceToken=' + json.dumps(token) +
              ';\n(() => {\nconst options=' + json.dumps(settings) + ';\n' + script + '\n})();</script>')
    return source.replace("</body>", insert + "</body>").encode()


# No arbitrary objects, portfolio records, labels or free-form strings in attachments.
RATIOS = {"annualVolatility", "annualDrift", "equityWeight", "bondWeight",
          "equityAnnualVolatility", "portfolioAnnualVolatility", "p05Ratio",
          "medianRatio", "p95Ratio", "lossProbability", "expectedShortfallRatio"}
MODELS = ("GBM", "Heston", "Merton", "Bates", "GARCH", "EGARCH")


def check_metrics(data):
    if data is None:
        return
    if not isinstance(data, dict) or data.get("source") not in ("synthetic", "snapshot"):
        raise ValueError
    for name, value in data.items():
        if name == "source":
            continue
        if name == "model" and value in MODELS:
            continue
        if name == "asOf" and isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            continue
        if name == "years" and type(value) is int and value in (1, 3, 5, 10):
            continue
        if name == "paths" and type(value) is int and 0 < value <= 1_000_000:
            continue
        if name in RATIOS and type(value) in (int, float) and -100 < value < 100 and math.isfinite(value):
            continue
        raise ValueError


def payload(body, fields):
    data = json.loads(body)
    if not isinstance(data, dict) or set(data) != set(fields):
        raise ValueError
    return data


def make_server(port, html, key, exchange_fn=exchange, *, markets=None, markets_only=False):
    token = secrets.token_urlsafe(32)
    safety = secrets.token_hex(32)
    if markets_only:
        key = ""
        page = html.replace("img-src data:;", "img-src data:; connect-src 'self';", 1).encode()
    else:
        page = render(html, token, bool(key))
    prefix = "/" + secrets.token_hex(16) + "/" if markets else "/"
    # Bound expensive in-flight work even when two tabs share this server.
    slots = threading.BoundedSemaphore(2)
    cooldown = {}
    guard = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def reply(self, code, body, content_type="text/plain; charset=utf-8"):
            self.send_response(code)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Permissions-Policy", "microphone=(self), camera=()")
            self.send_header("Content-Security-Policy",
                             "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
                             "connect-src 'self'; img-src data: blob:; media-src blob:; base-uri 'none'; "
                             "frame-ancestors 'none'; form-action 'none'")
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def valid_origin(self, post=False):
            host = f"127.0.0.1:{self.server.server_port}"
            origin = self.headers.get_all("Origin", [])
            return (self.headers.get_all("Host") == [host]
                    and (origin == ["http://" + host] or (not post and not origin))
                    and self.headers.get("Sec-Fetch-Site") in (None, "none", "same-origin"))

        def do_GET(self):
            if not self.valid_origin():
                return self.reply(403, b"Loopback only")
            if self.path == prefix:
                return self.reply(200, page, "text/html; charset=utf-8")
            if markets and self.path == prefix + "api/quotes":
                scopes = self.headers.get_all("X-Parallax", [])
                if len(scopes) != 1 or scopes[0] not in markets:
                    return self.reply(403, b"Invalid quote scope")
                data = markets[scopes[0]].get()
                return self.reply(200, json.dumps(data, allow_nan=False).encode(), "application/json")
            self.reply(404, b"Not found")

        def do_POST(self):
            if markets_only:
                return self.reply(404, b"Not found")
            supplied = self.headers.get_all("X-Parallax-Voice", [])
            if (not self.valid_origin(post=True) or len(supplied) != 1 or
                    not hmac.compare_digest(supplied[0].encode(), token.encode())):
                return self.reply(403, b"Forbidden")
            route, _, query = self.path.partition("?")
            live = route in ("/voice/session", "/voice/translate")
            if route == "/voice/translate":
                if not query.startswith("language=") or query[9:] not in LANGUAGES:
                    return self.reply(400, b"Unsupported language")
            elif query or route not in ("/voice/session", "/ai/analyse", "/ai/transcribe", "/ai/illustrate"):
                return self.reply(404, b"Not found")
            audio = route == "/ai/transcribe"
            kind = "application/sdp" if live else "application/octet-stream" if audio else "application/json"
            if self.headers.get_content_type() != kind or "Transfer-Encoding" in self.headers:
                return self.reply(415, b"Unexpected content type")
            limit = MAX_BODY if live else assist.MAX_AUDIO if audio else 160_000
            lengths = self.headers.get_all("Content-Length", [])
            if len(lengths) != 1 or not re.fullmatch(r"[0-9]{1,9}", lengths[0]) or not 0 < int(lengths[0]) <= limit:
                return self.reply(413, b"Check the recording or request size")
            if not key:
                return self.reply(503, b"Restart with --ask-key to enable OpenAI requests.")
            if not slots.acquire(blocking=False):
                return self.reply(429, b"Two requests are running. Wait for one to finish.")
            try:
                self.connection.settimeout(15)
                body = self.rfile.read(int(lengths[0]))
                if len(body) != int(lengths[0]) or (live and not body.startswith(b"v=0")):
                    raise ValueError
                if live:
                    with guard:
                        if time.monotonic() < cooldown.get(route, 0):
                            return self.reply(429, b"Wait ten seconds before reconnecting.")
                        cooldown[route] = time.monotonic() + 10
                    if route == "/voice/session":
                        answer = exchange_fn(body, key, safety)
                    else:
                        answer = exchange_translation(body, key, safety, query[9:])
                    return self.reply(200, answer, "application/sdp")
                if audio:
                    extension = self.headers.get("X-Audio-Format", "")
                    result = assist.transcribe(body, extension, key)
                elif route == "/ai/analyse":
                    data = payload(body, ("question", "context"))
                    check_metrics(data["context"])
                    result = assist.analyse(data["question"], data["context"], key)
                else:
                    result = assist.illustrate(payload(body, ("prompt",))["prompt"], key)
                self.reply(200, json.dumps(result, allow_nan=False).encode(), "application/json")
            except HTTPError as error:
                error.close()
                messages = {401: b"Check the project key and restart Parallax.",
                            403: b"Check the project's model permissions.",
                            429: b"Check API credits and rate limits, then try again."}
                self.reply(502, messages.get(error.code, f"OpenAI rejected the request (HTTP {error.code}).".encode()))
            except (ValueError, RecursionError):
                self.reply(400, b"Check the submitted data and try again.")
            except (OSError, HTTPException, RuntimeError):
                self.reply(502, b"No usable OpenAI result. Check your connection and API access.")
            finally:
                slots.release()

    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.dashboard_url = f"http://127.0.0.1:{server.server_port}{prefix}"
    return server


def dashboard():
    # The portable file on disk stays entirely offline.
    demo = HERE.parent / "demo"
    html = (demo / "Parallax-Demo.html").read_text(encoding="utf-8")
    script = (demo / "markets.js").read_text(encoding="utf-8")
    if "</script" in script.lower() or html.count("</body>") != 1:
        raise ValueError("Unexpected market script or dashboard markup")
    html = html.replace("</body>", "<script>" + script + "</script></body>")
    return html, {"demo-proxies": QuoteCache()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765, help="Use 0 for an available port")
    parser.add_argument("--ask-key", action="store_true", help="Prompt securely if no key is configured")
    parser.add_argument("--markets-only", action="store_true", help="Enable market controls without AI")
    parser.add_argument("--open", action="store_true", help="Open the dashboard in your default browser")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("Invalid port")
    key = os.environ.pop("OPENAI_API_KEY", "").strip()
    if args.markets_only:
        key = ""
    elif args.ask_key and not key:
        if not sys.stdin.isatty():
            parser.error("Use a terminal for the hidden key prompt or omit --ask-key.")
        key = getpass.getpass("OpenAI API key (press Enter for local preview): ").strip()
    if key and (not key.isascii() or not key.isprintable() or " " in key):
        parser.error("Invalid key format")
    try:
        html, markets = dashboard()
        server = make_server(args.port, html, key, markets=markets, markets_only=args.markets_only)
    except OSError:
        parser.error("Check your dashboard files and try --port 0 for a free port.")
    print("Open", server.dashboard_url, flush=True)
    print("Select Start market updates on the dashboard to use the public proxy feed.")
    if not args.markets_only:
        print("OpenAI tools available on demand." if key else "Local preview only. No API key entered.")
    print("Press Ctrl-C to stop.")
    with server:
        if args.open:
            threading.Timer(0.2, webbrowser.open, args=(server.dashboard_url,)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
