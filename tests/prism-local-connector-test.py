"""Offline integration tests for the Python companion, with a fake local Ollama."""
import importlib.util
import json
import threading
import unittest
from pathlib import Path
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer

path=Path(__file__).resolve().parents[1]/"public"/"downloads"/"prism-local-connector.py"
spec=importlib.util.spec_from_file_location("prism_connector",path)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class ConnectorTest(unittest.TestCase):
    def setUp(self):
        self.original=m.ollama_json
        self.calls=[]
        def fake(path,body=None,timeout=120):
            self.calls.append((path,body))
            if path=="/api/tags":return {"models":[{"name":"prism:latest"}]}
            return {"message":{"content":"local answer"}}
        m.ollama_json=fake
        self.server=ThreadingHTTPServer(("127.0.0.1",0),m.handler_factory(m.ORIGIN,"test-token","prism:latest"))
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
    def tearDown(self):
        self.server.shutdown();self.server.server_close();m.ollama_json=self.original
    def req(self,method,path,origin=m.ORIGIN,token="test-token",body=None):
        conn=HTTPConnection("127.0.0.1",self.server.server_port,timeout=3)
        headers={"Origin":origin,"X-Prism-Pairing":token,"Content-Type":"application/json"}
        conn.request(method,path,body=json.dumps(body) if body is not None else None,headers=headers)
        res=conn.getresponse();output=(res.status,res.getheader("Access-Control-Allow-Origin"),res.read());conn.close();return output
    def test_auth_and_scope(self):
        self.assertEqual(self.req("GET","/status",origin="https://untrusted.example")[0],403)
        self.assertEqual(self.req("GET","/status",token="wrong")[0],403)
        self.assertEqual(self.req("GET","/unknown")[0],404)
        self.assertEqual(len(self.calls),0)
        status,origin,raw=self.req("GET","/status");self.assertEqual(status,200);self.assertEqual(origin,m.ORIGIN);self.assertTrue(json.loads(raw)["installed"])
    def test_chat_is_fixed_and_validated(self):
        self.assertEqual(self.req("POST","/chat",body={"model":"other","prompt":"hello"})[0],400)
        self.assertEqual(self.req("POST","/chat",body={"model":"prism:latest","prompt":"hello","tools":[]})[0],400)
        status,_,raw=self.req("POST","/chat",body={"model":"prism:latest","prompt":"hello"})
        self.assertEqual(status,200);self.assertEqual(json.loads(raw)["response"],"local answer")
        self.assertEqual(self.calls[-1][0],"/api/chat");self.assertFalse(self.calls[-1][1]["stream"])
    def test_preflight(self):
        self.assertEqual(self.req("OPTIONS","/chat")[0],204)
        self.assertEqual(self.req("OPTIONS","/chat",origin="https://untrusted.example")[0],403)
if __name__=="__main__":unittest.main()
