# Architecture

shibacode is one shiba package with one binary, plus a small second package for the native
window and a web front end.

| Path | What it is |
|---|---|
| `src/` | the program |
| `webview/` | `shibacode-webview`, the helper process that owns the native window |
| `gui/` | the desktop interface: TypeScript, React and Vite |
| `data/` | prompts, tool definitions, price tables, themes and sounds, embedded in the binary |
| `tests/` | test data, recorded vectors and the end-to-end harness |
| `scripts/` | gate, install, release and benchmark scripts |

## Layers

A module imports only from its own layer or from one to the left:

`base` < `model` < `config`, `session`, `llm`, `exec`, `git` < `lsp` < `index` < `tools` <
`agent` < `front`

| Module | Job |
|---|---|
| `base` | paths, clocks, limits, redaction, JSON and TOML helpers |
| `model` | the core data types, with no I/O |
| `config` | the key table (`schema`), the layers of settings, secrets, grants |
| `session` | the conversation tree and its files |
| `llm` | the wire formats (OpenAI chat, OpenAI Responses, Anthropic), retries, prices, data policy |
| `exec` | child processes, the sandbox, pseudo-terminals |
| `shell` | the bash tokenizer and the classifiers behind command approval |
| `git`, `lsp`, `index`, `lang` | hardened git calls, language servers, the code index, per-language commands |
| `mcp` | the MCP client: stdio, HTTP and OAuth |
| `tools` | every tool the model can call, and the approval gate |
| `agent` | the session actor, the round loop, compaction, subagents |
| `goal` | the `/goal` loop: plan, worktree, acceptance, merge |
| `slash` | the slash commands, shared by all front ends |
| `front` | the command line, terminal interface, GUI server, headless mode, ACP and MCP servers |

## One turn

1. A front end sends a `UserInput` to the session actor in `src/agent/actor.shiba`. The actor's
   thread owns the `Session`, so it needs no lock.
2. The actor builds a request from the system prompt, the history and the advertised tools, and
   `llm` streams the answer.
3. Tool calls go through dispatch: deny rules, then hooks, then caches, then approval, then the
   tool. A blocked call never comes from a cache and never becomes a question to the user.
4. Results go back to the model, and the loop repeats until the model answers without a tool call
   or a limit is reached.
5. A saver thread writes the session. The front end gets events over a bounded channel.

The order of the messages is stable on purpose: providers cache a prompt by its prefix, and a
change near the start makes the whole conversation expensive again.

## Tools

A tool is a file in `src/tools/` with a `call` function, a row in `src/tools/registry.shiba` and a
definition in `data/tools/<name>.json`. The JSON is sent as it is on disk, never serialized again.
Rarely used tools are not advertised; the model loads them with `load_tools`.

## Security rules

- **Every dispatch loop applies the same policy.** Deny rules and `PreToolUse` hooks also apply in
  subagents. New loops must call the same gate.
- **Child processes get a clean environment.** `bash` gets a short list of allowed variables.
  Build tools get a longer one that has only install paths and cache folders. Credentials are in neither.
- **Ask rarely, so that a question means something.** Programs that use the network for only some
  subcommands are matched per subcommand: `git push` asks, `git status` does not.
- **The sandbox confines writes and the network.** Reads are open, except for credential stores.
- **Repository files do not get power by themselves.** Commands, skills and hooks from a
  repository work only after `/commands trust on`, or not at all.
- **Every file that shibacode writes is declared** in `src/base/redact/sinks.shiba`, with what is
  redacted and why. The undo history is the main exception: a redacted copy would damage the
  user's file on `/undo`.

## Desktop interface

`shibacode --gui` starts a server on the loopback address with a token for the session, and serves
`gui/dist`. The page talks to it over a WebSocket: commands from `data/gui/commands.json`, events
back. `scripts/gen-gui-commands.mjs` checks that table against the TypeScript code.

The window is a separate process so that the main program does not link a web engine. It speaks
one JSON object per line on stdin and stdout. The browser pane that the agent can drive is also a
webview in that process:

- replies carry an `id` and can come back in another order;
- every call has a deadline;
- with `--gui-browser`, the pane is a separate window;
- in the terminal, in headless mode and on Linux there is no pane, and the `browser` tool says so.

## Tests

- Unit tests are next to the code. `tests/vectors/` has expected results recorded from the
  reference implementation: the earlier Rust version of shibacode. `windows.json` there has the
  answers that differ on Windows. They may be stricter, never looser, and a test checks that.
- `tests/e2e` runs the release binary against a scripted fake model and compares events, requests,
  files and exit codes. `tests/e2e/tui` does the same for the terminal screen.
- Tests that need a window server, a microphone or a large download are `#[ignore]`d. Run them with
  `shibac test --ignored <filter>`.
