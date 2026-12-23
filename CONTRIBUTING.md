# Contributing

Bug reports and pull requests are welcome. For a large change, open an issue first.

## Set up

Install `shibac` and the tools listed in the [README](README.md#install), plus Python 3
and Node.js. Every script uses `shibac` from `PATH`, or the path in `SHIBAC`.
`SHIBAC_FLAGS` adds flags, for example `SHIBAC_FLAGS=--no-daemon`.

## Test

```sh
shibac check --tests              # types only, fast
shibac test <filter>              # tests whose name contains <filter>
sh scripts/gate.sh                # everything below; run it before a pull request
```

The gate runs, in this order where it matters:

| Stage | What it checks |
|---|---|
| fmt, check, warnings, idioms | `shibac fmt --check`, no warnings, no `shibac fix` suggestions |
| headless | the build without the terminal and desktop interfaces |
| gui | types, lint, build and tests of `gui/` |
| webview | the native-window helper |
| test | all unit tests |
| e2e, tui | the release binary against a fake model ([e2e](tests/e2e/README.md), [tui](tests/e2e/tui/README.md)) |
| test_scripts | the scripts in `scripts/` |
| budgets | binary size, startup time and memory, from `budgets.toml` |

A second run skips stages whose files did not change. `GATE_FULL=1` runs them all, and
`GATE_KEEP_GOING=1` does not stop at the first failure.

If output changes on purpose, record new goldens with `--record -k <id>` and look at
the diff.

## Code

- A file is a module. A new directory needs a `mod.shiba`; a new file needs nothing.
- Imports go one way: `base` < `model` < `config`, `session`, `llm`, `exec`, `git` <
  `lsp` < `index` < `tools` < `agent` < `front`. Never import from a layer above.
- No panic on input from disk, the network or the model.
- Low-level modules return `Result<T, String>`. Text that goes to a log or a file passes
  through `base::redact` first.
- Limits are constants in `src/base/limits.shiba`, with the unit in the name (`_MS`,
  `_BYTES`). Logic takes time from `base::clock` and sleeps with `CancelToken::sleep`.
- Paths are `String` between modules.
- Every child process starts through `src/exec`, which removes credentials from its
  environment.
- Ask before you add a dependency.

Tests for `foo.shiba` go in `foo_tests.shiba` next to it. Test data is a short inline
string or a file under `tests/data/`.

A new config key, flag, slash command or key binding must be in the docs.
`src/docs_drift_tests.shiba` fails until it is.

## Commits

One change per commit, with a short message that says what it does. By sending a
change you agree to license it under GPL-3.0-or-later.

A bug in the compiler or in `std` belongs in the
[shibalang repository](https://github.com/pafera/shibalang/issues).
