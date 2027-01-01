# End-to-end golden harness

Runs the shibacode binary against a scripted fake LLM and compares what it does with recorded goldens.
Python 3 stdlib only.

```sh
python3 tests/e2e/run.py                   # binary vs goldens   (--bin or $SHIBACODE_BIN)
python3 tests/e2e/run.py --record -k <id>  # binary -> tests/e2e/goldens/ (new or intentionally changed scenarios)
python3 tests/e2e/run.py --determinism     # binary vs itself (checks the normaliser)
python3 tests/e2e/run.py -k smoke/ -v      # filter by id substring/glob; -v = more diff + stderr
```
Options: `-j N` parallelism (default min(8, cpus)), `--keep` keep sandboxes (`/tmp/cf-<sha1(id)[:8]>/`),
`--goldens DIR`. Last output line: `N scenarios, M differing` (exit 1 if M > 0). A golden is stale (counts as
differing) when its scenario file changed since recording.

## Scenario format (`tests/e2e/scenarios/**/*.json`)

| key | meaning |
|---|---|
| `id` | unique, `dir/name`; golden path is `goldens/<id>/` |
| `fixture` | dir under `tests/e2e/fixtures/` copied into the work dir, `git init` + one commit (fixed dates) |
| `files` | `{relpath: text}` extra files written before the commit |
| `setup` | shell script (or a file name under `tests/e2e/fixtures/`) run in the work dir **after** the initial commit, with the sandbox's git identity and a minimal `PATH`: a scenario that needs a branch, a worktree or a second commit before turn 1 |
| `dialect` | `openai` (default), `anthropic`, `responses`; non-openai writes `[provider_kinds]` for the fake URL into config.toml |
| `argv` | default `--headless --json-events --no-probe --agent`; runner appends `--server-url --model test-model --session-dir --cwd` unless present |
| `env`, `config_toml` | extra env vars; text appended to `<DATA>/config.toml`. `{FAKE}` in `config_toml` and `argv` becomes the fake server URL (a vision proxy or other aux provider pointing at the same fake) |
| `turns` | `[{prompt, rounds:[...]}]`, see below |
| `stdin` | override stdin text (default: prompts, one per line); or `{"text": T, "repeat": N, "suffix": S}` = `T*N + S` for large inputs. `-p` scenarios set `""`: default stdin would be folded into the prompt as piped data |
| `phases` | `[{argv, env, stdin, turns:[idx]}]`: several processes sharing one sandbox, fake server and session |
| `faults` | see below |
| `tail` | round for unmatched requests (default `{"text":"done","usage":null}`) |
| `compare` | subset of `events requests fs session exit verdict` (default all) |
| `timeout_s` | per process, default 60 |

Directories under `tests/e2e/scenarios/`: `smoke/` (harness checks), `e2e/` and `corpus/` (end-to-end flows and
recorded sessions; frozen), `headless/` (hand-written, one behaviour each), `unstable/`
(scenarios that cannot be made deterministic, each with a `reason` key; none at present).
`fixtures/image_repo` holds
the PNGs for `read_image`.

Process model: `--json-events` treats all of stdin as ONE prompt, so a scenario with several turns and no
`phases` runs one process per turn. A process after the first gets `--resume` (latest session of the cwd; headless runs
start fresh) unless its `argv` names `--resume`, `--new` or `--no-session`, or the phase sets `"fresh": true`. Without `--json-events` the prompts are
sent as lines to one process.

Round: `{text, reasoning, tool_calls:[{id,name,arguments}], finish, usage:[prompt,completion,cached]|null,
chunk_size, chunk_delay_ms, error:{message,type}}`. `finish` defaults to `tool_calls`/`stop`; usage defaults
to `[10,20,0]` (total = p+c, `cached` as cached-tokens detail). OpenAI emission is fixed
(one chunk per tool call, `index` 0, then a usage chunk with empty `choices`, then
`[DONE]`); `chunk_size` splits text/args into pieces. `"text": null` (OpenAI) emits a bare `delta: {}` finish chunk, the reasoning-only shape of `e2e_empty_final`.

Routing: a request is served the next unused round of the turn whose `prompt` equals the request's last real
user message (anthropic: last user message with no `tool_result`; responses: last `user` item); turns with
equal prompts are concatenated. Unmatched requests (subagents, compaction, extra rounds) get `tail`. The log
records which (`t<turn>r<round>`, `tail`, `fault`, `…:fault`).

Fault: `{round, times (default 1, or "always"), status, body, content_type, retry_after, delay_ms,
drop_after_chunks, malformed, stall | stall_ms, no_done}`. `round` = number of scripted rounds already
served (retries of a failed round keep the same index). `status` replies without consuming the round;
`drop_after_chunks` (0 = before any), `stall`, and `content_type: application/json` fail the response
without consuming the round (the retry gets it); `malformed` N prepends N bad `data:` frames; `no_done`
omits `[DONE]`; `delay_ms` waits before replying.

Other endpoints: `GET /v1/models`, `/props`; `POST /tokenize`, `/v1/embeddings` (sha256-derived vectors),
`/v1/audio/transcriptions`. Every request goes to `requests.jsonl` (seq, method, path, header subset, raw
body, served label). Standalone: `python3 tests/e2e/fakellm/server.py scenario.json --port N --log f`.

## What is compared (`tests/e2e/compare/`)

L1 `events`: stdout NDJSON minus the verdict line; adjacent `text`/`thinking` events concatenated;
`tool_call`/`tool_result` runs sorted by id; `estimated:true` usage counts masked. L2 `requests`: completion
POST bodies exact string equality after normalisation, plus path, served label, headers
(accept, content-type, authorization, x-api-key, api-key, anthropic-version; user-agent ignored); aux
requests (GET /props ...) as a sorted list. L3 `fs`: work tree (not `.git`), data dir files (not the sqlite
db), `git status/commit count/branches`; `.json/.jsonl` compared structurally. `session`: snapshot,
journal, meta and `token_usage` ledger rows. L4 `exit` and `verdict` (the `shibacode.run-verdict.v1` line).
Order-insensitive: dict keys everywhere (only raw request bodies are order-sensitive).

## Normalisation

| what | rule |
|---|---|
| sandbox paths | `<W>` work, `<DATA>`, `<SESS>`, `<TMP>`, `<HOME>` (`/private` form too) |
| fake server port | `127.0.0.1:<port>` -> `<FAKE>` (port is random per run; config.toml keys and ledger rows contain it) |
| uuids, 32-hex nonces | `<UUID1>`.. / `<NONCE1>`.. in order of appearance; dict keys visited sorted so order does not depend on map iteration order |
| session node ids | relabelled by tree position `<NODE:0/1>` (snapshot + journal `upserted` unioned), session id `<SID>` |
| session file name | epoch seconds -> `<EPOCH>` |
| ISO timestamps | `<TS>` (also inside strings/ledger `created_at`) |
| numeric time fields | keys `*_unix *_at *_ts *_secs *_ms *_millis *_ns *mtime`, `ms gap ts timestamp elapsed duration` -> `<TIME>` (`elapsed_ms`, `created_unix`, `round_trip_cache[].ms/gap`, `tool_stats.*.ms`, quality.jsonl `llm_ms`, `file_mtime`) |
| `suspended_ms` | dropped from session files: omitted when 0, so its presence depends on timing |
| `journal.upserted`, `journal.leaves`, `journal.cache_delta.upserted` | sorted (written in HashMap order) |
| session file order | by epoch, then by each session's first file mtime: two sessions of one second differ only by the random nonce, so name order would give `<NONCE1>` to either |
| version strings | `shibacode 0.x.y` -> `shibacode <VERSION>` |
| estimated token counts | `<EST>` when `estimated:true` |
| `expand_output` refs | 10-hex ref after `shiba#` / `ref=` -> `<REFn>` in order of appearance (random per run) |
| bash timeout notice | `(pid N, running 00:01)` -> `(pid <PID>, running <T>)` |
| `turns[].tool_stats.bash.bytes` | the pid notice is counted in the byte total, so the total moves with the pid's digit count: `compare/session.py` subtracts `digits - 5` per pid notice in that turn's tool messages (goldens were recorded with 5-digit pids), i.e. bytes are compared as if every pid had 5 digits. Applied to both goldens and actual, so the comparison is width-independent |
| bash elapsed note | `[ran in N.Ns]` + newline (bash `elapsed_note`, printed for runs of 1 s or more, so only under load) is dropped everywhere; `compare/session.py` subtracts its bytes from that turn's `tool_stats.bash.bytes`, as for the pid notice |
| timers under load | the runner sets `SHIBACODE_TIMER_SCALE=30`, so no save falls due inside a slow turn (an extra journal record) and two Ctrl-C keys stay inside their window, and a slow command adds no `[ran in …]` line |
| dropped connection text | `unexpected EOF during chunk size line` / `Connection reset by peer (os error N)` -> `<CONN_DROP>` (RST vs FIN race in the fake's abort) |
| `slow_tool_calls`, `gap` | dropped from session files: present only when a call/gap was slow enough, and parallel calls order by finish time |
| parallel `find_relevant` results | `ok`/`output` masked when a batch holds 2+ of them: concurrent calls can race on a sqlite lock (`database is locked`) |
| `cross_turn_cache.entries` | sorted (written in unstable order) |
| `config.toml` `[provider_usage."<url>\0<model>"]` tables | sorted among themselves (`compare/fs.py`; written in unstable order) |
| `*.db`, `*.db-wal`, `*.sqlite` in the data dir | presence only (code index bytes differ per run) |
| non-object stdout lines | plain-text answers like `4` are `__raw` events, never parsed as events |
| golden files | written with sorted keys so two `--record` runs are byte-identical |

Sandbox determinism (not normalisation): per-scenario fixed path `/tmp/cf-<sha1(id)[:8]>/` (the project
settings key `<basename>-<fnv16hex>` hashes the work path, so a random temp dir would change file names),
flock per scenario so concurrent runner processes cannot collide, fixed git dates, `TZ=UTC`, `LANG`, `NO_COLOR`.

Derived counters (byte/token totals, hashes): the only counted text that embeds a
non-deterministic value of variable width is the bash pid notice (`tool_bash`). Everything else counted is fixed width:
sandbox paths (`/private/tmp/cf-<sha1[:8]>/...`), expand refs and nonces (fixed hex), ISO timestamps without
fractions, `running mm:ss`. The fake port is always 5 digits (ephemeral 49152+) and appears only in uncounted fields
(`server_url`, config keys, ledger rows). Estimated token counts are masked. Add a rule here if a new scenario counts
text with a pid, port, duration or timestamp of variable width.

Not removable / not covered: wall-clock races (parallel tool completion order is sorted out, but
`delay`/`stall` timing assumes a loaded machine finishes within a few hundred ms); goldens depend on the OS
(system prompt carries platform text, `/private/tmp` vs `/tmp` hashes in file names); Linux
`$XDG_*` layouts differ from macOS. If a run is flaky, `--determinism` shows which area.

## Windows

Goldens were recorded on macOS. Host folds, in `run.py` (`compare_arts`) and `compare/fs.py`:

| Fold | When | What |
|---|---|---|
| `Platform:` line and macOS BSD note | only when golden and run name different `Platform:` lines | the line becomes `Platform: <HOST>` on both sides; the note and the one newline before it are dropped. Never applied when the run is on the golden's own platform |
| path-valued fields (`*_path`, `*_dir`, `*_file`, `path`, `cwd`) | Windows only | backslashes become `/` on both sides |
| data-file keys `projects/<name>-<16 hex>.<ext>` | always (the hash is of the cwd spelling) | `projects/<name>-<KEY>.<ext>`; the name and extension stay, and two keys folding to one raise an error |
| `git-shim/<16 hex>/git` | Windows only | the hash segment becomes `<KEY>`; inside the shim file the `exec '<git path>' -c` path becomes `<GIT>`, the rest of the file is compared |
| `git-exec/` | all | left out: a git wrapper keyed by the host's git and helper paths (tested in `src/git/tests.shiba`) |

`*.lock` files are compared like any other file.

Known differences on Windows, all from the host and not from the product. `compare/host.py` accepts exactly these:

- The `Platform:` line is shorter, so every estimated prompt token count is 31 to 34 lower per request.
- The sandbox root is `C:\Tmp`, not `/private/tmp`, and `/bin/x` is `C:/bin/x`: paths in free text and the byte
  counts of tool output differ by those few characters.
- Worktrees and code indexes are keyed by a hash of the project path's spelling.

The runner also gives the mock LSP server a `.cmd` to start it (Windows starts no `#!` script) and skips, by name, a
scenario that needs `ln -s` when the host cannot create symlinks.

`goldens-windows/` holds the scenarios whose answer itself differs there: GNU instead of BSD tool messages, Git Bash's
own `git` before the shim on `PATH`, and no list of running processes at a timeout. Record one with
`run.py --record --goldens tests/e2e/goldens-windows -k <id>` after reading its differences.

## Isolation

Child env is built from scratch (`env -i` style): `HOME`, `XDG_*`, `TMPDIR` inside the sandbox,
`SHIBACODE_DATA_DIR` (data and config dir both), `--session-dir`,
`SHIBACODE_KEYRING_BACKEND=memory` (otherwise the binary uses the real macOS Keychain), `GIT_CONFIG_GLOBAL=/dev/null`,
`GIT_CONFIG_NOSYSTEM=1`, PATH `/usr/bin:/bin:/usr/sbin:/sbin`. No API keys are passed; the only server is the
fake on 127.0.0.1.
