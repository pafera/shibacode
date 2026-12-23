#!/usr/bin/env python3
"""Scripted fake LLM server (stdlib only).

CLI: server.py SCENARIO.json [--port N] [--log requests.jsonl] [--port-file F]
Library: FakeServer(scenario_dict, log_path).start() -> .port, .stop()
"""
import argparse
import hashlib
import json
import os
import select
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dialects  # noqa: E402
import scenario as sc  # noqa: E402

LOG_HEADERS = ("accept", "content-type", "authorization", "x-api-key", "api-key",
               "anthropic-version", "user-agent")


ABORT_WAIT_S = 3.0  # most a dropped stream waits for the client to consume it and close


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "fakellm"

    def log_message(self, *a):
        pass

    # ---- plumbing ----
    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if self.headers.get("Transfer-Encoding", "").lower() == "chunked":
            out = b""
            while True:
                size = int(self.rfile.readline().strip() or b"0", 16)
                if size == 0:
                    self.rfile.readline()
                    return out
                out += self.rfile.read(size)
                self.rfile.readline()
        return self.rfile.read(n) if n else b""

    def _send(self, status, body=b"", ctype="application/json", extra=()):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        for k, v in extra:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)
        self.close_connection = True

    def _record(self, body, served):
        srv = self.server.fake
        rec = {"seq": 0, "method": self.command, "path": self.path,
               "headers": {k: self.headers[k] for k in LOG_HEADERS if self.headers.get(k) is not None},
               "body": body.decode("utf-8", "replace"), "served": served}
        with srv.log_lock:
            srv.seq += 1
            rec["seq"] = srv.seq
            if srv.log_path:
                with open(srv.log_path, "a", encoding="utf-8") as f:
                    f.write(json.dumps(rec, ensure_ascii=False) + "\n")

    def _eof(self):
        r, _, _ = select.select([self.connection], [], [], 0)
        if r:
            try:
                return self.connection.recv(1, socket.MSG_PEEK) == b""
            except OSError:
                return True
        return False

    def _sleep(self, ms):
        end = time.time() + ms / 1000
        while time.time() < end:
            if self._eof():
                return False
            time.sleep(min(0.05, max(0, end - time.time())))
        return True

    def _chunk(self, s):
        b = s.encode()
        self.wfile.write(b"%x\r\n" % len(b) + b + b"\r\n")
        self.wfile.flush()

    def _abort(self):
        """Drop the stream mid-body, deterministically: a FIN is ordered after the data already
        written, so the client reads every sent chunk before it sees the EOF (an immediate RST
        raced its read of the buffered chunks). Then wait for the client to close, and RST."""
        self.close_connection = True
        try:
            self.wfile.flush()
            self.connection.shutdown(socket.SHUT_WR)
        except OSError:
            return
        end = time.time() + ABORT_WAIT_S
        while time.time() < end:
            try:
                r, _, _ = select.select([self.connection], [], [], 0.05)
                if r and not self.connection.recv(4096):
                    break
            except OSError:
                break
        try:
            self.connection.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, b"\x01\x00\x00\x00\x00\x00\x00\x00")
        except OSError:
            pass

    # ---- routes ----
    def do_GET(self):
        self._record(b"", "get")
        p = self.path.split("?")[0]
        model = self.server.fake.model
        if p in ("/v1/models", "/models"):
            return self._send(200, {"object": "list", "data": [
                {"id": model, "object": "model", "created": 0, "owned_by": "fake", "context_length": 65536}]})
        if p == "/props":
            return self._send(200, {"default_generation_settings": {"n_ctx": 65536}, "n_ctx": 65536})
        self._send(404, {"error": {"message": "not found"}})

    def do_POST(self):
        body = self._body()
        p = self.path.split("?")[0]
        if p in dialects.PATH_DIALECT:
            return self._completion(dialects.PATH_DIALECT[p], body)
        self._record(body, "aux")
        if p == "/tokenize":
            try:
                txt = json.loads(body).get("content", "")
            except Exception:
                txt = ""
            return self._send(200, {"tokens": list(range(len(txt.split())))})
        if p == "/v1/embeddings":
            try:
                req = json.loads(body)
            except Exception:
                req = {}
            inp = req.get("input", [])
            inp = [inp] if isinstance(inp, str) else inp
            dim = int(req.get("dimensions") or 8)
            data = []
            for i, t in enumerate(inp):
                h = hashlib.sha256(str(t).encode()).digest()
                data.append({"object": "embedding", "index": i, "embedding": [h[j % 32] / 255 for j in range(dim)]})
            return self._send(200, {"object": "list", "model": self.server.fake.model, "data": data,
                                    "usage": {"prompt_tokens": 1, "total_tokens": 1}})
        if p == "/v1/audio/transcriptions":
            return self._send(200, {"text": "fake transcript"})
        self._send(404, {"error": {"message": "not found"}})

    def _completion(self, dialect, body):
        fake = self.server.fake
        label, rnd, fault = fake.script.route(dialects.user_candidates(dialect, body))
        self._record(body, label + (":fault" if fault and label != "fault" else ""))
        fault = fault or {}
        if fault.get("delay_ms"):
            if not self._sleep(fault["delay_ms"]):
                return
        if label == "fault":
            extra = [("Retry-After", str(fault["retry_after"]))] if "retry_after" in fault else []
            return self._send(fault["status"], fault.get("body", "error"),
                              fault.get("content_type", "text/plain"), extra)
        frames, terminal = dialects.EMITTERS[dialect](rnd, fake.model)
        if dialect == "openai" and not terminal and not fault.get("no_done"):
            frames = frames + [dialects.OPENAI_DONE]
        for _ in range(int(fault.get("malformed", 0))):
            frames.insert(0, "data: {not json\n\n")
        ctype = fault.get("content_type", "text/event-stream")
        if ctype == "application/json":  # non-stream reply to a stream request
            return self._send(200, json.dumps({"id": "fake", "choices": [{"message": {"content": rnd.get("text", "")}}]}))
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Transfer-Encoding", "chunked")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True
        drop = fault.get("drop_after_chunks")
        try:
            if drop == 0:
                return self._abort()
            for i, fr in enumerate(frames):
                self._chunk(fr)
                if drop is not None and i + 1 >= drop:
                    return self._abort()
                if i == 0 and (fault.get("stall") or fault.get("stall_ms")):
                    if not self._sleep(fault.get("stall_ms", 3600_000)):
                        return
                if rnd.get("chunk_delay_ms"):
                    time.sleep(rnd["chunk_delay_ms"] / 1000)
            self.wfile.write(b"0\r\n\r\n")
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass


class FakeServer:
    def __init__(self, scenario, log_path=None, port=0, model="test-model"):
        self.scenario = scenario
        self.script = sc.Script(scenario)
        self.log_path = log_path
        self.log_lock = threading.Lock()
        self.seq = 0
        self.model = model
        self.httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
        self.httpd.daemon_threads = True
        self.httpd.fake = self
        self.port = self.httpd.server_address[1]
        self.thread = None

    def start(self):
        if self.log_path:
            open(self.log_path, "w").close()
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        return self

    def stop(self):
        self.httpd.shutdown()
        self.httpd.server_close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scenario")
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--log")
    ap.add_argument("--port-file")
    a = ap.parse_args()
    s = FakeServer(sc.load(a.scenario), a.log, a.port).start()
    if a.port_file:
        with open(a.port_file, "w") as f:
            f.write(str(s.port))
    print(f"fakellm listening on 127.0.0.1:{s.port}", flush=True)
    try:
        s.thread.join()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
