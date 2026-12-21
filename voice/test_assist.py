"""Offline checks for the three one-shot assistant tools."""
import base64
from email.parser import BytesParser
from io import BytesIO
import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import assist


class AssistantTools(unittest.TestCase):
    def setUp(self):
        patcher = patch.object(assist, "build_opener")
        self.opener = patcher.start()
        self.addCleanup(patcher.stop)
        self.send = self.opener.return_value.open
        self.key = "test-only"

    def reply(self, payload):
        self.send.return_value = BytesIO(json.dumps(payload).encode())

    def request(self, endpoint):
        req = self.send.call_args.args[0]
        self.assertEqual(req.full_url, "https://api.openai.com/v1/" + endpoint)
        self.assertEqual(req.get_method(), "POST")
        self.assertEqual(req.get_header("Authorization"), "Bearer " + self.key)
        self.assertNotIn(self.key.encode(), req.data)
        self.assertIsNone(self.opener.call_args.args[0].redirect_request())
        return req

    def test_analysis_parses_messages_and_limits_what_is_returned(self):
        self.reply({"status": "completed", "output": [
            {"type": "reasoning", "content": [{"type": "output_text", "text": "omit"}]},
            {"type": "message", "content": [{"type": "output_text", "text": "A"},
                                            {"type": "output_text", "text": "B"}]}],
            "usage": {"input_tokens": 10, "output_tokens": 4, "irrelevant": "omit"}})
        result = assist.analyse("Explain", {"equityWeight": .6}, self.key)
        self.assertEqual(result, {"text": "A\nB", "model": "gpt-6.3-astra",
                                  "usage": {"input_tokens": 10, "output_tokens": 4}})
        body = json.loads(self.request("responses").data)
        self.assertFalse(body["store"])
        self.assertNotIn("tools", body)
        self.assertEqual(json.loads(body["input"]), {"question": "Explain", "metrics": {"equityWeight": .6}})

    def test_transcription_neutral_filename_and_duration(self):
        self.reply({"text": "revenue", "usage": {"type": "duration", "seconds": 12.3}})
        data = b"\x00\xff\x00audio"
        result = assist.transcribe(data, ".M4A", self.key)
        self.assertEqual(result, {"text": "revenue", "model": "gpt-transcribe", "usage": {"seconds": 12.3}})
        request = self.request("audio/transcriptions")
        message = BytesParser().parsebytes(
            b"Content-Type: " + request.get_header("Content-type").encode() + b"\r\n\r\n" + request.data)
        model, audio = message.get_payload()
        self.assertEqual(model.get_payload(), "gpt-transcribe")
        self.assertEqual(audio.get_filename(), "recording.m4a")
        self.assertEqual(audio.get_payload(decode=True), data)

    def test_illustration(self):
        image = base64.b64encode(b"\x89PNG\r\n\x1a\nmock").decode()
        self.reply({"data": [{"b64_json": image}], "usage": {"output_tokens": 402}})
        result = assist.illustrate("wind turbines", self.key)
        self.assertEqual(result, {"image": image, "model": "gpt-image-2.6-sunburst",
                                  "usage": {"output_tokens": 402}})
        body = json.loads(self.request("images/generations").data)
        self.assertIn("wind turbines", body["prompt"])
        self.assertNotIn("metrics", body)
        self.assertEqual(body["output_format"], "png")

    def test_bad_requests_do_not_leave_the_machine(self):
        for question, context in [
            (" ", None), ("x" * 32001, None), ("a", []), ("a", {"bad": float("nan")}),
            ("a", {"huge": "x" * 8200})]:
            with self.assertRaises(ValueError):
                assist.analyse(question, context, self.key)
        for extension in ("wav\r\nfield", "unknown", None, "../mp3"):
            with self.assertRaises(ValueError):
                assist.transcribe(b"x", extension, self.key)
        with patch.object(assist, "MAX_AUDIO", 5), self.assertRaises(ValueError):
            assist.transcribe(b"123456", "mp3", self.key)
        with self.assertRaises(ValueError):
            assist.illustrate("a" * 2001, self.key)
        self.send.assert_not_called()

    def test_malformed_or_oversized_replies_are_rejected(self):
        for response in [{"status": "incomplete"}, {"output": []}, {"error": "private data"}]:
            self.reply(response)
            with self.assertRaises(RuntimeError):
                assist.analyse("Q", None, self.key)
        for image in ("<script>", "Zm9v", ""):
            self.reply({"data": [{"b64_json": image}]})
            with self.assertRaises(RuntimeError):
                assist.illustrate("a", self.key)
        self.send.return_value = BytesIO(b"x" * 2_000_001)
        with self.assertRaises(RuntimeError):
            assist.transcribe(b"x", "wav", self.key)

    def test_error_body_and_message_are_not_forwarded(self):
        self.send.side_effect = HTTPError("https://example.invalid", 429, self.key, {}, BytesIO(b"private"))
        with self.assertRaises(HTTPError) as caught:
            assist.analyse("Q", None, self.key)
        self.assertEqual(caught.exception.code, 429)
        self.assertNotIn(self.key, str(caught.exception))
        self.assertEqual(caught.exception.read(), b"")


if __name__ == "__main__":
    unittest.main()
