#!/usr/bin/env python3
"""Stdlib-only mock LSP server: Content-Length framed JSON-RPC on stdio.

Default replies equal examples/lsp-mock-server.rs (31386db8). Flags are port-only; see README.md.
"""
import argparse
import json
import sys
import time

CAPS = {
    "textDocumentSync": 1,
    "definitionProvider": True,
    "referencesProvider": True,
    "hoverProvider": True,
    "documentSymbolProvider": True,
    "workspaceSymbolProvider": True,
    "renameProvider": True,
}


def rng(a, b, c, d):
    return {"start": {"line": a, "character": b}, "end": {"line": c, "character": d}}


def dbg_str(s):
    return "None" if s is None else "Some(%s)" % json.dumps(s)


def dbg_int(i):
    return "None" if i is None else "Some(%d)" % i


class Server:
    def __init__(self, a):
        self.a = a
        self.out = sys.stdout.buffer

    def write(self, body):
        payload = json.dumps(body, separators=(",", ":"), sort_keys=True, ensure_ascii=False).encode()
        self.out.write(b"Content-Length: %d\r\n\r\n" % len(payload) + payload)
        self.out.flush()

    def reply(self, rid, result):
        self.write({"jsonrpc": "2.0", "id": rid, "result": result})

    def publish(self, uri, message):
        if self.a.publish_uri:
            uri = self.a.publish_uri
        self.write({"jsonrpc": "2.0", "method": "textDocument/publishDiagnostics", "params": {
            "uri": uri,
            "diagnostics": [{"range": rng(0, 0, 0, 1), "severity": 1, "message": message, "code": "E0001"}],
        }})

    def request(self, rid, method):
        a = self.a
        if method == "initialize":
            if a.exit_on_init:
                sys.stderr.write("oops")
                sys.exit(3)
            if not a.hang_init:
                self.reply(rid, {"capabilities": CAPS})
        elif method == "shutdown":
            self.reply(rid, None)
        elif method == "textDocument/definition":
            self.reply(rid, [{"uri": "file:///mock/result.rs", "range": rng(5, 0, 5, 10)}])
        elif method == "textDocument/references":
            self.reply(rid, [
                {"uri": "file:///mock/ref1.rs", "range": rng(1, 2, 1, 5)},
                {"uri": "file:///mock/ref2.rs", "range": rng(3, 4, 3, 7)},
            ])
        elif method == "textDocument/hover":
            self.reply(rid, {"contents": {
                "kind": "markdown",
                "value": "**Mock hover**\n\nType: `i32`\n\nDocumentation for mock."}})
        elif method == "textDocument/documentSymbol":
            self.reply(rid, [{
                "name": "MockStruct", "kind": 23, "range": rng(0, 0, 10, 0), "selectionRange": rng(0, 0, 0, 10),
                "children": [{"name": "mock_field", "kind": 8,
                              "range": rng(1, 4, 1, 20), "selectionRange": rng(1, 4, 1, 14)}],
            }])
        elif method == "workspace/symbol":
            self.reply(rid, [{
                "name": "mock_search_result", "kind": 12,
                "location": {"uri": "file:///mock/found.rs", "range": rng(0, 4, 0, 22)},
                "containerName": "mock_mod",
            }])
        elif method == "textDocument/rename":
            uri = "file://" + a.rename_file if a.rename_file else "file:///mock/rename_target.rs"
            self.reply(rid, {"changes": {uri: [{"range": rng(0, 4, 0, 7), "newText": "renamed"}]}})
        elif method == "textDocument/prepareCallHierarchy" and a.call_hierarchy:
            self.reply(rid, [self.hier_item("mock_target", "file:///mock/target.rs")])
        elif method == "callHierarchy/incomingCalls" and a.call_hierarchy:
            self.reply(rid, [
                {"from": self.hier_item("mock_caller_a", "file:///mock/a.rs"), "fromRanges": [rng(1, 2, 1, 5)]},
                {"from": self.hier_item("mock_caller_b", "file:///mock/b.rs"), "fromRanges": [rng(2, 2, 2, 5)]},
            ])
        elif method == "textDocument/codeAction" and a.code_actions is not None:
            self.reply(rid, json.loads(a.code_actions))
        else:
            self.unhandled(method, rid)

    def hier_item(self, name, uri):
        return {"name": name, "kind": 12, "uri": uri, "range": rng(0, 0, 3, 1), "selectionRange": rng(0, 3, 0, 14)}

    def notification(self, method, msg, rid):
        a = self.a
        uri = (msg.get("params") or {}).get("textDocument", {}).get("uri")
        if method == "initialized":
            return
        if method == "textDocument/didOpen":
            uri = (msg.get("params") or {}).get("textDocument", {}).get("uri") if isinstance(
                (msg.get("params") or {}).get("textDocument"), dict) else None
            if isinstance(uri, str) and not a.no_diagnostics:
                self.publish(uri, "mock: found a test error")
        elif method == "textDocument/didClose":
            return
        elif method in ("textDocument/didChange", "textDocument/didSave") and a.diagnostics_on_change:
            if isinstance(uri, str):
                self.publish(uri, "mock: changed")
        elif method == "exit":
            sys.exit(0)
        else:
            self.unhandled(method, rid)

    def unhandled(self, method, rid):
        sys.stderr.write("mock server: unhandled method=%s id=%s\n" % (dbg_str(method), dbg_int(rid)))
        sys.stderr.flush()


def read_body(stdin, n):
    data = b""
    while len(data) < n:
        chunk = stdin.read(n - len(data))
        if not chunk:
            sys.stderr.write("short read\n")
            sys.exit(101)
        data += chunk
    return data


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-diagnostics", action="store_true")
    ap.add_argument("--diagnostics-on-change", action="store_true")
    ap.add_argument("--hang-init", action="store_true")
    ap.add_argument("--exit-on-init", action="store_true")
    ap.add_argument("--stop-reading-after", type=int)
    ap.add_argument("--call-hierarchy", action="store_true")
    ap.add_argument("--code-actions")
    ap.add_argument("--rename-file")
    ap.add_argument("--publish-uri")
    ap.add_argument("--log")
    a = ap.parse_args()
    srv = Server(a)
    stdin = sys.stdin.buffer
    frames = 0
    while True:
        clen = None
        while True:
            line = stdin.readline()
            if not line:
                return
            text = line.rstrip(b"\r\n")
            if not text:
                break
            key, sep, val = text.partition(b":")
            if sep and key.lower() == b"content-length":
                v = val.strip()
                clen = int(v) if v.isdigit() else None
        if clen is None:
            sys.stderr.write("missing Content-Length\n")
            sys.exit(101)
        raw = read_body(stdin, clen)
        try:
            msg = json.loads(raw)
        except ValueError:
            sys.stderr.write("invalid JSON\n")
            sys.exit(101)
        if a.log:
            with open(a.log, "ab") as f:
                f.write(raw + b"\n")
        method = msg.get("method") if isinstance(msg, dict) else None
        method = method if isinstance(method, str) else None
        rid = msg.get("id") if isinstance(msg, dict) else None
        rid = rid if isinstance(rid, int) and not isinstance(rid, bool) else None
        if rid is not None and method is not None:
            srv.request(rid, method)
        elif method is not None:
            srv.notification(method, msg, rid)
        else:
            srv.unhandled(method, rid)
        frames += 1
        if a.stop_reading_after is not None and frames >= a.stop_reading_after:
            while True:
                time.sleep(3600)


if __name__ == "__main__":
    main()
