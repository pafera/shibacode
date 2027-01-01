#!/bin/sh
# gate.sh's change-based skips: docs-only change skips the TUI goldens, a src/ change or CI=1 runs them.
set -eu
cd "$(dirname "$0")/.."
lib=$PWD/scripts/gate_skip.sh
repo=$PWD
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
fail=0
note() { echo "test_gate_skip: $*" >&2; fail=1; }
. "$lib"
. scripts/python.sh
# Every include_str/include_bytes in src/ must resolve inside the TUI part's hashed set,
# or a change to an embedded file would skip the goldens that run the binary built from it.
"$PYTHON" - "$repo" $gate_tui_paths <<'PY' || note 'an embedded file lies outside gate_tui_paths'
import glob, os, re, sys
root, hashed = sys.argv[1], sys.argv[2:]
bad = set()
for f in glob.glob(os.path.join(root, "src/**/*.shiba"), recursive=True):
    for m in re.finditer(r'include_\w+\(\s*"([^"]+)"', open(f, encoding="utf-8").read()):
        # `/`-separated on every host: gate_tui_paths are, and Windows relpath gives `\`.
        rel = os.path.relpath(os.path.normpath(os.path.join(os.path.dirname(f), m.group(1))), root).replace(os.sep, "/")
        if not any(rel == h or rel.startswith(h.rstrip("/") + "/") for h in hashed):
            bad.add(rel)
for b in sorted(bad):
    print("not hashed:", b, file=sys.stderr)
sys.exit(1 if bad else 0)
PY
mkdir "$scratch/repo" "$scratch/dep"
cd "$scratch/dep"
echo 'x' >lib.shiba
cd "$scratch/repo"
git init -q . && git config user.email t@t && git config user.name t
mkdir src data docs tests webview
echo a >src/a.shiba; echo d >docs/d.md; echo tk >NOTES.md; echo m >docs/manual.md; echo p >data/prompt.txt; echo t >tests/t
printf '[dependencies]\nd = { path = "../dep" }\n' >shiba.toml
cp shiba.toml webview/shiba.toml
git add -A && git commit -qm base
paths=$gate_tui_paths
parts=$scratch/parts
unset CI GATE_FULL
hash() { gate_hash . $paths; }
gate_record "$parts" tui "$(hash)"
# $1 label, $2 want (skip|run)
check() {
  got=run
  if gate_can_skip "$parts" tui "$(hash)"; then got=skip; fi
  [ "$got" = "$2" ] || note "$1: got $got, wanted $2"
}
check unchanged skip
echo more >>NOTES.md; echo n >notes.md; git add -A; git commit -qm docs
check 'change outside the hashed set (NOTES.md, new notes.md)' skip
echo b >>src/a.shiba
check 'src change' run
git checkout -q src/a.shiba
check 'src reverted' skip
echo e >>data/prompt.txt
check 'data/ change' run
git checkout -q data/prompt.txt
echo e >>docs/manual.md
check 'docs/manual.md change' run
git checkout -q docs/manual.md
echo y >>../dep/lib.shiba
check 'path dependency change' run
echo x >../dep/lib.shiba
check 'path dependency reverted' skip
echo u >src/untracked.shiba
check 'untracked src file' run
gate_record "$parts" tui "$(hash)"
git add -A
check 'staged' skip
git commit -qm untracked
check 'committed' skip
chmod +x src/a.shiba
# Windows files have no executable bit, so git sees no change there.
case $(uname -s 2>/dev/null) in
  MINGW* | MSYS* | CYGWIN*) ;;
  *) check 'mode change' run ;;
esac
chmod -x src/a.shiba
rm src/untracked.shiba
check 'deleted file' run
git checkout -q src/untracked.shiba
[ -z "$(git status --porcelain)" ] || note 'hashing touched the index'
gate_record "$parts" test aaa
gate_record "$parts" test bbb
[ "$(gate_recorded "$parts" test)" = bbb ] && [ "$(grep -c '^test ' "$parts")" = 1 ] || note 're-recording a part did not replace its line'
check 'recording another part keeps this one' skip
TMPDIR=/nonexistent; export TMPDIR
gate_record "$parts" tui "$(gate_ver= gate_sha </dev/null)"
check 'no scratch dir' run
unset TMPDIR
gate_record "$parts" tui "$(hash)"
CI=1 check 'CI=1' run
GATE_FULL=1 check 'GATE_FULL=1' run
[ -n "$(gate_green_sha "$parts" tui)" ] || note 'green sha not recorded'
[ "$fail" = 0 ] || { echo 'test_gate_skip: FAIL' >&2; exit 1; }
echo 'test_gate_skip: ok'
