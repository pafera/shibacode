# Mock MCP server

`mock_server.py` is a stdlib-only python3 MCP server for the MCP tests. It speaks
newline-delimited JSON-RPC on stdio, or Streamable HTTP with `--http`.

Tests run it as `command = "python3"`, `args = ["<abs>/tests/data/mcp/mock_server.py", ...]`
— python3 is not a shell, so `validate_server_config` accepts it.

Default replies: `initialize` (`mock-server` 1.0.0), `tools/list` (`mock_tool`,
no description unless asked), `tools/call` (`mock response`; `fail` → `isError`
`boom`; `echo` → the arguments as JSON), `resources/list` + `resources/read`
(`resource://mock/text` → `hello from mock`, `resource://mock/blob` → a base64
`blob`), `prompts/list` + `prompts/get` (`greet`, required `name`).

| flag | effect |
|---|---|
| `--no-desc` | `mock_tool` carries no `description` |
| `--stderr-kb N` | write N KiB to stderr per request |
| `--ping-during-call ID` | stdio only: send a server→client `ping` with that id before answering `tools/call`, wait for the reply; the call answers `pong` if the reply echoes the id with a `result`, else `bad-ping-reply` |
| `--list-changed` | after the first `tools/call`, send `notifications/tools/list_changed` and add `mock_tool_2` |
| `--hang-init` | never answer `initialize` |
| `--exit-on-init` | write `oops` to stderr and exit 3 on `initialize` |
| `--garbage` | print `garbage`, then keep serving (so a client that does not kill it leaks a live child) |
| `--huge-line-mb N` | answer the first `tools/call` with an N MiB line first |
| `--slow-ms N` | sleep N ms before every reply (stdio and HTTP; notifications are not delayed) |
| `--barrier-dir DIR` `--barrier-n N` | before the first reply, drop a marker in DIR and wait (max 30 s) until N markers exist |
| `--http PORT` | serve Streamable HTTP on 127.0.0.1:PORT (0 = pick one, prints `PORT=<n>` first) |
| `--sse` | answer HTTP requests as `text/event-stream` `data:` frames |
| `--sse-split` | like `--sse`, but each event's JSON is split over two `data:` lines |
| `--require-bearer TOKEN` | 401 with a `WWW-Authenticate: Bearer resource_metadata="…"` unless the bearer matches |
| `--expire-session-after N` | HTTP: after N non-initialize requests the session is dropped once and that request gets 404 |
| `--oauth` | HTTP: serve `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` (no `/token`, `/register` or `/authorize`) |
| `--pidfile PATH` (alias `--pid-file`) | write the server's pid to PATH at startup |
| `--exit-on METHOD` | stdio: exit 4 on receiving a request for METHOD |
| `--error-on METHOD` | answer a request for METHOD with a `-32000` error |
| `--delay METHOD=MS` | sleep MS ms before answering a request for METHOD (repeatable) |
| `--ignore-exit` | ignore the `exit` notification (to exercise the shutdown kill) |
| `--redirect` | HTTP: answer every POST with a 307 to `/redirected` |
| `--huge-body-mb N` | HTTP: answer every request with an N MiB body |

HTTP mode: each `initialize` issues a fresh session id (`s1`, `s2`, ...) in `Mcp-Session-Id`; a
non-initialize request carrying an id the server no longer knows gets 404; a notification gets 202.
`GET /__log` returns every POST as `method@session` (`-` for none), with `!404` appended when
rejected. A `shutdown` notification (no id) gets no reply.
