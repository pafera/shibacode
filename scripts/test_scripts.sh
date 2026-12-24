#!/bin/sh
# Every script that runs `shibac` honours `SHIBAC` and `SHIBAC_FLAGS`.
#
#   sh scripts/test_scripts.sh
#
# A stuck daemon used to mean editing the script or wrapping every call by hand.
# `SHIBAC_FLAGS=--no-daemon` is the escape hatch, and `SHIBAC` picks the binary
# (a worktree's `target/release/shibac`, say). Both are checked here against a
# fake `shibac` that logs the argv it was given and prints nothing, so the
# script's own parsing sees an empty result and exits early.
set -eu
cd "$(dirname "$0")/.."

fail=0
note() { echo "test_scripts: $*" >&2; fail=1; }

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
log=$scratch/argv
fake=$scratch/shibac
cat >"$fake" <<'SH'
#!/bin/sh
for a in "$@"; do printf '[%s]' "$a" >>"$SHIBAC_TEST_LOG"; done
printf '\n' >>"$SHIBAC_TEST_LOG"
exit 0
SH
chmod +x "$fake"

# run <script>: the argv the script passed to `shibac`, one line per call.
run() {
  : >"$log"
  flags=
  [ "$1" = - ] || flags=$1
  SHIBAC_AUTO_UNSANDBOXED=0 SHIBAC_TEST_LOG=$log SHIBAC=$fake SHIBAC_FLAGS=$flags sh "$2" >/dev/null 2>&1 || true
  cat "$log"
}

want() { # want <flags|-> <script> <expected argv, bracketed>
  got=$(run "$1" "$2" | head -1)
  if [ "$1" = - ]; then
    exp="$3"
  else
    exp="[$1]$3"
  fi
  [ "$got" = "$exp" ] || note "$2 passed '$got', wanted '$exp'"
}

want - scripts/warnings.sh '[check][--tests]'
want --no-daemon scripts/warnings.sh '[check][--tests]'
want - scripts/idioms.sh '[check][--canonical][--json][--tests]'
want --no-daemon scripts/idioms.sh '[check][--canonical][--json][--tests]'

# gate.sh builds, so it is not run here; `sh -n` proves it parses and its argv
# is read off its source.
sh -n scripts/gate.sh || note 'gate.sh does not parse'
# Anchored patterns: a bare `"$shibac" $flags test` also matches the webview
# line, so deleting the host one would still pass. Each pattern names the exact
# command line it guards.
for pattern in '"$shibac" $flags check' '"$shibac" $flags fmt --check' 'out=$("$shibac" $flags test' \
               '"$shibac" $flags build --release$' '"$shibac" $flags build --release --no-default-features --features keyring' \
               '( cd webview && "$shibac" $flags test )' 'cd webview && TMPDIR="${TEMP:-${TMPDIR:-/tmp}}" "$shibac" $flags build --release )'; do
  if [ "$pattern" = '"$shibac" $flags build --release$' ]; then
    grep -qE '^[[:space:]]*"\$shibac" \$flags build --release$' scripts/gate.sh || note "gate.sh lost '$pattern'"
  else
    grep -qF "$pattern" scripts/gate.sh || note "gate.sh lost '$pattern'"
  fi
done
# The webview helper's release build runs on macOS and on Windows (WebView2), and only
# Linux announces a skip. Stripping the comment lines keeps a comment from satisfying the grep.
if ! grep -v '^[[:space:]]*#' scripts/gate.sh | grep -qF 'MINGW*|MSYS*|CYGWIN*)' ; then
  note 'gate.sh no longer builds the webview helper on Windows'
fi
if grep -v '^[[:space:]]*#' scripts/gate.sh | grep -qF 'skipping the webview release build (AppKit/WebKit are macOS-only)' ; then
  note 'gate.sh still claims the webview build is macOS-only'
fi
# gate.sh's change-based skips (docs-only skips the TUI goldens; src/ or CI=1 runs them).
sh scripts/test_gate_skip.sh || note 'test_gate_skip.sh failed'
sh -n scripts/gate_skip.sh || note 'gate_skip.sh does not parse'
grep -qF 'SHIBAC_FLAGS=--no-daemon sh scripts/gate.sh bypasses a stuck daemon.' scripts/gate.sh \
  || note 'gate.sh does not document SHIBAC_FLAGS'

# The installers, the budget probe and the release build with it too.
for script in scripts/install-macos.sh scripts/install-linux.sh scripts/budgets.sh scripts/release.sh scripts/bundle-macos.sh scripts/test_action.sh; do
  grep -qF 'SHIBAC_FLAGS' "$script" || note "$script does not honour SHIBAC_FLAGS"
  sh -n "$script" || note "$script does not parse"
done
# Mentioning is not honouring: every script that invokes shibac must expand
# SHIBAC_FLAGS in an actual command. Comments alone do not count, so the check
# strips them first. bundle-macos.sh consumes release staging and never invokes
# shibac, so it must say so instead.
for script in scripts/install-macos.sh scripts/install-linux.sh scripts/budgets.sh scripts/release.sh scripts/test_action.sh; do
  # The assignment line (`SHIBAC_FLAGS="${SHIBAC_FLAGS:-}"`) matches a bare
  # expansion test, so require the expansion on a line that also invokes the
  # compiler — otherwise deleting every build line still passes.
  grep -v '^[[:space:]]*#' "$script" \
    | grep -qE '\$SHIBAC_FLAGS|\$\{SHIBAC_FLAGS' \
    || note "$script never expands SHIBAC_FLAGS in an actual compiler invocation"
  # ...and the expansion must sit on a line that runs the compiler, not on the
  # assignment (`SHIBAC_FLAGS="${SHIBAC_FLAGS:-}"`) that precedes it.
  grep -v '^[[:space:]]*#' "$script" \
    | grep -E '\$SHIBAC_FLAGS|\$\{SHIBAC_FLAGS' \
    | grep -qE '\b(build|check|test|fmt)\b' \
    || note "$script expands SHIBAC_FLAGS but never passes it to a compiler command"
done
grep -qF 'are accepted (and unused)' scripts/bundle-macos.sh || note 'bundle-macos.sh must document SHIBAC_FLAGS as accepted-but-unused'
# The stub escapes are explicit arguments, never environment variables a
# stray shell could set for a real release build.
grep -q 'SHIBACODE_RELEASE_TEST' scripts/release.sh && note 'release.sh still honours the SHIBACODE_RELEASE_TEST env bypass'
grep -q 'SHIBACODE_BUNDLE_TEST' scripts/bundle-macos.sh && note 'bundle-macos.sh still honours the SHIBACODE_BUNDLE_TEST env bypass'
# ...and the stubbing flags must refuse a real checkout, or the bypass just moved.
grep -q 'refusing to stub a real release' scripts/release.sh || note 'release.sh accepts --stub-binaries in a real checkout'
grep -q 'refusing to stub a real bundle' scripts/bundle-macos.sh || note 'bundle-macos.sh accepts --stub-assets in a real checkout'

# release.sh --self-test: a fake shibac writes stub binaries and the
# packaging steps (stage, tar, checksum) run into a temp dir.
if ! sh scripts/release.sh --self-test >"$scratch/release-self-test.log" 2>&1; then
  note 'release.sh --self-test failed'
  cat "$scratch/release-self-test.log" >&2
fi

# bundle-macos.sh --self-test: stub binaries are bundled into a temp
# ShibaCode.app + dmg and the tree + Info.plist are checked.
# It needs plutil and hdiutil, so it runs on macOS only; elsewhere the skip is announced.
if [ "$(uname -s)" != Darwin ]; then
  echo 'test_scripts: skip: bundle-macos.sh --self-test (macOS only: plutil, hdiutil)' >&2
elif ! sh scripts/bundle-macos.sh --self-test >"$scratch/bundle-self-test.log" 2>&1; then
  note 'bundle-macos.sh --self-test failed'
  cat "$scratch/bundle-self-test.log" >&2
fi

# openssl-static.sh: a tarball whose sha256 is not the pinned one is refused
# before extraction and leaves no prefix; a provisioned prefix (stamp + archives)
# is reused without a download. Offline: the URL is a local file:// tarball.
if [ "$(uname -s)" = Linux ]; then
  sh -n scripts/openssl-static.sh || note 'openssl-static.sh does not parse'
  grep -qE '^SHA256=[0-9a-f]{64}$' scripts/openssl-static.sh || note 'openssl-static.sh lost its pinned sha256'
  ossl_ver=$(sed -n 's/^VERSION=//p' scripts/openssl-static.sh)
  mkdir -p "$scratch/ossl-bad/openssl-$ossl_ver"
  printf '#!/bin/sh\necho pwned >&2\nexit 1\n' >"$scratch/ossl-bad/openssl-$ossl_ver/Configure"
  chmod +x "$scratch/ossl-bad/openssl-$ossl_ver/Configure"
  tar -czf "$scratch/ossl-bad.tar.gz" -C "$scratch/ossl-bad" "openssl-$ossl_ver"
  rc=0
  SHIBA_OPENSSL_URL="file://$scratch/ossl-bad.tar.gz" SHIBA_OPENSSL_PREFIX="$scratch/ossl/prefix" \
    sh scripts/openssl-static.sh >/dev/null 2>"$scratch/ossl-bad.log" || rc=$?
  [ "$rc" != 0 ] || note 'openssl-static.sh accepted a tarball with the wrong sha256'
  grep -q 'sha256 mismatch' "$scratch/ossl-bad.log" || note "openssl-static.sh did not report the sha256 mismatch: $(cat "$scratch/ossl-bad.log")"
  [ ! -e "$scratch/ossl/prefix" ] || note 'openssl-static.sh left a prefix after a rejected download'
  ! grep -q pwned "$scratch/ossl-bad.log" || note 'openssl-static.sh ran a tarball it had not verified'
  [ -z "$(ls -A "$scratch/ossl" 2>/dev/null | grep -v '\.lock$')" ] || note "openssl-static.sh left staging dirs: $(ls -A "$scratch/ossl")"
  # Cache hit: the stamp of the pinned version + archives -> prefix printed, no download.
  ossl_opts="$(sed -n 's/^OPTIONS="\(.*\)"$/\1/p' scripts/openssl-static.sh) $(sed -n 's/^BUILD_PREFIX=//p' scripts/openssl-static.sh)"
  pinned=$ossl_ver-$(sed -n 's/^SHA256=//p' scripts/openssl-static.sh)-$(printf '%s' "$ossl_opts" | sha256sum | cut -c1-12)
  mkdir -p "$scratch/ossl-hit/lib/pkgconfig"
  : >"$scratch/ossl-hit/lib/libssl.a"; : >"$scratch/ossl-hit/lib/libcrypto.a"; : >"$scratch/ossl-hit/lib/pkgconfig/openssl.pc"
  : >"$scratch/ossl-hit/.shiba-openssl-$pinned"
  got=$(SHIBA_OPENSSL_URL="file://$scratch/no-such.tar.gz" SHIBA_OPENSSL_PREFIX="$scratch/ossl-hit" \
    sh scripts/openssl-static.sh 2>/dev/null) || note 'openssl-static.sh did not reuse a provisioned prefix'
  [ "$got" = "$scratch/ossl-hit" ] || note "openssl-static.sh printed '$got' for a provisioned prefix"
  # A stamp of another version is not a hit: it rebuilds (here: the download fails).
  mv "$scratch/ossl-hit/.shiba-openssl-$pinned" "$scratch/ossl-hit/.shiba-openssl-0.0.0-old"
  if SHIBA_OPENSSL_URL="file://$scratch/no-such.tar.gz" SHIBA_OPENSSL_PREFIX="$scratch/ossl-hit" \
      sh scripts/openssl-static.sh >/dev/null 2>&1; then
    note 'openssl-static.sh reused a prefix stamped with another version'
  fi
  # A relative or shared prefix is refused (it would be rm -rf'd on a rebuild).
  for bad in relative/prefix "$HOME" /usr; do
    if SHIBA_OPENSSL_PREFIX="$bad" sh scripts/openssl-static.sh >/dev/null 2>&1; then
      note "openssl-static.sh accepted the prefix '$bad'"
    fi
  done
fi

# Action.yml's install + run steps, end to end against a fake LLM.
# test_action.sh drives the real binary (or a staged tarball of it), so it
# is run for real here, like release.sh --self-test above.
# action.yml publishes no Windows release (its install step errors on Windows runners), so on a
# Windows host there is nothing to install and the skip is announced.
case $(uname -s) in
  MINGW* | MSYS* | CYGWIN*)
    echo 'test_scripts: skip: test_action.sh (action.yml has no Windows release)' >&2 ;;
  *)
    if ! SHIBACODE_NO_AUDIO=1 sh scripts/test_action.sh >"$scratch/test-action.log" 2>&1; then
      note 'test_action.sh failed'
      cat "$scratch/test-action.log" >&2
    fi ;;
esac

# Budgets.sh also finds the Windows release binary (`target/*/release/shibacode.exe`, i.e.
# target/shiba/release/ on Windows). An MSYS glob for `shibacode` matches the .exe while printing
# the name without it, which Python on Windows cannot open, so the Windows branch names the .exe and
# the POSIX branch is unchanged.
grep -qF 'target/*/release/shibacode.exe target/release/shibacode.exe' scripts/budgets.sh \
  || note 'budgets.sh does not look for shibacode.exe'
grep -v '^[[:space:]]*#' scripts/budgets.sh | grep -qF 'MINGW* | MSYS* | CYGWIN*)' \
  || note 'budgets.sh does not pick the .exe lookup with a host case'
grep -v '^[[:space:]]*#' scripts/budgets.sh | grep -qF 'ls target/*/release/shibacode target/release/shibacode 2>/dev/null' \
  || note 'budgets.sh lost the POSIX binary lookup'
# The Windows binary lookup end to end, with no release build: a scratch tree whose
# target/shiba/release/shibacode.exe is too big stops at the size check, which proves the file was
# found (a missing one says "no release binary").
case $(uname -s 2>/dev/null) in
  MINGW* | MSYS* | CYGWIN*)
  wt=$scratch/budgets-wt
  mkdir -p "$wt/scripts" "$wt/target/shiba/release"
  cp scripts/budgets.sh scripts/python.sh scripts/unsandboxed.sh budgets.toml "$wt/scripts/"
  mv "$wt/scripts/budgets.toml" "$wt/budgets.toml"
  dd if=/dev/zero of="$wt/target/shiba/release/shibacode.exe" bs=1048576 count=30 2>/dev/null
  out=$(SHIBAC_AUTO_UNSANDBOXED=0 sh "$wt/scripts/budgets.sh" 2>&1 || true)
  case "$out" in
    *"budgets: size 31457280 > 29989274"*) ;;
    *) note "budgets.sh did not find target/shiba/release/shibacode.exe: $out" ;;
  esac ;;
esac

# scripts/bench/bench.py must import and parse with no POSIX-only modules, and keep fcntl,
# termios and pty inside the ImportError guard. Python only: no binary needed.
( . scripts/python.sh
  "$PYTHON" - <<'PY' || exit 1
import ast, os, sys
path = os.path.join(os.getcwd(), "scripts", "bench", "bench.py")
src = open(path, encoding="utf-8").read()
tree = ast.parse(src, path)  # a syntax error fails here
plain, guarded = set(), set()
for node in tree.body:
    if isinstance(node, ast.Import):
        plain |= {a.name for a in node.names}
    elif isinstance(node, ast.Try):
        for sub in ast.walk(node):
            if isinstance(sub, ast.Import):
                guarded |= {a.name for a in sub.names}
for name in ("fcntl", "termios", "pty"):
    if name in plain:
        sys.exit("bench.py imports %s at module level: it must sit inside the try/except ImportError guard" % name)
    if name not in guarded:
        sys.exit("bench.py no longer imports %s inside the platform guard" % name)
for needle in ("os.name == \"nt\"", "os.name != \"nt\"", "PTY_WHY"):
    if needle not in src:
        sys.exit("bench.py lost %s" % needle)
# The Windows calls by AST (a comment or docstring mentioning the name does not count).
calls = set()
for node in ast.walk(tree):
    if isinstance(node, ast.Attribute):
        v = node.value
        base = v.id if isinstance(v, ast.Name) else (v.attr if isinstance(v, ast.Attribute) else "")
        calls.add(base + "." + node.attr)
    elif isinstance(node, ast.FunctionDef):
        calls.add("def:" + node.name)
for want in ("msvcrt.locking", "psapi.GetProcessMemoryInfo", "def:lock_base", "def:peak_rss"):
    if want not in calls:
        sys.exit("bench.py lost the Windows call %s" % want)
PY
) || note 'bench.py keeps its POSIX-only imports behind the platform guard'

# The Windows lock really serialises two processes (POSIX keeps flock, unchanged): a child
# holds <BASE>.lock, then this process's lock_base must wait for it.
case $(uname -s 2>/dev/null) in
  MINGW* | MSYS* | CYGWIN*)
    ( . scripts/python.sh
      "$PYTHON" - "$scratch/shibabench-locktest.lock" <<'PY' || exit 1
import os, subprocess, sys, time
paths = [os.path.join(os.getcwd(), "scripts", "bench"),
         os.path.join(os.getcwd(), "tests", "e2e"),
         os.path.join(os.getcwd(), "tests", "e2e", "fakellm")]
sys.path[:0] = paths
import bench as B
path = sys.argv[1]
try:
    os.remove(path)
except OSError:
    pass
child = ("import sys, time\n"
         "sys.path[:0] = %r\n"
         "import bench as B\n"
         "held = B.lock_base(%r)\n"
         "print('held', flush=True)\n"
         "time.sleep(1.0)\n") % (paths, path)
p = subprocess.Popen([sys.executable, "-c", child], stdout=subprocess.PIPE, text=True)
if p.stdout.readline().strip() != "held":
    sys.exit("the child process never took the lock")
t0 = time.perf_counter()
lock = B.lock_base(path)
waited = time.perf_counter() - t0
lock.close()
p.wait(timeout=60)
try:
    os.remove(path)
except OSError:
    pass
if waited < 0.4:
    sys.exit("lock_base did not wait for the lock the child held (%.2fs)" % waited)
print("bench lock: waited %.1fs for the other process" % waited)
PY
    ) || note 'bench.py lock_base does not serialise two processes on Windows' ;;
esac

# unsandboxed.sh: on a Windows shell it adds --allow-unsandboxed-build to SHIBAC_FLAGS once,
# SHIBAC_AUTO_UNSANDBOXED=0 opts out, and on any other host it adds nothing. A fake `uname`
# first on PATH picks the host.
mkdir -p "$scratch/uname-win" "$scratch/uname-mac"
printf '#!/bin/sh\necho MINGW64_NT-10.0-19045\n' >"$scratch/uname-win/uname"
printf '#!/bin/sh\necho Darwin\n' >"$scratch/uname-mac/uname"
chmod +x "$scratch/uname-win/uname" "$scratch/uname-mac/uname"
flags_after() { # flags_after <uname dir> <SHIBAC_AUTO_UNSANDBOXED> <SHIBAC_FLAGS>
  PATH="$1:$PATH" SHIBAC_AUTO_UNSANDBOXED=$2 SHIBAC_FLAGS=$3 \
    sh -c '. scripts/unsandboxed.sh; printf "[%s]" "$SHIBAC_FLAGS"'
}
got=$(flags_after "$scratch/uname-win" 1 '')
[ "$got" = '[ --allow-unsandboxed-build]' ] || note "unsandboxed.sh on Windows gave $got"
got=$(flags_after "$scratch/uname-win" 1 '--no-daemon')
[ "$got" = '[--no-daemon --allow-unsandboxed-build]' ] || note "unsandboxed.sh kept other flags as $got"
got=$(flags_after "$scratch/uname-win" 1 '--allow-unsandboxed-build --no-daemon')
[ "$got" = '[--allow-unsandboxed-build --no-daemon]' ] || note "unsandboxed.sh added the flag twice: $got"
got=$(flags_after "$scratch/uname-win" 0 '--no-daemon')
[ "$got" = '[--no-daemon]' ] || note "SHIBAC_AUTO_UNSANDBOXED=0 still added the flag: $got"
got=$(flags_after "$scratch/uname-mac" 1 '--no-daemon')
[ "$got" = '[--no-daemon]' ] || note "unsandboxed.sh added the flag off Windows: $got"

# The TUI runner's own tests; it needs a Unix pty.
case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*) ;;
  *)
    . scripts/python.sh
    "$PYTHON" -m unittest tests/e2e/tui/test_run.py >"$scratch/test_run.log" 2>&1 ||
      { cat "$scratch/test_run.log" >&2; note 'tests/e2e/tui/test_run.py failed'; }
    ;;
esac

[ "$fail" = 0 ] || { echo 'test_scripts: FAIL' >&2; exit 1; }
echo 'test_scripts: ok'
