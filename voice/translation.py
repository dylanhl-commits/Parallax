"""WebRTC signalling for live interpretation. Both credentials stay on the server."""

import json
from urllib.request import HTTPRedirectHandler, Request, build_opener

LANGUAGES = frozenset({"en", "fr", "de", "es", "it", "pt", "ja"})
BASE_URL = "https://api.openai.com/v1/realtime/translations/"
MAX_BYTES = 65536


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def exchange_translation(offer: bytes, key: str, safety_id: str, language: str) -> bytes:
    """Exchange an SDP offer for an answer using a single-use translation secret."""
    if language not in LANGUAGES or not key or not offer.startswith(b"v=0") or len(offer) > MAX_BYTES:
        raise ValueError("Invalid translation request")
    opener = build_opener(_NoRedirect())

    def post(path, body, headers):
        request = Request(BASE_URL + path, data=body, headers=headers, method="POST")
        with opener.open(request, timeout=20) as response:
            raw = response.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("Oversized translation response")
        return raw

    config = {"session": {"model": "gpt-realtime-translate", "audio": {"output": {"language": language}}}}
    data = json.loads(post("client_secrets", json.dumps(config).encode(), {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + key,
        "OpenAI-Safety-Identifier": safety_id,
    }))
    secret = data.get("value") if isinstance(data, dict) else None
    if not isinstance(secret, str) or not secret or not secret.isascii() or not secret.isprintable():
        raise ValueError("Missing translation credential")
    answer = post("calls", offer, {
        "Content-Type": "application/sdp",
        "Authorization": "Bearer " + secret,
    })
    if not answer.startswith(b"v=0"):
        raise ValueError("Invalid translation SDP")
    return answer
