#!/bin/sh
# Budget check : size, --version/--help wall, RSS vs budgets.toml.
# Only checks whose inputs exist run; turn/session checks need `--full` (minutes, quiet machine);
# the build-time ceilings need `--build` (also minutes).
set -eu
cd "$(dirname "$0")/.."
. scripts/unsandboxed.sh
. scripts/python.sh
ceil() { sed -n "s/^$1 *= *\([0-9.]*\).*/\1/p" budgets.toml; }
if [ "${1:-}" = "--build" ]; then
  # The build: a clean release build, three one-body release edits, a clean
  # debug build, a debug edit, a `check` after an edit, and the test suite (names the slow
  # tests). Minutes on a quiet machine; the probe is one body edit that keeps its value.
  shibac=${SHIBAC:-shibac}
  # SHIBAC_FLAGS rides on every run below (`--no-daemon` for a stuck daemon).
  probe=src/lang/csharp.shiba
  scratch=$(mktemp -d)
  trap '"$shibac" daemon stop >/dev/null 2>&1 || true; rm -rf "$scratch"' EXIT

  probe_edit() {
    "$PYTHON" - "$probe" <<'PY'
import sys
path = sys.argv[1]
text = open(path).read()
old, new = "    rest.trim().parse::<u32>().ok()\n", "    let text = rest.trim()\n    text.parse::<u32>().ok()\n"
if old in text:
    text = text.replace(old, new, 1)
elif new in text:
    text = text.replace(new, old, 1)
else:
    sys.exit("budgets: the probe line is missing from " + path)
open(path, "w").write(text)
PY
  }

  probe_restore() {
    "$PYTHON" - "$probe" <<'PY'
import sys
path = sys.argv[1]
text = open(path).read()
open(path, "w").write(text.replace("    let text = rest.trim()\n    text.parse::<u32>().ok()\n", "    rest.trim().parse::<u32>().ok()\n", 1))
PY
  }

  timed() { # timed <label> <cmd...>: seconds and status; output in $scratch/<label>.out
    label=$1
    shift
    "$PYTHON" - "$scratch/$label.out" "$@" <<'PY'
import subprocess, sys, time
with open(sys.argv[1], "w") as out:
    t = time.time()
    status = subprocess.run(sys.argv[2:], stdout=out, stderr=subprocess.STDOUT).returncode
print(f"{time.time() - t:.2f} {status}")
PY
  }

  failed=0
  report() { # report <ceiling key> <seconds> <status>
    key=$1
    got=$2
    status=$3
    if [ "$status" != 0 ]; then
      echo "budgets: $key: the command failed (status $status)" >&2
      failed=1
      return
    fi
    max=$(ceil "$key")
    regress=$(ceil "${key%_s}_regress_s")
    if [ -n "$regress" ]; then # a target with a regression ceiling: over the target is a note
      "$PYTHON" -c "import sys; sys.exit(0 if $got <= $max else 1)" || echo "budgets: $key ${got}s > ${max}s target"
      key=${key%_s}_regress_s
      max=$regress
    fi
    if "$PYTHON" -c "import sys; sys.exit(0 if $got <= $max else 1)"; then
      echo "budgets: $key ${got}s <= ${max}s"
    else
      echo "budgets: $key ${got}s > ${max}s" >&2
      failed=1
    fi
  }

  rm -rf target/shiba/release
  set -- $(timed release_clean "$shibac" ${SHIBAC_FLAGS:-} build --release)
  report release_clean_s "$1" "$2"
  for n in 1 2 3; do
    probe_edit
    set -- $(timed "release_edit_$n" "$shibac" ${SHIBAC_FLAGS:-} build --release)
    report release_edit_s "$1" "$2"
  done
  rm -rf target/shiba/debug
  set -- $(timed debug_clean "$shibac" ${SHIBAC_FLAGS:-} build)
  report debug_clean_s "$1" "$2"
  probe_edit
  set -- $(timed debug_edit "$shibac" ${SHIBAC_FLAGS:-} build)
  report debug_edit_s "$1" "$2"
  probe_edit
  # In-process: the gated worst case (CI, fresh clones and goal worktrees start with no daemon).
  set -- $(timed check_edit "$shibac" ${SHIBAC_FLAGS:-} check --no-daemon)
  report check_edit_s "$1" "$2"
  # Warm daemon. SHIBA_TIMINGS disables forwarding: do not set it here.
  "$shibac" daemon stop >/dev/null 2>&1 || true
  "$shibac" daemon start >/dev/null
  "$shibac" ${SHIBAC_FLAGS:-} check --daemon >/dev/null 2>&1 || true
  probe_edit
  set -- $(timed check_edit_daemon "$shibac" ${SHIBAC_FLAGS:-} check --daemon)
  report check_edit_daemon_s "$1" "$2"
  "$shibac" daemon stop >/dev/null 2>&1 || true
  # Warm the test build first: the clean debug step deleted it, and a filtered run builds only the
  # tests it reaches. A cold test build is ~16 s, not the suite's run time.
  "$shibac" ${SHIBAC_FLAGS:-} test >/dev/null 2>&1 || true
  probe_edit
  set -- $(timed test_suite "$shibac" ${SHIBAC_FLAGS:-} test)
  report test_suite_s "$1" "$2"
  grep -h 'slowest:' "$scratch/test_suite.out" || true
  probe_restore
  [ "$failed" = 0 ] || { echo "budgets: build ceilings FAIL" >&2; exit 1; }
  echo "budgets: build ceilings ok"
  exit 0
fi
# Windows names the release binary `shibacode.exe` (`target/*/release/` is target/shiba/release/),
# and an MSYS glob for `shibacode` matches the .exe but prints the name without it — a spelling
# Python on Windows cannot open. So Windows looks for the .exe name; elsewhere the lookup is unchanged.
case $(uname -s 2>/dev/null) in
  MINGW* | MSYS* | CYGWIN*)
    bin=$(ls target/*/release/shibacode.exe target/release/shibacode.exe 2>/dev/null | head -1) ;;
  *)
    bin=$(ls target/*/release/shibacode target/release/shibacode 2>/dev/null | head -1) ;;
esac
[ -n "$bin" ] || { echo "budgets: no release binary" >&2; exit 1; }
ceil() { sed -n "s/^$1 *= *\([0-9.]*\).*/\1/p" budgets.toml; }
size=$(wc -c < "$bin" | tr -d ' ')
case $(uname -s 2>/dev/null) in
  MINGW* | MSYS* | CYGWIN*) binary_key=binary_bytes_windows ;;
  *) binary_key=binary_bytes ;;
esac
max=$(ceil "$binary_key")
[ -n "$max" ] || { echo "budgets: budgets.toml has no $binary_key" >&2; exit 1; }
[ "$size" -le "$max" ] || { echo "budgets: size $size > $max" >&2; exit 1; }
echo "budgets: size $size <= $max"
# The GUI links its webview, so a default build must not carry WebKit —
# the window lives in `webview/`, and a dependency that leaked back into the
# binary would ship a browser to every headless user.
if [ "$(uname)" = Darwin ] && command -v otool >/dev/null 2>&1; then
  if otool -L "$bin" | grep -q 'WebKit'; then
    echo "budgets: the default build links WebKit; it belongs to webview/ only" >&2
    otool -L "$bin" | grep 'WebKit' >&2
    exit 1
  fi
  echo "budgets: no WebKit in the default build"
fi
case "${1:-}" in
  --full) only=startup,roundtrip,throughput,resume,list,tui ;;
  --wire) only=startup,throughput ;; # gate: startup plus the decode throughput floor
  *) only=startup ;;
esac
# best-of timings on a shared machine: up to 5 attempts
n=0
until sh scripts/bench.sh "$bin" --only "$only" --samples 20 --quiet --check; do
  n=$((n + 1)); [ "$n" -lt 5 ] || { echo "budgets: FAIL" >&2; exit 1; }
  echo "budgets: retry $n"
  # A spike passes: wait (<= 60 s) for the 1-min load to drop under the core count before retrying.
  "$PYTHON" -c 'import os, time
t = time.time()
while hasattr(os, "getloadavg") and os.getloadavg()[0] >= (os.cpu_count() or 1) and time.time() - t < 60:
    time.sleep(5)'
done
# The build-time ceilings are the `--build` block above (release_clean_s, release_edit_s,
# debug_clean_s, debug_edit_s, check_edit_s, check_edit_daemon_s, test_suite_s; the two check_edit
# targets fail only past their *_regress_s ceilings).
