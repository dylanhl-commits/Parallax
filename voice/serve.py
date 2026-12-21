"""Optional single-user loopback voice launcher. No dependencies or stored credentials."""
import argparse
import hmac
import json
import os
from pathlib import Path
import secrets
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.request import Request, urlopen, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError, URLError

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
        + value + b"\r\n" for name, value in (( "sdp", offer), ("session", session))
    ) + f"--{boundary}--\r\n".encode()
    req = Request(API, data=body, headers={
        "Authorization": "Bearer " + key, "OpenAI-Safety-Identifier": safety_id,
        "Content-Type": "multipart/form-data; boundary=" + boundary}, method="POST")
    with build_opener(NoRedirect()).open(req, timeout=30) as result:
        answer = result.read(MAX_BODY + 1)
        if len(answer) > MAX_BODY or not answer.startswith(b"v=0"):
            raise ValueError("Invalid answer")
        return answer

def render(source, token):
    # Only the served copy gains same-origin signalling. The offline build remains untouched.
    source = source.replace("img-src data:;", "img-src data:; connect-src 'self'; media-src blob:;", 1)
    scripts = "\n".join((HERE / name).read_text(encoding="utf-8") for name in ("adapter.js", "client.js"))
    if "</script" in scripts.lower():
        raise ValueError("Unexpected script terminator")
    insert = '<script>window.parallaxVoiceToken=' + json.dumps(token) + ';\n' + scripts + '</script>'
    if source.count("</body>") != 1:
        raise ValueError("Unexpected dashboard markup")
    return source.replace("</body>", insert + "</body>").encode()

def make_server(port, html, key, exchange_fn=exchange):
    token = secrets.token_urlsafe(32)
    safety = secrets.token_hex(32)
    page = render(html, token)
    next_session = 0.0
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
            self.end_headers()
            self.wfile.write(body)
        def valid_host(self):
            return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"
        def do_GET(self):
            if not self.valid_host():
                return self.reply(403, b"Loopback only")
            if self.path == "/":
                return self.reply(200, page, "text/html; charset=utf-8")
            return self.reply(404, b"Not found")
        def do_POST(self):
            nonlocal next_session
            origin = f"http://127.0.0.1:{self.server.server_port}"
            if not self.valid_host() or self.headers.get("Origin") != origin or not hmac.compare_digest(
                self.headers.get("X-Parallax-Voice", ""), token):
                return self.reply(403, b"Forbidden")
            if self.path != "/voice/session":
                return self.reply(404, b"Not found")
            if self.headers.get_content_type() != "application/sdp":
                return self.reply(415, b"Expected SDP")
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = 0
            if not 0 < length <= MAX_BODY:
                return self.reply(413, b"Invalid offer size")
            self.connection.settimeout(10)
            offer = self.rfile.read(length)
            if not offer.startswith(b"v=0") or len(offer) != length:
                return self.reply(400, b"Invalid SDP")
            if not key:
                return self.reply(503, b"Set OPENAI_API_KEY in the launcher environment")
            if time.monotonic() < next_session:
                return self.reply(429, b"Wait ten seconds between connection attempts")
            next_session = time.monotonic() + 10
            try:
                answer = exchange_fn(offer, key, safety)
            except HTTPError as e:
                return self.reply(502, f"OpenAI rejected session (HTTP {e.code})".encode())
            except (URLError, OSError, ValueError):
                return self.reply(502, b"Unable to establish OpenAI session")
            self.reply(200, answer, "application/sdp")
    return HTTPServer(("127.0.0.1", port), Handler)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    root = HERE.parent
    dashboard = root / "demo/Parallax-Demo.html"
    if not dashboard.is_file():
        dashboard = root / "Parallax.html"
    server = make_server(args.port, dashboard.read_text(encoding="utf-8"), os.getenv("OPENAI_API_KEY", ""))
    print(f"Open http://127.0.0.1:{server.server_port}/ — Ctrl-C to stop. Voice is opt-in.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()

if __name__ == "__main__":
    main()
