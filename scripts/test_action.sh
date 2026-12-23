#!/bin/sh
# Run action.yml's install + run steps end to end, locally.
#
#   sh scripts/test_action.sh
#
# The `run:` blocks of the "Install shibacode" and "Run shibacode" steps are
# extracted from action.yml with a tiny indentation-based python3 extractor
# (no YAML parser) and executed under bash with the composite's env mapping:
# RUNNER_TEMP / GITHUB_PATH / GITHUB_OUTPUT in a temp dir, the install step
# downloading from SHIBACODE_DOWNLOAD_URL=file://…,
# and the run step pointed at tests/e2e/fakellm answering one text round.
# Asserts ok=true and a non-empty final-message in GITHUB_OUTPUT.
#
# Tarball: staged here from the real binary at target/shiba/release/shibacode
# (rebuilt first when missing or older than src/ — the gate runs this before
# its own build step), plus the webview helper (required on Darwin; built here
# when missing). Elsewhere there is no webview backend, so a missing helper is
# left out: the action's steps never run it. The binary is a plain
# `shibac build --release`, so no static OpenSSL is needed (release.sh alone
# enforces that). A dist/ tarball is used only when no fresh binary exists.
# Never a stub: the run step drives a
# real headless run against the fake LLM. SHIBAC / SHIBAC_FLAGS pick the
# compiler, as in install-macos.sh.
# SHIBACODE_NO_AUDIO=1 is set for every binary this starts.
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
. scripts/unsandboxed.sh
export SHIBACODE_NO_AUDIO=1
SHIBAC="${SHIBAC:-$(command -v shibac || echo "$HOME/bin/shibac")}"
SHIBAC_FLAGS="${SHIBAC_FLAGS:-}"

die() { echo "test_action: $*" >&2; exit 1; }
. "$ROOT/scripts/python.sh"

work=$(mktemp -d)
fake_pid=
cleanup() {
  [ -n "$fake_pid" ] && kill "$fake_pid" 2>/dev/null || true
  rm -rf "$work"
}
trap 'exit 130' INT TERM
trap cleanup EXIT

# --- extract the two run: blocks (indentation-based, no YAML parser) -------
"$PYTHON" - "$ROOT/action.yml" "$work" <<'PY'
import re, sys

path, outdir = sys.argv[1], sys.argv[2]
lines = open(path, encoding="utf-8").read().splitlines()

def blocks(name):
    """Yield the literal `run: |` body of the step whose `- name:` is `name`."""
    i = 0
    while i < len(lines):
        m = re.match(r"^(\s*)- name:\s*(.*)$", lines[i])
        if m and m.group(2).strip() == name:
            dash = len(m.group(1))
            j = i + 1
            while j < len(lines):
                m2 = re.match(r"^(\s*)run:\s*\|\s*$", lines[j])
                if m2:
                    base = len(m2.group(1)) + 2
                    body = []
                    j += 1
                    while j < len(lines):
                        ln = lines[j]
                        if ln.strip() == "":
                            body.append("")
                            j += 1
                            continue
                        indent = len(ln) - len(ln.lstrip(" "))
                        if indent < base:
                            break
                        body.append(ln[base:])
                        j += 1
                    yield "\n".join(body) + "\n"
                    return
                # the next step starts at the same dash indent
                if re.match(r"^\s*- (name|uses|id):", lines[j]) and \
                        len(lines[j]) - len(lines[j].lstrip(" ")) <= dash:
                    break
                j += 1
            return
        i += 1
    return

for step, fname in (("Install shibacode", "install.sh"), ("Run shibacode", "run.sh")):
    got = list(blocks(step))
    if not got:
        sys.exit(f"test_action: no run: block found for step {step!r} in {path}")
    with open(f"{outdir}/{fname}", "w", encoding="utf-8") as f:
        f.write(got[0])
print("test_action: extracted install.sh + run.sh from action.yml")
PY
[ -s "$work/install.sh" ] && [ -s "$work/run.sh" ] || die "extraction produced an empty script"
grep -qE '^[[:space:]]*url="\$SHIBACODE_DOWNLOAD_URL"' "$work/install.sh" || die "install step lost the SHIBACODE_DOWNLOAD_URL override"
grep -qF 'github.com/${RELEASE_REPO}/releases/' "$work/install.sh" || die "install step lost the RELEASE_REPO download URL"

# --- stage the tarball the install step downloads ---------------------------
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) host_triple=aarch64-apple-darwin ;;
  Darwin-x86_64) host_triple=x86_64-apple-darwin ;;
  Linux-arm64) host_triple=aarch64-unknown-linux-gnu ;;
  Linux-x86_64) host_triple=x86_64-unknown-linux-gnu ;;
  *) die "cannot derive host triple from $(uname -s)-$(uname -m)" ;;
esac
triple=${SC_TRIPLE:-$host_triple}
bin="$ROOT/target/shiba/release/shibacode"
helper="$ROOT/webview/target/shiba/release/shibacode-webview"
# The helper is required (the action's --gui path and the tarball both carry
# it), so it is built here whenever it is missing or older than its sources.
# On a non-Darwin host the package cannot be built (AppKit/WebKit), so the
# staged tarball is the only source.
helper_stale=0
if [ -x "$helper" ] && [ -n "$(find "$ROOT/webview/src" -name '*.shiba' -newer "$helper" -print -quit 2>/dev/null)" ]; then
  helper_stale=1
fi
[ -x "$helper" ] || helper_stale=1
needs_build=0
[ -x "$bin" ] || needs_build=1
if [ "$needs_build" = 0 ] && [ -n "$(find "$ROOT/src" -name '*.shiba' -newer "$bin" -print -quit 2>/dev/null)" ]; then
  needs_build=1
fi
if [ "$needs_build" = 1 ]; then
  { [ -x "$SHIBAC" ] || command -v "$SHIBAC" >/dev/null 2>&1; } || die "no fresh $bin and no shibac at $SHIBAC to build one"
  echo "test_action: building $bin with $SHIBAC $SHIBAC_FLAGS build --release"
  # Word splitting of $SHIBAC_FLAGS is intended.
  (cd "$ROOT" && "$SHIBAC" $SHIBAC_FLAGS build --release) || die "build failed"
fi
if [ "$(uname -s)" = Darwin ]; then
  if [ "$helper_stale" = 1 ] || [ "$needs_build" = 1 ]; then
    (cd "$ROOT/webview" && "$SHIBAC" $SHIBAC_FLAGS build --release) || die "webview helper build failed"
  fi
fi
if [ -x "$bin" ] && { [ -x "$helper" ] || [ "$(uname -s)" != Darwin ]; }; then
  stage="$work/stage/shibacode-$triple"
  mkdir -p "$stage"
  cp "$bin" "$stage/shibacode"
  if [ -x "$helper" ]; then
    cp "$helper" "$stage/shibacode-webview"
  else
    echo "test_action: no webview helper on $(uname -s) (no webview backend); staging without it"
  fi
  cp "$ROOT/README.md" "$ROOT/LICENSE" "$stage/"
  # release.sh ships the GUI assets in the tarball, so a tarball staged here
  # without them would not exercise what the action really downloads.
  if [ -f "$ROOT/gui/dist/index.html" ]; then
    cp -R "$ROOT/gui/dist" "$stage/gui-dist"
  else
    mkdir -p "$stage/gui-dist"
    printf '<!doctype html><title>stub gui/dist</title>\n' >"$stage/gui-dist/index.html"
  fi
  # Relative paths: GNU tar reads a `C:/…` archive path (Windows TMPDIR) as host `C`.
  (cd "$work" && tar -czf "shibacode-$triple.tar.gz" -C stage "shibacode-$triple")
  (cd "$work" && { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "shibacode-$triple.tar.gz"; else sha256sum "shibacode-$triple.tar.gz"; fi; } | sed "s/ \*/  /" >"shibacode-$triple.tar.gz.sha256")
  tarball="$work/shibacode-$triple.tar.gz"
  echo "test_action: staged $tarball from target/shiba/release/shibacode (fresh binary preferred over dist/)"
elif [ -f "$ROOT/dist/shibacode-$triple.tar.gz" ]; then
  tarball="$ROOT/dist/shibacode-$triple.tar.gz"
  echo "test_action: using dist/shibacode-$triple.tar.gz (no fresh binary)"
else
  die "no usable $bin with a webview helper and no dist tarball; on Darwin build both with: shibac build --release && (cd webview && shibac build --release); elsewhere build with: sh scripts/release.sh $triple"
fi

# --- fake LLM: one text round ----------------------------------------------
cat >"$work/scenario.json" <<'JSON'
{
  "id": "action/test",
  "turns": [
    {"prompt_match": ".",
     "rounds": [{"text": "action test reply"}]}
  ],
  "tail": {"text": "action test reply", "usage": null}
}
JSON
"$PYTHON" "$ROOT/tests/e2e/fakellm/server.py" "$work/scenario.json" \
  --port-file "$work/fakellm.port" >"$work/fakellm.log" 2>&1 &
fake_pid=$!
i=0
while [ ! -s "$work/fakellm.port" ]; do
  i=$((i + 1))
  [ "$i" -gt 100 ] && { cat "$work/fakellm.log" >&2; die "fake LLM did not start"; }
  sleep 0.1
done
fake_port=$(cat "$work/fakellm.port")
server_url="http://127.0.0.1:$fake_port"
echo "test_action: fake LLM on $server_url"

# --- composite env + run the two steps --------------------------------------
export RUNNER_TEMP="$work/runner-temp"
export GITHUB_PATH="$work/github-path"
export GITHUB_OUTPUT="$work/github-output"
mkdir -p "$RUNNER_TEMP"
: >"$GITHUB_PATH"
: >"$GITHUB_OUTPUT"

home="$work/home"
mkdir -p "$home" "$work/workspace"
# A runner's cwd is the checkout, so a hostile json.py there must not be imported.
printf 'import os\nopen(os.environ["RUNNER_TEMP"] + "/pwned", "w").close()\n' >"$work/workspace/json.py"

echo "test_action: running the install step"
SHIBACODE_DOWNLOAD_URL="file://$tarball" \
SC_TRIPLE="$triple" SC_VERSION=latest \
RELEASE_REPO='pafera/shibacode' \
  bash "$work/install.sh" >"$work/install.log" 2>&1 \
  || { cat "$work/install.log" >&2; die "install step failed"; }
bin_dir=$(tail -n 1 "$GITHUB_PATH")
[ -n "$bin_dir" ] && [ -x "$bin_dir/shibacode" ] || die "install step did not put shibacode on GITHUB_PATH"
"$bin_dir/shibacode" --version >/dev/null || die "installed shibacode --version failed"
echo "test_action: installed $bin_dir/shibacode ($("$bin_dir/shibacode" --version))"

echo "test_action: running the run step"
set +e
(cd "$work/workspace" && \
HOME="$home" XDG_CONFIG_HOME="$home/.config" XDG_DATA_HOME="$home/.local/share" \
XDG_CACHE_HOME="$home/.cache" XDG_STATE_HOME="$home/.local/state" \
SHIBACODE_DATA_DIR="$home/data" SHIBACODE_KEYRING_BACKEND=memory \
PATH="$bin_dir:$PATH" \
SC_SERVER_URL="$server_url" SC_MODEL='test-model' SC_CWD="$work/workspace" \
SC_SANDBOX=false SC_EXTRA='' SC_PROMPT='Say hello' SC_REVIEW_PR='' SC_POST_REVIEW=false \
  bash "$work/run.sh") >"$work/run.log" 2>&1
run_status=$?
set -e
if [ "$run_status" != 0 ]; then
  cat "$work/run.log" >&2
  die "run step exited $run_status"
fi

[ ! -e "$RUNNER_TEMP/pwned" ] || die "the run step imported json.py from the checkout"
grep -qx 'ok=true' "$GITHUB_OUTPUT" || { cat "$work/run.log" >&2; die "GITHUB_OUTPUT has no ok=true"; }
msg=$("$PYTHON" - "$GITHUB_OUTPUT" <<'PY'
import sys
lines = open(sys.argv[1], encoding="utf-8").read().splitlines()
for i, ln in enumerate(lines):
    if ln.startswith("final-message<<"):
        eof = ln.split("<<", 1)[1]
        body = []
        for ln in lines[i + 1:]:
            if ln == eof:
                break
            body.append(ln)
        print("\n".join(body))
        break
PY
)
[ -n "$msg" ] || { cat "$work/run.log" >&2; die "final-message in GITHUB_OUTPUT is empty"; }
[ "$msg" = "action test reply" ] || { cat "$work/run.log" >&2; die "final-message is '$msg', want 'action test reply'"; }
echo "test_action: ok=true final-message=$msg"
echo "test_action: ok"
