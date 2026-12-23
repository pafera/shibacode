# Mock LSP server

`mock_server.py` is a stdlib-only python3 LSP server for the LSP tests. It speaks `Content-Length`
framed JSON-RPC on stdio. Run it directly as the server binary (it has a `#!/usr/bin/env python3` line).

Check the default `initialize` reply:

```sh
printf 'Content-Length: 46\r\n\r\n{"jsonrpc":"2.0","id":1,"method":"initialize"}' | tests/data/lsp/mock_server.py
```

Unit tests: `python3 -m unittest tests/data/lsp/test_mock_server.py`.

| flag | effect |
|---|---|
| `--no-diagnostics` | `didOpen` publishes nothing |
| `--diagnostics-on-change` | also publish after `didChange` and `didSave`, message `mock: changed` |
| `--hang-init` | `initialize` is read but never answered |
| `--exit-on-init` | on `initialize`, write `oops` to stderr and exit 3 |
| `--stop-reading-after N` | after N frames, stop reading stdin and never exit (write-timeout test) |
| `--call-hierarchy` | answer `textDocument/prepareCallHierarchy` with one item and `callHierarchy/incomingCalls` with two callers |
| `--code-actions JSON` | answer `textDocument/codeAction` with the given JSON array |
| `--rename-file PATH` | key the `rename` `changes` by `file://PATH` instead of `file:///mock/rename_target.rs` |
| `--log FILE` | append every received JSON body to FILE, one per line |
| `--publish-uri URI` | publish diagnostics under URI instead of the document's own uri (a server spelling test) |

Without a flag, an unknown method (or a request without an integer id) writes
`mock server: unhandled method=… id=…` to stderr and sends no reply.
