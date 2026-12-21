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
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True)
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

if __name__=="__main__":unittest.main()
