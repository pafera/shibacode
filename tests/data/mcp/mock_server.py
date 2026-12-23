#!/usr/bin/env python3
"""A stdlib-only MCP server for tests: newline-delimited JSON-RPC on stdio, or
Streamable HTTP with --http. Behaviour is switched by argv flags so one file
serves every MCP test. See README.md for the flag list.
"""
import argparse
import json
import os
import sys
import threading
import time

PROTOCOL_VERSION = "2025-03-26"

TOOL = {
    "name": "mock_tool",
    "description": "a mock tool",
    "inputSchema": {"type": "object", "properties": {"text": {"type": "string"}}},
}

TOOL_2 = {
    "name": "mock_tool_2",
    "description": "a second mock tool",
    "inputSchema": {"type": "object", "properties": {"text": {"type": "string"}}},
}

RESOURCES = [
    {
        "uri": "resource://mock/text",
        "name": "text",
        "mimeType": "text/plain",
    },
    {
        "uri": "resource://mock/blob",
        "name": "blob",
        "mimeType": "application/octet-stream",
    },
]

PROMPTS = [
    {
        "name": "greet",
        "description": "say hi",
        "arguments": [{"name": "name", "description": "who to greet", "required": True}],
    }
]


class State:
    def __init__(self, args):
        self.args = args
        self.list_changed_sent = False
        self.tools = [TOOL]
        self.session_id = None
        self.requests_seen = 0
        self.expired_once = False
        self.slow_calls = 0
        self.sessions = 0
        self.log = []
        self.delays = {}
        for d in args.delay:
            m, _, ms = d.rpartition("=")
            self.delays[m] = int(ms)
        if args.no_desc:
            self.tools = [{"name": "mock_tool", "inputSchema": TOOL["inputSchema"]}]


ARGS = None
STATE = None


def log_err(msg):
    sys.stderr.write(msg + "\n")
    sys.stderr.flush()


def result(mid, res):
    return {"jsonrpc": "2.0", "id": mid, "result": res}


def error(mid, code, message):
    return {"jsonrpc": "2.0", "id": mid, "error": {"code": code, "message": message}}


def initialize_result():
    return {
        "protocolVersion": PROTOCOL_VERSION,
        "capabilities": {"tools": {}, "prompts": {}},
        "serverInfo": {"name": "mock-server", "version": "1.0.0"},
    }


def call_tool_result(params):
    name = (params or {}).get("name")
    arguments = (params or {}).get("arguments") or {}
    if name == "fail":
        return {"content": [{"type": "text", "text": "boom"}], "isError": True}
    if name == "echo":
        return {
            "content": [{"type": "text", "text": json.dumps(arguments)}],
            "isError": False,
        }
    return {"content": [{"type": "text", "text": "mock response"}], "isError": False}


def prompt_get_result(params):
    name = (params or {}).get("name")
    arguments = (params or {}).get("arguments") or {}
    who = arguments.get("name", "")
    return {
        "description": "say hi",
        "messages": [
            {
                "role": "user",
                "content": {"type": "text", "text": "hello " + who},
            }
        ],
    }


def read_resource_result(params):
    uri = (params or {}).get("uri", "")
    if uri.endswith("/blob"):
        return {
            "contents": [
                {
                    "uri": uri,
                    "mimeType": "application/octet-stream",
                    "blob": "aGVsbG8=",
                }
            ]
        }
    return {
        "contents": [
            {"uri": uri, "mimeType": "text/plain", "text": "hello from mock"}
        ]
    }


def handle(msg):
    """Return a list of reply dicts (empty for notifications)."""
    method = msg.get("method")
    mid = msg.get("id")
    params = msg.get("params")
    is_request = mid is not None and method is not None

    if is_request and ARGS.exit_on == method:
        log_err("exiting on " + method)
        sys.exit(4)
    if is_request and ARGS.error_on == method:
        return [error(mid, -32000, "forced error")]
    if method == "initialize":
        if ARGS.hang_init:
            return []
        if ARGS.exit_on_init:
            log_err("oops")
            sys.stdout.flush()
            sys.exit(3)
        return [result(mid, initialize_result())]
    if method is None or method.startswith("notifications/"):
        return []
    if method == "ping":
        return [result(mid, {})]
    if method == "tools/list":
        return [result(mid, {"tools": STATE.tools})]
    if method == "tools/call":
        ping_text = None
        if ARGS.ping_during_call is not None and ARGS.http is None:
            # Send a server->client request first and wait for its reply; the call's text says
            # whether the reply carried the same id and a result (Rust's pinging mock).
            pid = ARGS.ping_during_call
            if pid.lstrip("-").isdigit():
                pid = int(pid)
            req = {"jsonrpc": "2.0", "id": pid, "method": "ping"}
            emit(req)
            line = read_line()
            if line is None:
                sys.exit(0)
            try:
                reply = json.loads(line)
            except Exception:
                reply = {}
            ok = reply.get("id") == pid and "result" in reply
            ping_text = "pong" if ok else "bad-ping-reply"
        if ARGS.huge_line_mb and not STATE.slow_calls:
            STATE.slow_calls += 1
            pad = "x" * (ARGS.huge_line_mb * 1024 * 1024)
            sys.stdout.write(pad + "\n")
            sys.stdout.flush()
        call = call_tool_result(params)
        if ping_text is not None:
            call = {"content": [{"type": "text", "text": ping_text}], "isError": False}
        out = [result(mid, call)]
        if ARGS.list_changed and not STATE.list_changed_sent:
            STATE.list_changed_sent = True
            STATE.tools = [TOOL, TOOL_2]
            out.append(
                {"jsonrpc": "2.0", "method": "notifications/tools/list_changed"}
            )
        return out
    if method == "resources/list":
        return [result(mid, {"resources": RESOURCES})]
    if method == "resources/read":
        return [result(mid, read_resource_result(params))]
    if method == "prompts/list":
        return [result(mid, {"prompts": PROMPTS})]
    if method == "prompts/get":
        return [result(mid, prompt_get_result(params))]
    if method == "shutdown":
        # A notification (no id) gets no reply.
        return [result(mid, {})] if is_request else []
    if method == "exit":
        if ARGS.ignore_exit:
            return []
        sys.exit(0)
    if is_request:
        return [error(mid, -32601, "Method not found")]
    return []


def emit(obj):
    sys.stdout.write(json.dumps(obj, separators=(",", ":")) + "\n")
    sys.stdout.flush()


_BARRIER_DONE = False


def barrier():
    """Once: drop a marker in --barrier-dir, wait (max 30 s) until --barrier-n markers exist."""
    global _BARRIER_DONE
    if not ARGS.barrier_dir or _BARRIER_DONE:
        return
    _BARRIER_DONE = True
    open(os.path.join(ARGS.barrier_dir, "b%d" % os.getpid()), "w").close()
    end = time.time() + 30
    while time.time() < end and len(os.listdir(ARGS.barrier_dir)) < ARGS.barrier_n:
        time.sleep(0.01)


def pre_delay(msg):
    """Delay only frames that expect a reply (a notification gets no response)."""
    if msg.get("id") is None or msg.get("method") is None:
        return
    barrier()
    if ARGS.slow_ms:
        time.sleep(ARGS.slow_ms / 1000.0)
    ms = STATE.delays.get(msg.get("method"))
    if ms:
        time.sleep(ms / 1000.0)


def read_line():
    line = sys.stdin.readline()
    if line == "":
        return None
    return line


def serve_stdio():
    while True:
        line = read_line()
        if line is None:
            return 0
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception:
            continue
        if ARGS.stderr_kb:
            sys.stderr.write("e" * (ARGS.stderr_kb * 1024))
            sys.stderr.flush()
        # A notification is not delayed: a `--slow-ms` server would otherwise cost an extra sleep
        # per connect, which the concurrency test measures.
        pre_delay(msg)
        for reply in handle(msg):
            emit(reply)


def serve_http(port):
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    # The real port is only known after bind(), so the handler reads it through a cell rather than
    # closing over the argument: `--http 0` would otherwise advertise `127.0.0.1:0` in its own
    # metadata and every discovery fetch would hang connecting to port 0.
    bound = [port]

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def do_POST(self):
            length = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(length) if length else b""
            try:
                msg = json.loads(body.decode("utf-8"))
            except Exception:
                msg = {}
            if ARGS.oauth and self.path.split("?")[0] == "/token":
                self._json(200, {"access_token": "fresh", "expires_in": 3600})
                return
            method = msg.get("method")
            sid_in = self.headers.get("Mcp-Session-Id")
            if ARGS.redirect:
                self.send_response(307)
                self.send_header("Location", "/redirected")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            # A fresh `initialize` starts a new session: it resets the expiry budget and is not
            # itself counted. `expired_once` keeps the 404 path to a single firing, so the
            # client's re-initialize and replay both succeed.
            if method == "initialize":
                STATE.requests_seen = 0
            else:
                STATE.requests_seen += 1
            tag = "%s@%s" % (method, sid_in or "-")
            expire = (
                ARGS.expire_session_after is not None
                and STATE.session_id
                and not STATE.expired_once
                and STATE.requests_seen >= ARGS.expire_session_after
            )
            if expire:
                STATE.expired_once = True
                STATE.session_id = None
            # A session id the server no longer knows is a 404 (the spec's "session gone").
            stale = method != "initialize" and sid_in and sid_in != STATE.session_id
            if expire or stale:
                STATE.log.append(tag + "!404")
                self.send_response(404)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            STATE.log.append(tag)
            if ARGS.require_bearer:
                got = self.headers.get("Authorization") or ""
                if got != "Bearer " + ARGS.require_bearer:
                    meta = (
                        'Bearer resource_metadata="http://127.0.0.1:%d/.well-known/oauth-protected-resource"'
                        % bound[0]
                    )
                    self.send_response(401)
                    self.send_header("WWW-Authenticate", meta)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
            pre_delay(msg)
            replies = handle(msg)
            if ARGS.huge_body_mb and replies:
                replies = [result(msg.get("id"), {"pad": "x" * (ARGS.huge_body_mb * 1024 * 1024)})]
            if method == "initialize" and replies:
                STATE.sessions += 1
                STATE.session_id = "s%d" % STATE.sessions
            payload = "".join(json.dumps(r) + "\n" for r in replies).encode("utf-8")
            sse = ARGS.sse or ARGS.sse_split
            # A notification (no id) is accepted, not answered.
            accepted = msg.get("id") is None
            self.send_response(202 if accepted else 200)
            if sse:
                self.send_header("Content-Type", "text/event-stream")
            else:
                self.send_header("Content-Type", "application/json")
            if STATE.session_id:
                self.send_header("Mcp-Session-Id", STATE.session_id)
            if sse:
                frames = b""
                for l in payload.split(b"\n"):
                    if not l:
                        continue
                    if ARGS.sse_split:
                        text = l.decode("utf-8")
                        k = text.index(",") + 1
                        frames += (
                            b"event: message\ndata: " + text[:k].encode("utf-8")
                            + b"\ndata: " + text[k:].encode("utf-8") + b"\n\n"
                        )
                    else:
                        frames += b"event: message\ndata: " + l + b"\n\n"
                payload = frames
            if accepted:
                payload = b""
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            self.wfile.flush()

        def do_GET(self):
            path = self.path.split("?")[0]
            base = "http://127.0.0.1:%d" % bound[0]
            if ARGS.oauth and path == "/.well-known/oauth-protected-resource":
                self._json(
                    200,
                    {
                        "resource": base + "/",
                        "authorization_servers": [base],
                    },
                )
                return
            if ARGS.oauth and path == "/custom/pr":
                self._json(200, {"authorization_servers": [base + "/as"]})
                return
            if ARGS.oauth and path == "/as/.well-known/oauth-authorization-server":
                self._json(
                    200,
                    {
                        "authorization_endpoint": base + "/as/authorize",
                        "token_endpoint": base + "/as/token",
                    },
                )
                return
            if ARGS.oauth and path == "/.well-known/oauth-authorization-server":
                self._json(
                    200,
                    {
                        "issuer": base,
                        "authorization_endpoint": (
                            "file:///System/Applications/Calculator.app"
                            if ARGS.oauth_file_authorize
                            else base + "/authorize"
                        ),
                        "token_endpoint": base + "/token",
                        "registration_endpoint": base + "/register",
                    },
                )
                return
            if path == "/__log":
                self._json(200, STATE.log)
                return
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def _json(self, status, obj):
            payload = json.dumps(obj).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            self.wfile.flush()

    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    real = srv.server_address[1]
    bound[0] = real
    sys.stdout.write("PORT=%d\n" % real)
    sys.stdout.flush()
    srv.serve_forever()
    return 0


def main():
    global ARGS, STATE
    p = argparse.ArgumentParser()
    p.add_argument("--no-desc", action="store_true")
    p.add_argument("--stderr-kb", type=int, default=0)
    p.add_argument("--ping-during-call", default=None)
    p.add_argument("--list-changed", action="store_true")
    p.add_argument("--hang-init", action="store_true")
    p.add_argument("--exit-on-init", action="store_true")
    p.add_argument("--garbage", action="store_true")
    p.add_argument("--huge-line-mb", type=int, default=0)
    p.add_argument("--slow-ms", type=int, default=0)
    p.add_argument("--barrier-dir", default=None)
    p.add_argument("--barrier-n", type=int, default=0)
    p.add_argument("--http", type=int, default=None)
    p.add_argument("--sse", action="store_true")
    p.add_argument("--require-bearer", default=None)
    p.add_argument("--expire-session-after", type=int, default=None)
    p.add_argument("--oauth", action="store_true")
    p.add_argument("--oauth-file-authorize", action="store_true")
    p.add_argument("--pidfile", "--pid-file", default=None)
    p.add_argument("--exit-on", default=None)
    p.add_argument("--error-on", default=None)
    p.add_argument("--delay", action="append", default=[])
    p.add_argument("--ignore-exit", action="store_true")
    p.add_argument("--sse-split", action="store_true")
    p.add_argument("--redirect", action="store_true")
    p.add_argument("--huge-body-mb", type=int, default=0)
    ARGS = p.parse_args()
    STATE = State(ARGS)
    if ARGS.pidfile:
        with open(ARGS.pidfile + ".tmp", "w") as f:
            f.write(str(os.getpid()))
        os.rename(ARGS.pidfile + ".tmp", ARGS.pidfile)
    if ARGS.garbage:
        # Stay alive after the bad frame, so a client that fails to kill us leaks a live child.
        sys.stdout.write("garbage\n")
        sys.stdout.flush()
        return serve_stdio()
    if ARGS.http is not None:
        return serve_http(ARGS.http)
    return serve_stdio()


if __name__ == "__main__":
    sys.exit(main())
