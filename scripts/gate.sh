#!/bin/sh
# Every stage below is mandatory: a missing script is a gate failure,
# not a silent skip. (Change-based skips are announced, local only, see "skip".)
# SHIBAC_FLAGS=--no-daemon sh scripts/gate.sh bypasses a stuck daemon.
# GATE_KEEP_GOING=1 runs every stage even after one fails, then lists the failures and exits 1.
# GATE_FULL=1 (or CI set) runs every stage; TUI_JOBS=N overrides the TUI golden parallelism.
#
# Layout: shibac stages on the main package run one at a time (check, test, build share its
# target dir and daemon). Beside fmt..ratchets run the GUI npm pipeline, the headless variant
# (built into target/headless) and the webview package's own shibac test/build; all are joined
# before the test run, whose pty tests flake under load. The e2e goldens (beside test_scripts, which
# needs a fresh release binary), the timing-sensitive TUI goldens and the budgets then run in that order.
set -eu
self=$(cd "$(dirname "$0")" && pwd)/$(basename "$0")
cd "$(dirname "$0")/.."
# One interpreter for the gate and every script it reaches ($PYTHON; see scripts/python.sh).
. scripts/python.sh
# Git Bash has no setsid(2) and no process groups to signal: stages are started plainly and stopped by tree kill.
case $(uname -s 2>/dev/null) in MINGW* | MSYS* | CYGWIN*) on_windows=1 ;; *) on_windows= ;; esac
shibac=${SHIBAC:-shibac}
. scripts/unsandboxed.sh
flags=${SHIBAC_FLAGS:-}
# The daemon is silent while tests run; at the default 60 s the client starts a second run.
export SHIBA_DAEMON_STALL_S="${SHIBA_DAEMON_STALL_S:-600}"
now() { date +%s; }
default_bin=target/shiba/release/shibacode${on_windows:+.exe}
headless_dir=target/headless
# A stage runs as `sh gate.sh` again with GATE_CHILD=<fn>, in a session of its own (see launch),
# so its whole process group can be killed. Parent state it needs comes in the environment.
if [ -n "${GATE_CHILD:-}" ]; then work=$GATE_WORK; else work=$(mktemp -d "${TMPDIR:-/tmp}/gate.XXXXXX"); fi
skip_web=${skip_web:-}
pids=

# ---- stage runner -----------------------------------------------------------
# Runs in the child: the stage's own timing line, `<secs> <name>` in $work/times, and its
# status in $work/<name>.rc (written to .rc.tmp, then renamed, so a reader never sees half of it).
run_stage() {
  t0=$(now)
  set +e
  ( set -e; "$2" )
  rc=$?
  set -e
  echo "gate: $1 $(( $(now) - t0 ))s"
  echo "$(( $(now) - t0 )) $1" >>"$work/times"
  echo "$rc" >"$work/$1.rc.tmp"
  mv -f "$work/$1.rc.tmp" "$work/$1.rc"
  exit "$rc"
}
# timed <name> <fn>: a sub-stage inside a stage (same timing line and summary entry).
timed() {
  t0=$(now)
  "$2"
  echo "gate: $1 $(( $(now) - t0 ))s"
  echo "$(( $(now) - t0 )) $1" >>"$work/times"
}

# ---- stages -----------------------------------------------------------------
st_check() { "$shibac" $flags check; }
# Compile-only headless variant: a variant compile error stops the gate in seconds, not after the test run.
st_headless_check() { "$shibac" $flags check --no-default-features --features keyring --target-dir "$headless_dir"; }
# The ratchets a green `check` alone does not give:
#   warnings        - zero warnings
#   idioms          - zero idioms
st_ratchets() {
  for ratchet in scripts/warnings.sh scripts/idioms.sh; do
    [ -f "$ratchet" ] || { echo "gate: missing ratchet $ratchet" >&2; exit 1; }
  done
  sh scripts/warnings.sh
  sh scripts/idioms.sh
}
# Every script that runs `shibac` honours SHIBAC/SHIBAC_FLAGS.
st_test_scripts() {
  [ -f scripts/test_scripts.sh ] || { echo "gate: missing scripts/test_scripts.sh" >&2; exit 1; }
  sh scripts/test_scripts.sh
}
st_fmt() { "$shibac" $flags fmt --check; }
# Decoder operation counts and hostile-input bounds: counts, not wall clock (must run, not be filtered out).
# Read off the full run rather than a second filtered one.
st_test() {
  out=$("$shibac" $flags test 2>&1) || { echo "$out"; exit 1; }
  echo "$out"
  echo "$out" | grep -q "wire_bounds_tests::.* \.\.\. ok" || { echo "gate: wire_bounds_tests did not run" >&2; exit 1; }
}
st_build() {
  "$shibac" $flags build --release
}
# The Windows installer (scripts/install-windows.ps1) had no test: this runs it into a temp
# $SHIBA_PREFIX with -NoPath -NoGui and checks the binary it installed answers --version.
# Windows-only, and it needs pwsh; elsewhere the skip is announced (not a gate skip record:
# the stage simply does not exist on that platform).
st_install() {
  if [ -z "$on_windows" ]; then
    echo "gate: skipping the Windows installer test (install-windows.ps1 is Windows-only)" >&2
    return 0
  fi
  if ! command -v pwsh >/dev/null 2>&1; then
    echo "gate: skipping the Windows installer test (no pwsh on PATH)" >&2
    return 0
  fi
  # The installer wants a path it can open, not a name to look up.
  SHIBAC=$(cygpath -w "$(command -v "$shibac")") pwsh -NoProfile -File scripts/test_install_windows.ps1
}
st_e2e() {
  [ -f tests/e2e/run.py ] || { echo "gate: missing tests/e2e/run.py" >&2; exit 1; }
  "$PYTHON" tests/e2e/run.py --expected tests/e2e/expected-pass.txt --bin "$PWD/$default_bin" || { echo "gate: e2e goldens differed" >&2; exit 1; }
}
# The headless variant must keep building, or it rots unnoticed.
st_headless() {
  # Its own target dir: the default release binary stays untouched. No daemon: the package's
  # resident compiler is one queue, and this build would stall the main package's check there.
  export SHIBA_DAEMON=0
  "$shibac" $flags build --release --no-default-features --features keyring --target-dir "$headless_dir"
  # ...and start: no args prints TUI_ABSENT_MESSAGE and exits 2; --version exits 0.
  bin=$headless_dir/shiba/release/shibacode
  msg=$(set +e; "$bin" </dev/null 2>&1; echo "rc=$?")
  [ "$msg" = "built without the TUI; use headless
rc=2" ] || { echo "gate: headless variant smoke failed: $msg" >&2; exit 1; }
  "$bin" --version >/dev/null || { echo "gate: headless variant --version failed" >&2; exit 1; }
  # ...and --gui refuses rather than starting a host this build has no window for.
  for flag in --gui --gui-browser; do
    guimsg=$(set +e; "$bin" "$flag" </dev/null 2>&1; echo "rc=$?")
    [ "$guimsg" = "this build has no GUI (built without the gui feature)
rc=2" ] || { echo "gate: headless variant $flag smoke failed: $guimsg" >&2; exit 1; }
  done
}
# The helper is a second package with its own binary, so the gate has
# to build it or the native `--gui` rots unseen. The binary links AppKit/WebKit
# on macOS and WebView2 on Windows; Linux has no webview backend.
# The helper's own tests: `shibac test` at the root does not reach a second
# package, so without this the nav guard, the argument parser, the saved frame
# and the protocol would never run in the gate. They run on every platform the
# package's pure modules compile on -- only the *binary* needs a webview.
st_webview() {
  ( cd webview && "$shibac" $flags test ) || { echo "gate: the webview helper's tests failed" >&2; exit 1; }
  case $(uname -s 2>/dev/null) in
    Darwin|MINGW*|MSYS*|CYGWIN*)
      # The binary is built where a backend exists: AppKit/WebKit on macOS, WebView2
      # on Windows. Git Bash needs TMPDIR pointing at a drive-rooted temp:
      # shibac reads the POSIX `/tmp` spelling otherwise.
      ( cd webview && TMPDIR="${TEMP:-${TMPDIR:-/tmp}}" "$shibac" $flags build --release ) \
        || { echo "gate: the webview helper did not build" >&2; exit 1; }
      ;;
    *)
      # Any other platform (Linux) has no webview backend. The skip is announced rather than silent: the
      # helper is untested as a binary there, and a gate that says nothing would read
      # as if it had been built.
      echo "gate: skipping the webview release build (no webview backend here: AppKit/WebKit are macOS-only and WebView2 is Windows-only); its tests above still ran" >&2
      ;;
  esac
}
# The GUI front end and its command table.
# `npm ci` again only when the lockfile is newer than the install that read it.
st_gui() {
  if [ ! -d gui/node_modules ] || [ gui/package-lock.json -nt gui/node_modules/.package-lock.json ]; then
    npm --prefix gui ci --prefer-offline || { echo "gate: npm ci failed" >&2; exit 1; }
  fi
  node scripts/gen-gui-commands.mjs --check || { echo "gate: data/gui/commands.json drifted" >&2; exit 1; }
  npm --prefix gui run typecheck || { echo "gate: gui typecheck failed" >&2; exit 1; }
  npm --prefix gui run lint || { echo "gate: gui lint failed" >&2; exit 1; }
  npm --prefix gui run build || { echo "gate: gui build failed" >&2; exit 1; }
  npm --prefix gui test || { echo "gate: gui tests failed" >&2; exit 1; }
}
# The VT harness, screen-for-screen against the goldens. The pty scenarios are
# timing-sensitive: the runner scales its settle windows to the measured load.
st_tui() {
  cores=$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 2)
  jobs=$(( cores / 2 ))
  [ "$jobs" -le 8 ] || jobs=8
  [ "$jobs" -ge 1 ] || jobs=1
  "$PYTHON" tests/e2e/tui/run.py -j "${TUI_JOBS:-$jobs}" --bin "$PWD/$default_bin" || { echo "gate: TUI goldens differed" >&2; exit 1; }
}
# Size, startup and the decode throughput floor (ndjson_tokens_per_s_min).
st_budgets() {
  [ -f scripts/budgets.sh ] || { echo "gate: missing scripts/budgets.sh" >&2; exit 1; }
  sh scripts/budgets.sh --wire || { echo "gate: budgets failed" >&2; exit 1; }
}

# ---- child dispatch ---------------------------------------------------------
if [ -n "${GATE_CHILD:-}" ]; then run_stage "$GATE_NAME" "$GATE_CHILD"; fi

# ---- parent ------------------------------------------------------------------
full=0
if [ -n "${CI:-}" ] || [ "${GATE_FULL:-}" = 1 ]; then full=1; fi
t_gate=$(now)
# Kill every stage's process group (each stage is its own session leader, so pgid == pid).
# `kill -s TERM -- -PGID` is the form dash, bash and BSD sh all accept.
kill_stages() {
  if [ -n "$on_windows" ]; then
    # taskkill /T takes a stage's whole process tree. The Windows pid was stored at launch ($work/wp.*),
    # because /proc/<pid>/winpid is gone once the stage's own sh has exited with children still running.
    # No TERM grace pass: killing the parent first orphans its children, and /T then cannot find them.
    ws=
    for f in "$work"/wp.*; do [ -f "$f" ] && ws="$ws $(cat "$f")"; done
    for w in $ws; do taskkill //T //F //PID "$w" >/dev/null 2>&1 || true; done
    # Last resort: any child of this gate shell still alive (our msys children, tree-killed through winpid).
    for c in $(ps | awk -v me="$$" '$2 == me {print $1}' 2>/dev/null); do
      cw=$(cat "/proc/$c/winpid" 2>/dev/null || true)
      [ -z "$cw" ] || taskkill //T //F //PID "$cw" >/dev/null 2>&1 || true
    done
    pids=
    return 0
  fi
  for p in $pids; do kill -s TERM -- "-$p" 2>/dev/null || kill -s TERM "$p" 2>/dev/null || true; done
  [ -z "$pids" ] || sleep 1
  for p in $pids; do kill -s KILL -- "-$p" 2>/dev/null || true; done
  pids=
}
# The INT/TERM trap exits, so EXIT runs this on every path.
release_all() {
  trap '' INT TERM
  kill_stages
  rm -rf "$work"
}
trap release_all EXIT
trap 'exit 130' INT TERM

# launch <name> <fn> [capture]: run the stage in a new session (python's os.setsid then exec: no
# setsid(1) on macOS, and no job control needed, so it works under dash with no tty).
# SIGINT is reset because `&` ignores it, and the shibac daemon and the pty tests' shells would inherit that.
# `capture` sends its output to $work/<name>.log, printed in order by `await`.
launch() {
  export GATE_CHILD=$2 GATE_NAME=$1 GATE_WORK=$work skip_web
  if [ -n "$on_windows" ]; then
    if [ "${3:-}" = capture ]; then sh "$self" >"$work/$1.log" 2>&1 </dev/null & else sh "$self" </dev/null & fi
  elif [ "${3:-}" = capture ]; then
    "$PYTHON" -c 'import os,signal,sys; signal.signal(signal.SIGINT, signal.SIG_DFL); os.setsid(); os.execvp("sh", ["sh"] + sys.argv[1:])' "$self" >"$work/$1.log" 2>&1 </dev/null &
  else
    "$PYTHON" -c 'import os,signal,sys; signal.signal(signal.SIGINT, signal.SIG_DFL); os.setsid(); os.execvp("sh", ["sh"] + sys.argv[1:])' "$self" </dev/null &
  fi
  eval "pid_$1=$!"
  pids="$pids $!"
  if [ -n "$on_windows" ]; then cat "/proc/$!/winpid" >"$work/wp.$!" 2>/dev/null || rm -f "$work/wp.$!"; fi
  unset GATE_CHILD GATE_NAME GATE_WORK
}
fail_stage() {
  echo "gate: stage $1 FAILED" >&2
  if [ -f "$work/$1.log" ]; then cat "$work/$1.log" >&2; fi
  # Printed once: under GATE_KEEP_GOING `await` would print it again as "ran concurrently".
  rm -f "$work/$1.log"
  [ -z "${GATE_KEEP_GOING:-}" ] || { echo "$1" >>"$work/failed"; return 0; }
  exit 1
}
# failed <name>: this stage was already reported under GATE_KEEP_GOING.
failed() { [ -f "$work/failed" ] && grep -qx "$1" "$work/failed"; }
# await <name>: block until the stage ends; any stage failing meanwhile aborts the gate
# (the EXIT trap kills the rest). A captured stage's log is printed here, in order.
# Liveness is the status file, not `kill -0` (an exited, unreaped child still answers it):
# a stage whose process is gone or a zombie without a status file is a failure.
await() {
  eval "p=\$pid_$1"
  while [ ! -f "$work/$1.rc" ]; do
    for f in "$work"/*.rc; do
      [ -f "$f" ] || continue
      n=${f##*/}
      n=${n%.rc}
      [ "$(cat "$f")" = 0 ] || failed "$n" || fail_stage "$n"
    done
    [ -f "$work/$1.rc" ] && break
    if [ -n "$on_windows" ]; then
      if kill -0 "$p" 2>/dev/null; then st=S; else st=; fi # msys ps has no -o
    else
      st=$(ps -o stat= -p "$p" 2>/dev/null || true)
    fi
    case "$st" in
      "" | Z*)
        sleep 1 # the status file may land just after the process exits
        [ -f "$work/$1.rc" ] || { fail_stage "$1"; return 0; }
        ;;
    esac
    [ -f "$work/$1.rc" ] || sleep 1
  done
  [ "$(cat "$work/$1.rc")" = 0 ] || failed "$1" || fail_stage "$1"
  wait "$p" 2>/dev/null || true
  if [ -f "$work/$1.log" ]; then
    echo "gate: ---- $1 (ran concurrently) ----"
    cat "$work/$1.log"
  fi
  pids=$(echo " $pids " | sed "s/ $p / /")
  rm -f "$work/wp.$p"
}
# serial <name> <fn>: a stage that runs alone, output streamed.
serial() { launch "$1" "$2"; await "$1"; }

# ---- change-based skips (local only; CI or GATE_FULL=1 runs everything) -----
. scripts/gate_skip.sh
gate_ver=$("$shibac" --version 2>/dev/null | head -1 || true)
shibac_bin=$(command -v "$shibac" 2>/dev/null || true)
if [ -n "$shibac_bin" ] && [ -f "$shibac_bin" ]; then gate_ver="$gate_ver $($gate_shacmd <"$shibac_bin" | cut -d' ' -f1)"; fi
parts=target/.gate-green-parts
part_names="gui webview test e2e tui"
part_paths() {
  case $1 in
    gui) echo "$gate_gui_paths" ;; webview) echo "$gate_web_paths" ;; test) echo "$gate_test_paths" ;;
    e2e | tui) echo "$gate_tui_paths" ;;
  esac
}
part_hash() { if [ "$1" = webview ]; then gate_hash webview $(part_paths webview); else gate_hash . $(part_paths "$1"); fi; }
skip_gui= skip_web= skip_test= skip_e2e= skip_tui=
for part in $part_names; do
  h=$(part_hash "$part")
  eval "start_$part=\$h"
  gate_can_skip "$parts" "$part" "$h" || continue
  case $part in
    gui) [ -d gui/node_modules ] && [ -d gui/dist ] || continue; skip_gui=1 ;;
    webview) [ -d webview/target ] || continue; skip_web=1 ;;
    test) skip_test=1 ;; e2e) skip_e2e=1 ;; tui) skip_tui=1 ;;
  esac
  echo "gate: skipping $part (no changes under $(part_paths "$part") since it passed at $(gate_green_sha "$parts" "$part"); GATE_FULL=1 forces)"
done
# passed <part>: record the stage now, so a later failure does not rerun it. Not if the tree changed under it.
passed() {
  failed "$1" && return 0
  eval "h=\$start_$1"
  if [ "$h" = "$(part_hash "$1")" ]; then mkdir -p target; gate_record "$parts" "$1" "$h"
  else echo "gate: the tree changed while $1 ran; skip record not written"; fi
}

# ---- run --------------------------------------------------------------------
# The GUI pipeline, the headless variant (own target dir) and the webview package run beside the
# main package's fmt..ratchets; all are joined before the test run, whose pty tests flake under load.
if [ -z "$skip_gui" ]; then launch gui st_gui capture; fi
launch headless st_headless capture
if [ -z "$skip_web" ]; then launch webview st_webview capture; fi
serial fmt st_fmt
serial check st_check
serial headless_check st_headless_check
serial ratchets st_ratchets
if [ -z "$skip_gui" ]; then await gui; passed gui; fi
await headless
if [ -z "$skip_web" ]; then await webview; passed webview; fi
if [ -z "$skip_test" ]; then serial test st_test; passed test; fi
serial build st_build
serial install st_install
launch test_scripts st_test_scripts capture
if [ -z "$skip_e2e" ]; then serial e2e st_e2e; passed e2e; fi
await test_scripts
if [ -n "$skip_tui" ]; then :
elif [ -n "$on_windows" ]; then
  echo "gate: skip tui on Windows (the goldens drive a Unix pty: pty.fork, termios, fcntl.ioctl)"
  echo tui >>"$work/skipped"
else serial tui st_tui; passed tui; fi
serial budgets st_budgets

# Stages skipped because the platform cannot run them (not the change-based skips above, which
# rest on an earlier green). Repeated here so they cannot scroll past unseen.
if [ -f "$work/skipped" ]; then
  echo "gate: SKIPPED stages (platform): $(tr '\n' ' ' <"$work/skipped")" >&2
  [ ! -f "$work/failed" ] || echo "gate: (also failed stages below)" >&2
fi
if [ -f "$work/failed" ]; then
  echo "gate: FAILED stages: $(tr '\n' ' ' <"$work/failed")" >&2
  sort -rn "$work/times" | sed 's/^/gate:   /'
  exit 1
fi
echo "gate: stage times (s, slowest first; concurrent stages overlap)"
sort -rn "$work/times" | sed 's/^/gate:   /'
echo "gate: total $(( $(now) - t_gate ))s"
if [ -f "$work/skipped" ]; then echo "gate: SKIPPED stages (platform): $(tr '\n' ' ' <"$work/skipped")"; fi
exit 0
