"""Loopback-only static app and consent-gated OpenAI review endpoint."""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from socket import timeout as SocketTimeout

from .narrative import NarrativeError
from .review_service import generate_review, validate_request
from .sales_review import generate_sales_review, validate_sales

WEB_DIR = Path(__file__).resolve().parents[1] / "web"
MAX_REQUEST = 32 * 1024
MIMES = {
    "/copilot.html":"text/html; charset=utf-8",
    "/copilot-engine.js":"text/javascript; charset=utf-8",
    "/copilot-review.js":"text/javascript; charset=utf-8",
    "/copilot-app.js":"text/javascript; charset=utf-8",
    "/copilot.css":"text/css; charset=utf-8",
    "/planning.html":"text/html; charset=utf-8",
    "/planning-app.js":"text/javascript; charset=utf-8",
    "/planning-engine.js":"text/javascript; charset=utf-8",
    "/planning.css":"text/css; charset=utf-8",
    "/crm.html":"text/html; charset=utf-8",
    "/crm-app.js":"text/javascript; charset=utf-8",
    "/crm-engine.js":"text/javascript; charset=utf-8",
    "/crm-demo.js":"text/javascript; charset=utf-8",
    "/crm.css":"text/css; charset=utf-8",
    "/app.js":"text/javascript; charset=utf-8",
    "/engine.js":"text/javascript; charset=utf-8",
    "/xlsx.js":"text/javascript; charset=utf-8",
    "/review.js":"text/javascript; charset=utf-8",
    "/demo-data.js":"text/javascript; charset=utf-8",
    "/styles.css":"text/css; charset=utf-8",
    "/demo-financials.csv":"text/csv; charset=utf-8",
    "/demo-financials.xlsx":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data:; connect-src 'self'; object-src 'none'; "
       "base-uri 'none'; form-action 'none'; font-src 'self'; frame-ancestors 'none'")


def unique_object(pairs):
    result = {}
    for k, v in pairs:
        if k in result:
            raise ValueError("Duplicate JSON key.")
        result[k] = v
    return result


class ReviewServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port: int, model: str | None, api_key: str | None,
                 max_requests: int = 10, opener=None):
        super().__init__(("127.0.0.1", port), ReviewHandler)
        self.model, self.api_key, self.max_requests = model, api_key, max_requests
        self.opener = opener
        self.attempts = 0
        self.guard = threading.Lock()

    @property
    def origin(self):
        return f"http://127.0.0.1:{self.server_port}"


class ReviewHandler(BaseHTTPRequestHandler):
    server: ReviewServer

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def log_message(self, format, *args):
        # No request paths, filenames, financial payloads or provider errors logged.
        return

    def _host_ok(self):
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def _headers(self, status, mime, length):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Connection", "close")
        self.end_headers()

    def _send(self, status, mime, body):
        self._headers(status,mime,len(body))
        try:
            self.wfile.write(body)
        except (OSError, BrokenPipeError):
            pass  # Browser abandoned a response. No retry.

    def _json(self, status, value):
        self._send(status,"application/json; charset=utf-8",json.dumps(value,ensure_ascii=True).encode("utf-8"))

    def _reject(self,status,message):
        self._json(status,{"error":message})

    def do_GET(self):
        if not self._host_ok():
            return self._reject(403,"Loopback Host required.")
        if self.path=="/api/status":
            return self._json(200,{"enabled":bool(self.server.model and self.server.api_key),
                                   "model":self.server.model if self.server.api_key else None,
                                   "request_limit":self.server.max_requests})
        if self.path in {"/","/index.html","/copilot.html"}:
            content=(WEB_DIR/("copilot.html" if self.path=="/copilot.html" else "index.html")).read_text("utf-8")
            content=content.replace("connect-src 'none'","connect-src 'self'",1)
            content=content.replace("<title>","<meta name=\"financial-ai-local\" content=\"enabled\">\n<title>",1)
            return self._send(200,"text/html; charset=utf-8",content.encode("utf-8"))
        # Only versioned static assets may have this exact cache-busting query.
        path = self.path
        for version in ("?v=20261220-ai1", "?v=20261220-crm1", "?v=20261220-plan1", "?v=20261220-copilot1"):
            if path.endswith(version):
                path = path.removesuffix(version)
                break
        if path not in MIMES:
            return self._reject(404,"Not found.")
        return self._send(200,MIMES[path],(WEB_DIR/path[1:]).read_bytes())

    def do_POST(self):
        if not self._host_ok():
            return self._reject(403,"Loopback Host required.")
        if self.path not in {"/api/review","/api/sales-review"}:
            return self._reject(404,"Not found.")
        if self.headers.get("Origin")!=self.server.origin or self.headers.get("X-Financial-Review")!="1" or self.headers.get("Sec-Fetch-Site","same-origin")!="same-origin":
            return self._reject(403,"Same-origin review request required.")
        if self.headers.get_content_type()!="application/json" or self.headers.get("Transfer-Encoding"):
            return self._reject(415,"JSON request required.")
        try:
            length=int(self.headers.get("Content-Length",""))
        except ValueError:
            return self._reject(411,"Valid Content-Length required.")
        if not 1<=length<=MAX_REQUEST:
            return self._reject(413,"Review request exceeds size limit.")
        try:
            body=self.rfile.read(length)
            if len(body)!=length: raise ValueError("Incomplete body.")
            payload=json.loads(body.decode("utf-8"),object_pairs_hook=unique_object)
            (validate_sales if self.path=="/api/sales-review" else validate_request)(payload)
        except (ValueError, UnicodeError, SocketTimeout, RecursionError):
            return self._reject(400,"Invalid or unconsented review request; no data sent to provider.")
        if not self.server.model or not self.server.api_key:
            return self._reject(503,"OpenAI is not configured on this local server.")
        if not self.server.guard.acquire(blocking=False):
            return self._reject(429,"Another review is in progress.")
        try:
            if self.server.attempts>=self.server.max_requests:
                return self._reject(429,"Local session request limit reached. Restart the server to reset it.")
            self.server.attempts+=1
            try:
                generate = generate_sales_review if self.path=="/api/sales-review" else generate_review
                result=generate(payload,self.server.model,self.server.api_key,self.server.opener)
            except NarrativeError:
                return self._reject(502,"No verified AI review returned. The offline report is unchanged.")
            except Exception:
                return self._reject(502,"AI review failed. The offline report is unchanged.")
            return self._json(200,result)
        finally:
            self.server.guard.release()


def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--port",type=int,default=8765)
    p.add_argument("--enable-ai",action="store_true",help="Enable consent-gated external OpenAI calls.")
    p.add_argument("--model",default=os.environ.get("OPENAI_MODEL"))
    p.add_argument("--max-requests",type=int,default=10,help="Maximum provider attempts per server session (default 10).")
    args=p.parse_args(argv)
    if not 1<=args.port<=65535 or not 1<=args.max_requests<=100:
        p.error("Port must be 1–65535 and max-requests 1–100.")
    model=key=None
    if args.enable_ai:
        model=args.model;key=os.environ.get("OPENAI_API_KEY","").strip()
        if not model or not re.fullmatch(r"[A-Za-z0-9_.:-]{1,100}",model) or not key:
            p.error("With --enable-ai, set OPENAI_API_KEY and supply a valid --model or OPENAI_MODEL.")
    try:
        with ReviewServer(args.port,model,key,args.max_requests) as server:
            print(f"Open {server.origin}/ in your browser.",flush=True)
            print("AI enabled; each request requires consent and may incur API charges." if model else "Offline mode; no OpenAI requests.",flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        return 0
    except OSError:
        print("Unable to bind the local server. Choose another port.",file=sys.stderr)
        return 2
    return 0


if __name__=="__main__":
    raise SystemExit(main())
