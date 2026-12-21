import re
import threading
import unittest
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from unittest.mock import patch
from serve import make_server

class SignallingTests(unittest.TestCase):
    def setUp(self):
        self.calls=[]
        def exchange(offer,key,safety):
            self.calls.append((offer,key,safety))
            return b"v=0\r\nanswer"
        self.server=make_server(0,"<html><body>Offline dashboard</body></html>","test-placeholder",exchange)
        self.thread=threading.Thread(target=self.server.serve_forever,kwargs={"poll_interval":.01},daemon=True)
        self.thread.start()
        self.origin=f"http://127.0.0.1:{self.server.server_port}"
        with urlopen(self.origin) as result:
            self.page=result.read().decode()
            self.assertEqual(result.headers["Cache-Control"],"no-store")
        self.token=re.search(r'window.parallaxVoiceToken="([^"]+)"',self.page)[1]
    def tearDown(self):
        self.server.shutdown();self.server.server_close();self.thread.join()
    def post(self,data=b"v=0\r\noffer",origin=None,token=None,path="/voice/session",content="application/sdp"):
        request=Request(self.origin+path,data=data,headers={
            "Origin":self.origin if origin is None else origin,
            "X-Parallax-Voice":self.token if token is None else token,"Content-Type":content})
        with urlopen(request) as result:return result.read()
    def reject(self,code,**kwargs):
        with self.assertRaises(HTTPError) as caught:self.post(**kwargs)
        self.assertEqual(caught.exception.code,code)
    def test_key_and_paths(self):
        self.assertNotIn("test-placeholder",self.page)
        self.assertIn("Offline dashboard",self.page)
        self.reject(403,origin="https://untrusted.invalid")
        self.reject(403,token="bad")
        self.reject(404,path="/other")
        self.reject(415,content="application/json")
        self.reject(400,data=b"bad")
        self.reject(413,data=b"x"*65537)
        self.assertEqual(len(self.calls),0)
        self.assertEqual(self.post(),b"v=0\r\nanswer")
        self.assertEqual(self.calls[0][:2],(b"v=0\r\noffer","test-placeholder"))
        self.reject(429)
    def test_no_arbitrary_files(self):
        with self.assertRaises(HTTPError) as caught:urlopen(self.origin+"/.env")
        self.assertEqual(caught.exception.code,404)


    def test_aggregate_schema_and_routes(self):
        import json
        options = {"content": "application/json", "path": "/ai/analyse"}
        def send(context):
            return self.post(data=json.dumps({"question":"risk", "context":context}).encode(), **options)
        with patch("serve.assist.analyse", return_value={"text":"ok"}) as analyse:
            for invalid in [{"source":"snapshot", "raw": [1000]}, {"source":"snapshot","model":"other"},
                            {"source":"synthetic","annualVolatility":float("nan")}, {"source":"snapshot","years":True}]:
                with self.assertRaises(HTTPError) as error:
                    send(invalid)
                self.assertEqual(error.exception.code, 400)
            analyse.assert_not_called()
            self.assertEqual(json.loads(send(None)), {"text":"ok"})
            valid = {"source":"snapshot","asOf":"2026-12-15","annualVolatility":.05}
            self.assertEqual(json.loads(send(valid)), {"text":"ok"})
            analyse.assert_called_with("risk", valid, "test-placeholder")
        with patch("serve.assist.illustrate", return_value={"image":"sample"}) as image:
            options["path"]="/ai/illustrate"
            self.reject(400, data=b'{"prompt":"a","context":{}}', **options)
            image.assert_not_called()
            self.assertEqual(json.loads(self.post(data=b'{"prompt":"a"}',**options)), {"image":"sample"})
        with patch("serve.assist.transcribe", return_value={"text":"ok"}) as transcribe:
            request=Request(self.origin+"/ai/transcribe", data=b"audio", headers={
                "Origin":self.origin,"X-Parallax-Voice":self.token,
                "Content-Type":"application/octet-stream","X-Audio-Format":"mp3"})
            with urlopen(request) as response:
                self.assertEqual(json.load(response), {"text":"ok"})
            transcribe.assert_called_once_with(b"audio","mp3","test-placeholder")
        with patch("serve.exchange_translation",return_value=b"v=0 translated"):
            self.reject(400,path="/voice/translate?language=other")
            self.assertEqual(self.post(path="/voice/translate?language=fr"), b"v=0 translated")

    def test_no_key(self):
        server=make_server(0,"<body></body>","")
        task=threading.Thread(target=server.serve_forever,kwargs={"poll_interval":.01},daemon=True)
        task.start()
        try:
            with urlopen(server.dashboard_url) as response:
                page=response.read().decode()
            self.assertIn('"configured": false',page)
            token=re.search(r'window.parallaxVoiceToken="([^"]+)"',page)[1]
            req=Request(server.dashboard_url+"ai/analyse", data=b'{}', headers={
                "Origin":server.dashboard_url[:-1],"X-Parallax-Voice":token,"Content-Type":"application/json"})
            with self.assertRaises(HTTPError) as failure:
                urlopen(req)
            self.assertEqual(failure.exception.code,503)
        finally:
            server.shutdown();server.server_close();task.join()


if __name__=="__main__":unittest.main()
