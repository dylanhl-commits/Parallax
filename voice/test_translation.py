"""Exercise both signalling steps with a fake OpenAI transport."""
import io
import json
import unittest
from unittest.mock import patch

import translation


class TranslationTests(unittest.TestCase):
    @patch("translation.build_opener")
    def test_webrtc_exchange(self, build):
        offer, answer = b"v=0\r\nsource", b"v=0\r\nremote"
        send = build.return_value.open
        send.side_effect = [io.BytesIO(b'{"value":"short-lived"}'), io.BytesIO(answer)]
        self.assertEqual(translation.exchange_translation(offer, "placeholder", "user", "ja"), answer)
        first, second = [call.args[0] for call in send.call_args_list]
        self.assertEqual(first.full_url, translation.BASE_URL + "client_secrets")
        self.assertEqual(first.get_header("Authorization"), "Bearer placeholder")
        config = json.loads(first.data)["session"]
        self.assertEqual(config, {"model": "gpt-realtime-translate", "audio": {"output": {"language": "ja"}}})
        self.assertEqual(second.full_url, translation.BASE_URL + "calls")
        self.assertEqual(second.get_header("Authorization"), "Bearer short-lived")
        self.assertEqual(second.get_header("Content-type"), "application/sdp")
        self.assertEqual(second.data, offer)

    @patch("translation.build_opener")
    def test_validation_before_requests(self, build):
        for offer, lang in [(b"v=0", "unknown"), (b"not SDP", "fr"),
                            (b"v=0" + bytes(translation.MAX_BYTES), "en")]:
            with self.assertRaises(ValueError):
                translation.exchange_translation(offer, "placeholder", "user", lang)
        build.assert_not_called()

    @patch("translation.build_opener")
    def test_invalid_upstream(self, build):
        for responses in [[b"{}"], [b'{"value":""}'], [b'{"value":"test"}', b"oops"],
                          [b'{"value":"test"}', b"v=0" + bytes(translation.MAX_BYTES)]]:
            build.return_value.open.side_effect = [io.BytesIO(data) for data in responses]
            with self.assertRaises(ValueError):
                translation.exchange_translation(b"v=0", "placeholder", "user", "de")


if __name__ == "__main__":
    unittest.main()
