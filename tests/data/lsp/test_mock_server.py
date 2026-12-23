"""Tests for mock_server.py: each reply equals the Rust example's body (examples/lsp-mock-server.rs)."""
import json
import os
import subprocess
import tempfile
import time
import unittest

MOCK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mock_server.py")


def frame(body):
    body = json.dumps(body, separators=(",", ":"), sort_keys=True, ensure_ascii=False).encode()
    return b"Content-Length: %d\r\n\r\n" % len(body) + body


def req(id_, method, params=None):
    msg = {"jsonrpc": "2.0", "id": id_, "method": method}
    if params is not None:
        msg["params"] = params
    return msg


def note(method, params=None):
    msg = {"jsonrpc": "2.0", "method": method}
    if params is not None:
        msg["params"] = params
    return msg


def parse_frames(out):
    frames = []
    while out:
        head, sep, rest = out.partition(b"\r\n\r\n")
        assert sep, "frame header not terminated"
        n = int(head.split(b":", 1)[1])
        frames.append(json.loads(rest[:n]))
        out = rest[n:]
    return frames


def run(args, msgs, timeout=10):
    data = b"".join(m if isinstance(m, bytes) else frame(m) for m in msgs)
    p = subprocess.Popen([MOCK, *args], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    out, err = p.communicate(data, timeout=timeout)
    return out, err.decode(), p.returncode


INIT_CAPS = {
    "textDocumentSync": 1,
    "definitionProvider": True,
    "referencesProvider": True,
    "hoverProvider": True,
    "documentSymbolProvider": True,
    "workspaceSymbolProvider": True,
    "renameProvider": True,
}


class DefaultReplies(unittest.TestCase):
    def test_mock_is_executable(self):
        self.assertTrue(os.access(MOCK, os.X_OK))

    def test_initialize_replies_with_the_rust_capabilities(self):
        out, _, rc = run([], [req(1, "initialize", {})])
        self.assertEqual(rc, 0)
        self.assertEqual(parse_frames(out), [{"jsonrpc": "2.0", "id": 1, "result": {"capabilities": INIT_CAPS}}])

    def test_reply_header_counts_utf8_bytes_of_the_body(self):
        out, _, _ = run([], [req(1, "shutdown")])
        head, _, body = out.partition(b"\r\n\r\n")
        self.assertEqual(head, b"Content-Length: %d" % len(body))

    def test_shutdown_replies_null_result(self):
        out, _, _ = run([], [req(2, "shutdown")])
        self.assertEqual(parse_frames(out), [{"jsonrpc": "2.0", "id": 2, "result": None}])

    def test_definition_references_and_hover_replies_match_rust(self):
        out, _, _ = run([], [
            req(3, "textDocument/definition"),
            req(4, "textDocument/references"),
            req(5, "textDocument/hover"),
        ])
        self.assertEqual(parse_frames(out), [
            {"jsonrpc": "2.0", "id": 3, "result": [{"uri": "file:///mock/result.rs", "range": {
                "start": {"line": 5, "character": 0}, "end": {"line": 5, "character": 10}}}]},
            {"jsonrpc": "2.0", "id": 4, "result": [
                {"uri": "file:///mock/ref1.rs", "range": {
                    "start": {"line": 1, "character": 2}, "end": {"line": 1, "character": 5}}},
                {"uri": "file:///mock/ref2.rs", "range": {
                    "start": {"line": 3, "character": 4}, "end": {"line": 3, "character": 7}}}]},
            {"jsonrpc": "2.0", "id": 5, "result": {"contents": {
                "kind": "markdown",
                "value": "**Mock hover**\n\nType: `i32`\n\nDocumentation for mock."}}},
        ])

    def test_document_symbol_replies_with_struct_and_child_match_rust(self):
        out, _, _ = run([], [req(6, "textDocument/documentSymbol")])
        rng = lambda a, b, c, d: {"start": {"line": a, "character": b}, "end": {"line": c, "character": d}}
        self.assertEqual(parse_frames(out), [{"jsonrpc": "2.0", "id": 6, "result": [{
            "name": "MockStruct", "kind": 23,
            "range": rng(0, 0, 10, 0), "selectionRange": rng(0, 0, 0, 10),
            "children": [{"name": "mock_field", "kind": 8,
                          "range": rng(1, 4, 1, 20), "selectionRange": rng(1, 4, 1, 14)}],
        }]}])

    def test_workspace_symbol_replies_with_search_result_match_rust(self):
        out, _, _ = run([], [req(7, "workspace/symbol", {"query": "x"})])
        self.assertEqual(parse_frames(out), [{"jsonrpc": "2.0", "id": 7, "result": [{
            "name": "mock_search_result", "kind": 12,
            "location": {"uri": "file:///mock/found.rs", "range": {
                "start": {"line": 0, "character": 4}, "end": {"line": 0, "character": 22}}},
            "containerName": "mock_mod",
        }]}])

    def test_rename_replies_with_changes_for_the_rename_target(self):
        out, _, _ = run([], [req(8, "textDocument/rename")])
        self.assertEqual(parse_frames(out), [{"jsonrpc": "2.0", "id": 8, "result": {"changes": {
            "file:///mock/rename_target.rs": [{
                "range": {"start": {"line": 0, "character": 4}, "end": {"line": 0, "character": 7}},
                "newText": "renamed"}]}}}])

    def test_did_open_publishes_one_error_diagnostic_and_no_reply(self):
        out, _, _ = run([], [note("textDocument/didOpen", {"textDocument": {"uri": "file:///mock/a.rs"}})])
        self.assertEqual(parse_frames(out), [{"jsonrpc": "2.0", "method": "textDocument/publishDiagnostics", "params": {
            "uri": "file:///mock/a.rs", "diagnostics": [{
                "range": {"start": {"line": 0, "character": 0}, "end": {"line": 0, "character": 1}},
                "severity": 1, "message": "mock: found a test error", "code": "E0001"}]}}])

    def test_did_open_without_uri_publishes_nothing(self):
        out, _, _ = run([], [note("textDocument/didOpen", {})])
        self.assertEqual(out, b"")

    def test_initialized_did_close_and_did_change_publish_nothing_by_default(self):
        out, _, _ = run([], [note("initialized", {}), note("textDocument/didClose", {}),
                             note("textDocument/didChange", {})])
        self.assertEqual(out, b"")

    def test_unhandled_method_writes_rust_debug_text_to_stderr_and_no_reply(self):
        out, err, rc = run([], [req(7, "foo/bar")])
        self.assertEqual((out, rc), (b"", 0))
        self.assertEqual(err, 'mock server: unhandled method=Some("foo/bar") id=Some(7)\n')

    def test_request_with_string_id_is_unhandled(self):
        out, err, _ = run([], [req("x", "initialize", {})])
        self.assertEqual(out, b"")
        self.assertEqual(err, 'mock server: unhandled method=Some("initialize") id=None\n')

    def test_content_length_header_matches_case_insensitively(self):
        body = json.dumps(req(9, "shutdown"), separators=(",", ":")).encode()
        out, _, _ = run([], [b"content-LENGTH: %d\r\n\r\n%s" % (len(body), body)])
        self.assertEqual(parse_frames(out), [{"jsonrpc": "2.0", "id": 9, "result": None}])

    def test_eof_exits_zero(self):
        _, _, rc = run([], [])
        self.assertEqual(rc, 0)

    def test_exit_notification_exits_zero_without_reading_further(self):
        out, _, rc = run([], [note("exit"), req(1, "shutdown")])
        self.assertEqual((out, rc), (b"", 0))

    def test_missing_content_length_panics_with_exit_101(self):
        _, err, rc = run([], [b"X-Other: 1\r\n\r\n{}"])
        self.assertEqual(rc, 101)
        self.assertIn("missing Content-Length", err)


class Flags(unittest.TestCase):
    def test_no_diagnostics_suppresses_did_open_publish(self):
        out, _, _ = run(["--no-diagnostics"], [note("textDocument/didOpen", {"textDocument": {"uri": "file:///a"}})])
        self.assertEqual(out, b"")

    def test_diagnostics_on_change_publishes_after_did_change_and_did_save(self):
        out, _, _ = run(["--diagnostics-on-change"], [
            note("textDocument/didChange", {"textDocument": {"uri": "file:///a"}}),
            note("textDocument/didSave", {"textDocument": {"uri": "file:///b"}}),
        ])
        frames = parse_frames(out)
        self.assertEqual([f["params"]["uri"] for f in frames], ["file:///a", "file:///b"])
        self.assertTrue(all(f["params"]["diagnostics"][0]["message"] == "mock: changed" for f in frames))

    def test_diagnostics_on_change_keeps_the_did_open_message(self):
        out, _, _ = run(["--diagnostics-on-change"], [note("textDocument/didOpen", {"textDocument": {"uri": "file:///a"}})])
        self.assertEqual(parse_frames(out)[0]["params"]["diagnostics"][0]["message"], "mock: found a test error")

    def test_hang_init_never_answers_initialize_but_keeps_serving(self):
        out, _, _ = run(["--hang-init"], [req(1, "initialize", {}), req(2, "shutdown")])
        self.assertEqual([f["id"] for f in parse_frames(out)], [2])

    def test_exit_on_init_writes_oops_and_exits_3(self):
        out, err, rc = run(["--exit-on-init"], [req(1, "initialize", {})])
        self.assertEqual((out, err, rc), (b"", "oops", 3))

    def test_stop_reading_after_n_frames_never_exits_and_ignores_the_rest(self):
        p = subprocess.Popen([MOCK, "--stop-reading-after", "1"], stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        p.stdin.write(frame(req(1, "shutdown")) + frame(req(2, "shutdown")))
        p.stdin.flush()
        time.sleep(1)
        alive = p.poll() is None
        p.kill()
        out, _ = p.communicate()
        self.assertTrue(alive)
        self.assertEqual([f["id"] for f in parse_frames(out)], [1])

    def test_call_hierarchy_prepare_and_incoming_calls(self):
        out, _, _ = run(["--call-hierarchy"], [
            req(1, "textDocument/prepareCallHierarchy", {}),
            req(2, "callHierarchy/incomingCalls", {}),
        ])
        prep, incoming = parse_frames(out)
        self.assertEqual(len(prep["result"]), 1)
        self.assertEqual(len(incoming["result"]), 2)
        self.assertEqual(incoming["result"][0]["from"]["uri"], "file:///mock/a.rs")

    def test_code_actions_answers_with_the_given_json(self):
        actions = '[{"title":"mock fix","kind":"quickfix"}]'
        out, _, _ = run(["--code-actions", actions], [req(3, "textDocument/codeAction", {})])
        self.assertEqual(parse_frames(out), [{"jsonrpc": "2.0", "id": 3, "result": json.loads(actions)}])

    def test_code_action_without_flag_is_unhandled_as_in_rust(self):
        out, err, _ = run([], [req(3, "textDocument/codeAction", {})])
        self.assertEqual(out, b"")
        self.assertIn("unhandled method", err)

    def test_rename_file_keys_the_changes_by_that_path(self):
        out, _, _ = run(["--rename-file", "/tmp/x.rs"], [req(8, "textDocument/rename")])
        self.assertEqual(list(parse_frames(out)[0]["result"]["changes"]), ["file:///tmp/x.rs"])

    def test_publish_uri_replaces_the_uri_in_the_published_diagnostics(self):
        out, _, _ = run(["--publish-uri", "file:///c%3A/a.rs"],
                        [note("textDocument/didOpen", {"textDocument": {"uri": "file:///C:/a.rs"}})])
        self.assertEqual(parse_frames(out)[0]["params"]["uri"], "file:///c%3A/a.rs")

    def test_log_appends_every_received_body_as_one_line(self):
        with tempfile.TemporaryDirectory() as d:
            log = os.path.join(d, "log.jsonl")
            msgs = [req(1, "shutdown"), note("initialized", {})]
            run(["--log", log], msgs)
            with open(log, encoding="utf-8") as f:
                lines = f.read().splitlines()
        self.assertEqual([json.loads(x) for x in lines], msgs)


if __name__ == "__main__":
    unittest.main()
