# Test-runner output fixtures

Real captured output for `src/lang/*`'s `parse_test_output` parsers, not
hand-written. Each case is two files, stdout and stderr exactly as the runner
wrote them (`shibacode-tools/src/tools/test/` merges them per `lang::backend::merge_streams`
before parsing, since which pipe a runner uses is a property of the runner,
not the parser).

Captured 2026-09-23 in scratch projects under `/tmp`, one toolchain per
subdirectory:

- `nextest/timeout_sigabrt_panic` — `cargo nextest run --no-fail-fast` on a
  4-test crate (`.config/nextest.toml`: `slow-timeout = { period = "1s",
  terminate-after = 1 }`): one pass, one assertion panic, one
  `std::process::abort()` (SIGABRT), one `thread::sleep` past the timeout.
- `cargo_test/panic` — plain `cargo test --no-fail-fast` (libtest, not
  nextest) on a 2-test crate: one pass, one assertion panic.
- `go/fail` — `go test -v ./...` on a 2-test package: one pass, one
  `t.Errorf` failure.
- `go/panic_recovered` — same package plus a test that panics on a nil-map
  write. `go test`'s own deferred recover prints `--- FAIL: <name>` for the
  panicking test *before* the goroutine trace, so it is already counted; the
  package also declares a test after it that never runs (the crash kills the
  binary) — that test is silently absent from every stream, not marked
  skipped.
- `go/testmain_panic` — a `TestMain` that panics (an out-of-range slice
  index) before calling `m.Run()`. No test ever gets a `=== RUN`/`--- FAIL:`
  line at all; the only signal is a bare `panic:` and the package-level
  `FAIL <pkg> <dur>`.
- `pytest/fail_xfail_error` — `python3 -m pytest -v` across two files: one
  pass, one assertion failure, one `@pytest.mark.xfail`, one uncaught
  exception in the test body, and one fixture that raises during setup
  (pytest's `ERROR at setup of ...`, a distinct category from `FAILED`).
- `vitest/fail_and_throw` — `npx vitest run --reporter=verbose` (vitest 2):
  one pass, one `toBe` assertion failure, one uncaught `throw`. Confirms the
  summary line lands on stdout and the per-failure detail on stderr.

Parsers are exercised against these fixtures in each backend's own test
module (`src/lang/rust.rs`, `src/lang/go.rs`, `src/lang/python.rs`,
`src/lang/typescript/parse.rs`), asserting parsed passed/failed counts and
failure names.
