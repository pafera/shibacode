#!/bin/sh
# Change-based stage skips for scripts/gate.sh (local only), sourced by it and by test_gate_skip.sh.
# A part's hash covers its tracked + untracked file contents, the compiler (version and binary)
# and the content of every path dependency outside the repo, so a commit that leaves the part
# alone keeps it. The hash is recorded as soon as that part's stage passes, even if a later stage fails.
if command -v shasum >/dev/null 2>&1; then gate_shacmd=shasum; else gate_shacmd=sha256sum; fi
gate_sha() { $gate_shacmd | cut -d' ' -f1; }
# Everything the release binary or the TUI runner reads: the embedded set (include_str/include_bytes
# under data/ docs/ tests/ and src/ itself; test_gate_skip.sh checks this mechanically), the runner's
# imports under tests/, and the manifests.
gate_tui_paths="src data docs tests shiba.toml shiba.lock budgets.toml"
gate_gui_paths="gui data/gui scripts/gen-gui-commands.mjs"
gate_web_paths="webview"
# Tests read files all over the repo (scripts, docs, manifests), so any change reruns them.
gate_test_paths="."
# gate_tree <path>...: mode, blob and name of every tracked or untracked file as it is on disk, so
# staging or committing changes nothing. Uses a scratch index and object dir; the repo's are only read.
gate_tree() {
  for _p in "$@"; do # git add fails on a missing path
    shift
    [ ! -e "$_p" ] || set -- "$@" "$_p"
  done
  [ $# -gt 0 ] || return 0
  _bad="unhashable $(date +%s) $$" # never matches a record
  _s=$(mktemp -d "${TMPDIR:-/tmp}/gatetree.XXXXXX") || { echo "$_bad"; return 0; }
  _i=$(git rev-parse --git-path index) && _o=$(cd "$(git rev-parse --git-path objects)" && pwd) || echo "$_bad"
  cp "$_i" "$_s/index" 2>/dev/null || true
  mkdir "$_s/objects"
  ( export GIT_INDEX_FILE="$_s/index" GIT_OBJECT_DIRECTORY="$_s/objects" GIT_ALTERNATE_OBJECT_DIRECTORIES="$_o"
    git add -A -- "$@" 2>/dev/null && git ls-files -s -- "$@" ) || echo "$_bad"
  rm -rf "$_s"
}
# gate_part_hash <path>...: the compiler and the content of the paths.
gate_part_hash() {
  { echo "${gate_ver:-}"
    gate_tree "$@"
  } | gate_sha
}
# gate_path_deps <dir>: absolute dirs of the path dependencies of <dir>/shiba.toml, transitively.
gate_path_deps() {
  _q=$(cd "$1" && pwd -P)
  _seen=
  while [ -n "$_q" ]; do
    _d=${_q%% *}
    case "$_q" in *" "*) _q=${_q#* } ;; *) _q= ;; esac
    case " $_seen " in *" $_d "*) continue ;; esac
    _seen="$_seen $_d"
    # Shell builtins only: each exec of sed/awk costs ~0.25 s under antivirus.
    [ -f "$_d/shiba.toml" ] || continue
    while IFS= read -r _l || [ -n "$_l" ]; do
      case "$_l" in \#*) continue ;; *path*=*\"*) ;; *) continue ;; esac
      _x=${_l#*path*=*\"}
      _r=$(cd "$_d/${_x%%\"*}" 2>/dev/null && pwd -P) || continue
      _q="$_q $_r"
    done <"$_d/shiba.toml"
  done
  for _d in $_seen; do echo "$_d"; done | sed 1d
}
# gate_deps_hash <manifest-dir>: the content of the path dependencies, one git call per checkout
# (many per-directory calls in a big repo cost seconds); a directory outside git is read file by file.
gate_deps_hash() {
  _dirs=$(gate_path_deps "$1")
  _tops=
  for _d in $_dirs; do
    _t=
    for _k in $_tops; do case "$_d" in "$_k"/*) _t=$_k ;; esac; done
    [ -n "$_t" ] || _t=$(cd "$_d" && git rev-parse --show-toplevel 2>/dev/null) || _t=
    if [ -z "$_t" ]; then
      echo "$_d"
      ( cd "$_d" && find . -type f -not -path './target/*' -print0 | sort -z | xargs -0 $gate_shacmd 2>/dev/null )
    else
      case " $_tops " in *" $_t "*) ;; *) _tops="$_tops $_t" ;; esac
    fi
  done
  for _t in $_tops; do
    _specs=
    for _d in $_dirs; do
      case "$_d" in "$_t"/*) _specs="$_specs ${_d#$_t/}" ;; esac
    done
    echo "$_t"
    ( cd "$_t" && gate_tree $_specs )
  done
}
# gate_hash <manifest-dir> <path>...: the paths plus the manifest's path dependencies.
gate_hash() {
  _m=$1
  shift
  { gate_part_hash "$@"
    gate_deps_hash "$_m"
  } | gate_sha
}
# gate_recorded <parts-file> <name>: the recorded hash.
gate_recorded() { sed -n "s/^$2 \([^ ]*\).*/\1/p" "$1" 2>/dev/null | head -1; }
# gate_can_skip <parts-file> <name> <hash>: 0 unless CI/GATE_FULL or the part changed since green.
gate_can_skip() {
  [ -z "${CI:-}" ] && [ "${GATE_FULL:-}" != 1 ] || return 1
  [ "$3" = "$(gate_recorded "$1" "$2")" ]
}
# gate_record <parts-file> <name> <hash>: set the part's `<name> <hash> <HEAD sha>` line.
gate_record() {
  { grep -v "^$2 " "$1" 2>/dev/null || true
    printf '%s %s %s\n' "$2" "$3" "$(git rev-parse --short HEAD)"
  } >"$1.tmp"
  mv -f "$1.tmp" "$1"
}
# gate_green_sha <parts-file> <name>
gate_green_sha() { sed -n "s/^$2 [^ ]* \(.*\)/\1/p" "$1" 2>/dev/null | head -1; }
