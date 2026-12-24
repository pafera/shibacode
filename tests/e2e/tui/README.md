# TUI golden harness

Drives the real binary on a real pty, models the terminal, and compares the screen.

Headless scenarios (`../scenarios/`) assert on the event stream and the session file. They
cannot see what a user sees: a TUI's whole contract is bytes on a terminal, and a reply that
streams correctly can still render on the wrong row. This runner closes that gap by replaying
keystrokes into a pty and diffing the resulting screen.

```sh
python3 -m unittest tests/e2e/tui/test_vt.py     # the VT model's own tests
python3 -m unittest tests/e2e/tui/test_run.py    # the runner's own tests; `scripts/test_scripts.sh` runs them
python3 tests/e2e/tui/run.py --bin target/shiba/release/shibacode   # the gate: --bin vs goldens
python3 tests/e2e/tui/run.py --determinism -v    # --bin twice, no goldens
python3 tests/e2e/tui/run.py --record            # --bin -> goldens/
python3 tests/e2e/tui/run.py -k slash -v -j 6    # only ids containing "slash"
python3 tests/e2e/tui/run.py --determinism --repeat 5   # N runs; stops at the first one that differs
python3 tests/e2e/tui/run.py --failed            # only what differed or errored last invocation
```

Last line is always `N scenarios, M differing`; the exit code is 1 when M > 0.

`--repeat N` runs the selected mode N times and stops at the first run with any differing
scenario, printing `run K/N differed`. `--failed` re-runs only the ids that differed or errored
in the previous invocation (combine with `-k` to narrow further); the list lives in
`tests/e2e/.work/tui-failed.json` (gitignored) and is overwritten by every invocation, so a
fully green `--failed` run empties it.

## Files

| file | what it is |
|---|---|
| `vt.py` | the VT100/xterm screen model: grid, scrollback, alt screen, cursor, margins, modes, OSC |
| `keys.py` | key names -> the bytes a legacy xterm sends |
| `run.py` | the runner: pty fork, scenario steps, masks, goldens, diff |
| `test_vt.py` | the model's unit tests (41 cases) |
| `test_run.py` | the runner's own tests: failed list, first paint, pty |
| `scenarios/**/*.json` | the scenarios |
| `goldens/<id>/` | `screen.json` (the snapshot) and `meta.json` (scenario sha, recording binary's version in `reference`) |

`run.py` imports `../run.py` (sandbox, environment, binaries) and `../fakellm/server.py` by
path rather than by name — this file is itself `tests/e2e/tui/run.py`, so a plain
`import run` would resolve to this module.

## Scenario format

The headless keys mean what they mean there: `id`, `fixture`, `files`, `setup`, `dialect`,
`config_toml`, `env`, `turns`, `faults`, `tail`, `timeout_s`. Added here:

| key | meaning |
|---|---|
| `size` | `[rows, cols]`, default `[24, 80]` |
| `argv` | extra arguments after the standard `--no-probe --server-url … --model test-model --session-dir … --cwd …` |
| `mascot` | `true` leaves the shiba head animating; default off, because it ticks every frame |
| `masks` | `[[regex, repl], …]` applied to the joined screen text after the built-in masks |
| `cursor_visible` | `"on"`/`"off"` to pin the blink; default records it as `<BLINK>` |
| `compare` | which areas to diff: `history` (default), `alt`, `modes`, `osc` |
| `settle_ms` | how long the screen text must be unchanged before a step counts as done (default 400) |
| `steps` | the keystrokes, below |

### Steps

| step | effect |
|---|---|
| `{"text": "hi"}` | typed as-is |
| `{"key": "Enter"}` | one key from `keys.py`; `Esc` is followed by a 120 ms gap so neither decoder merges it with the next byte |
| `{"paste": "a\nb"}` | bracketed paste: `ESC[200~ … ESC[201~` |
| `{"mouse": "wheel_up"\|"wheel_down"\|"left_click"}` | SGR mouse report |
| `{"focus": "in"\|"out"}` | focus report |
| `{"resize": [rows, cols]}` | `TIOCSWINSZ` on the master (the kernel raises SIGWINCH) |
| `{"wait": {"served": 2}}` | block until the fake model has served that many requests |
| `{"wait": {"text": "regex"}}` | block until the history or alt screen matches |
| `{"settle_ms": 1500}` | drain this long |
| `{"snapshot": "name"}` | record a snapshot under that name |
| `{"signal": "TERM"}` | signal the child |
| `{"expect_exit": true}` | record the exit code (and `wait_s`; default 60, or 2 when the golden records `timeout`) |

Every step also ends with a settle. Every scenario ends with an implicit settle and a snapshot
called `final`, plus `exit` once the child is reaped.

Steps also accept the `{"type": "…", …}` spelling.

## What is compared

`snapshot()` returns the terminal's state unmasked:

```json
{"history": ["…"], "alt": null, "modes": {…}, "osc": ["…"], "cursor": [r, c], "cursor_style": "2"}
```

`history` is the scrollback plus the visible rows, rstripped, with leading and trailing blank
rows dropped — setup may print blank lines first, and a trailing blank row carries no signal. `alt` is the alternate grid while `?1049` is on, else
null. `osc` records every OSC string the TUI emits, which is how `/copy` (OSC 52) is asserted.

Only `history` and `alt` are diffed by default. `modes` and `osc` are recorded always and
compared when listed in `compare` — the signal scenarios compare `modes` only: every mode
must be off again after the exit.

## Masks

In order: sandbox paths (`<W> <DATA> <SESS> <HOME> <TMP>`), the `../compare/normalize.py`
regexes, the scenario's own `masks`, then the defaults for fields the TUI derives from the wall
clock or a random id:

| mask | why |
|---|---|
| `session-…-<epoch>-<20 hex>` -> `session-<ID>` | the id's tail is `rand` |
| `turn 0:10` -> `turn  <T>` | a turn's elapsed clock ticks in real time |
| `\b\d+(ms\|s\|m\|h\|tok/s)\b` -> `<T>` | status-line durations and rates |
| `[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]` -> `*` | 10 Hz spinner frames |

Below the last output each run of blank rows counts as one: how many rows are free above the input
depends on whether a frame caught a reply on its way. Blank rows between outputs are compared.

Masks run on the **joined** screen text, not row by row, because a masked field can wrap: an
80-column terminal splits a session path across two rows, and no per-row pattern can see the
whole id. Both runs get identical treatment, so a diff still means a real difference.

## Determinism

`--determinism` runs `--bin` twice and compares. It is the gate before recording, and it
is what found each of the masks above: a field that differs between two runs of the *same*
binary is a field the goldens must not hold. Run it three times before `--record`.

Two things make this work:

- **Settle on text, never on silence.** The cursor blinks every 500 ms and the ticker fires at
  10 Hz, so the pty is never quiet. `drain` watches the screen text instead.
- **The mascot is off** unless the scenario asks for it (`mascot: true`). It animates every
  frame, so a mid-animation snapshot differs between runs.

## The VT model

`vt.Screen` handles the vocabulary a TUI actually emits: UTF-8 with display width (East Asian
W/F are two cells, combining marks join the previous cell), `\r \n \b \t`, `ESC 7/8`, `ESC D/M/E`,
CSI `A B C D E F G d H f J K L M S T X @ P r m n q`, `?h/l` for the modes it records, kitty
`> Nu`/`< Nu` push/pop, and OSC to BEL or ST. Unknown sequences are consumed and counted in
`screen.unknown` (shown by `-v`) rather than raised: a sequence the TUI sends but the model
mishandles shows up as a snapshot diff, which is the failure worth reporting.

It is deliberately not a complete emulator. SGR attributes are not modelled — the comparison
is on text, so a colour regression is invisible to it. Adding attributes means extending
`Screen` and the snapshot together.

## Adding a scenario

1. Write `scenarios/<group>/<name>.json` with `id` `"<group>/<name>"` and a `turns` script.
2. Run `python3 tests/e2e/tui/run.py -k <id> --determinism -v` three times. Anything that
   differs is a field to mask, not a flake.
3. Run `--record` and commit `goldens/<id>/`.
4. Cite the behaviour the scenario pins in a `"source"` key, so a later reader knows what
   the golden is evidence for.

`goldens/` is never hand-edited. A `--bin`
mismatch is a regression unless the behaviour change is intended, in which case re-record that
scenario with `--record -k <id>`.

`dump_grid.py <absolute bin> <id> [settle_ms]` prints the raw, unmasked grid (rows, scrollback depth, cursor) at each snapshot of one scenario, for debugging a diff `-v` shows only masked.
