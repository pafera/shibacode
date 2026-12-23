#!/bin/sh
# Build a release tarball for one triple into dist/.
#
#   sh scripts/release.sh <triple>
#   sh scripts/release.sh --target <triple>
#   sh scripts/release.sh --formula <version>
#   sh scripts/release.sh --self-test
#
# Build, smoke, sign, package; the binaries are signed BEFORE packaging.
# Both packages are built (root CLI and webview/ helper) with static
# OpenSSL 3, checked with otool + a --version/--help smoke run, ad-hoc
# signed on Darwin, then staged with README.md, LICENSE and THIRD-PARTY-NOTICES.md into
# dist/shibacode-<triple>.tar.gz (+ .sha256). With no triple, the host
# triple (aarch64-apple-darwin on this Mac) is built.
#
# --formula <version> (no build): fill packaging/homebrew/shibacode.rb
# (version + the four sha256 from dist/*.sha256; a missing triple keeps
# REPLACE_WITH_SHA256_FROM_THE_RELEASE) and print it to stdout. version is
# the tag without the leading v (a leading v is stripped). SHIBACODE_DIST
# overrides dist/ (tests point it at synthetic .sha256 files).
#
# SHIBAC and SHIBAC_FLAGS are honoured like scripts/install-macos.sh.
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)
. "$ROOT/scripts/unsandboxed.sh"
SHIBAC="${SHIBAC:-$(command -v shibac || echo "$HOME/bin/shibac")}"
SHIBAC_FLAGS="${SHIBAC_FLAGS:-}"

# --stub-binaries is passed only by --self-test's child run: stub binaries
# are shell scripts, not Mach-O, so the otool/codesign steps do not apply.
stub_binaries=0

die() { echo "release: $*" >&2; exit 1; }

host_triple=
# Both platforms, because every later comparison (`triple = host_triple`) picks
# the host build path: leaving it empty on Linux made a native build look like
# a cross build, so it demanded the cross OpenSSL cache and passed --target.
case "$(uname -s)" in
  Darwin)
    case "$(uname -m)" in
      arm64) host_triple=aarch64-apple-darwin ;;
      x86_64) host_triple=x86_64-apple-darwin ;;
    esac ;;
  Linux)
    case "$(uname -m)" in
      aarch64|arm64) host_triple=aarch64-unknown-linux-gnu ;;
      x86_64) host_triple=x86_64-unknown-linux-gnu ;;
    esac ;;
  MINGW*|MSYS*|CYGWIN*)
    case "$(uname -m)" in
      x86_64) host_triple=x86_64-pc-windows-msvc ;;
    esac ;;
esac

usage() {
  echo "usage: sh scripts/release.sh [<triple>] [--target <triple>] [--formula <version>] [--self-test]"
  echo "  no triple: build the host triple (${host_triple:-unknown})"
  echo "  --formula <version>: print the Homebrew formula filled from dist/*.sha256"
  echo "  SHIBAC / SHIBAC_FLAGS pick the compiler, as in install-macos.sh"
}

triple=
self_test=0
formula_version=
formula_given=0
set_triple() {
  case $1 in
    ''|*[!A-Za-z0-9._-]*|*..*) die "bad triple: '$1'" ;;
  esac
  if [ -n "$triple" ] && [ "$triple" != "$1" ]; then
    die "conflicting triples: '$triple' and '$1'"
  fi
  triple=$1
}

while [ $# -gt 0 ]; do
  case $1 in
    --self-test) self_test=1; shift ;;
    --stub-binaries) stub_binaries=1; shift ;;
    --formula)
      [ $# -ge 2 ] || die "--formula needs a version"
      case $2 in -*) die "--formula needs a version, got the option '$2'" ;; esac
      [ "$formula_given" = 0 ] || die "--formula given twice"
      formula_version=$2; formula_given=1; shift 2 ;;
    --formula=*) 
      [ "$formula_given" = 0 ] || die "--formula given twice"
      formula_version=${1#--formula=}; formula_given=1; shift ;;
    --target)
      [ $# -ge 2 ] || die "--target needs a triple"
      set_triple "$2"; shift 2 ;;
    --target=*) set_triple "${1#--target=}"; shift ;;
    -h|--help) usage; exit 0 ;;
    -*) die "unknown option: $1" ;;
    *) set_triple "$1"; shift ;;
  esac
done

# --stub-binaries exists for --self-test's child run, which works in a copy
# under $TMPDIR. Refuse it in a real checkout: a stubbed build still writes
# dist/shibacode-<triple>.tar.gz, and nothing in that artifact records that the
# otool and codesign steps were skipped.
if [ "$stub_binaries" = 1 ] && [ -e "$ROOT/.git" ]; then
  die "--stub-binaries is for --self-test's temp copy only; refusing to stub a real release"
fi

if [ "$formula_given" = 1 ]; then
  if [ "$self_test" = 1 ] || [ -n "$triple" ]; then
    die "--formula cannot be combined with --self-test or a triple"
  fi
  case $formula_version in
    v[0-9]*) formula_version=${formula_version#v} ;;
  esac
  case $formula_version in
    ''|*[!0-9A-Za-z.+_-]*|*..*) die "bad --formula version: '$formula_version'" ;;
  esac
  template=$ROOT/packaging/homebrew/shibacode.rb
  [ -f "$template" ] || die "no formula template at $template"
  distdir=${SHIBACODE_DIST:-$ROOT/dist}
  # awk, one pass: version line + each block's sha256 (keyed by the url's
  # triple). A triple with no dist/*.sha256 keeps the placeholder.
  sha_for() {
    f=$distdir/shibacode-$1.tar.gz.sha256
    if [ -f "$f" ]; then awk '{print $1; exit}' "$f"; fi
  }
  awk -v ver="$formula_version" \
      -v s1="$(sha_for aarch64-apple-darwin)" \
      -v s2="$(sha_for x86_64-apple-darwin)" \
      -v s3="$(sha_for aarch64-unknown-linux-gnu)" \
      -v s4="$(sha_for x86_64-unknown-linux-gnu)" '
    BEGIN { t = "" }
    # Rewrite whatever the line holds, placeholder or a value from an earlier
    # run: a template already filled once must not keep a stale version or hash.
    /^[[:space:]]*version "/ { sub(/version ".*"/, "version \"" ver "\""); print; next }
    /shibacode-aarch64-apple-darwin[.]tar[.]gz/ { t="aarch64-apple-darwin"; print; next }
    /shibacode-x86_64-apple-darwin[.]tar[.]gz/ { t="x86_64-apple-darwin"; print; next }
    /shibacode-aarch64-unknown-linux-gnu[.]tar[.]gz/ { t="aarch64-unknown-linux-gnu"; print; next }
    /shibacode-x86_64-unknown-linux-gnu[.]tar[.]gz/ { t="x86_64-unknown-linux-gnu"; print; next }
    /^[[:space:]]*sha256 "/ {
      s = (t=="aarch64-apple-darwin") ? s1 : (t=="x86_64-apple-darwin") ? s2 : (t=="aarch64-unknown-linux-gnu") ? s3 : s4
      if (s != "") sub(/sha256 ".*"/, "sha256 \"" s "\"")
      print; next
    }
    { print }
  ' "$template"
  exit 0
fi

[ -n "$triple" ] || triple=$host_triple
[ -n "$triple" ] || die "cannot determine the host triple; pass one explicitly"

run_self_test() {
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  mkdir -p "$tmp/scripts" "$tmp/webview" "$tmp/packaging/homebrew"
  cp "$ROOT/scripts/release.sh" "$tmp/scripts/release.sh"
  cp "$ROOT/scripts/unsandboxed.sh" "$tmp/scripts/unsandboxed.sh"
  cp "$ROOT/packaging/homebrew/shibacode.rb" "$tmp/packaging/homebrew/shibacode.rb"
  cp "$ROOT/shiba.toml" "$ROOT/README.md" "$ROOT/LICENSE" "$ROOT/THIRD-PARTY-NOTICES.md" "$tmp/"
  cp "$ROOT/webview/shiba.toml" "$tmp/webview/shiba.toml"

  ver=$(sed -n 's/^version = "\(.*\)"/\1/p' "$ROOT/shiba.toml" | head -n 1)
  [ -n "$ver" ] || die "self-test: no version in shiba.toml"
  {
    printf '%s\n' '#!/bin/sh'
    printf 'printf "%%s %s\\n" "$(basename "$0")"\n' "$ver"
  } >"$tmp/stub-template"

  fake=$tmp/shibac
  cat >"$fake" <<'SH'
#!/bin/sh
# Fake shibac for release.sh --self-test: writes the stub binary a real
# build would produce (target/shiba/[<triple>/]release/<bin>), named for
# the package in the cwd (webview/ -> shibacode-webview).
target=
prev=
for a in "$@"; do
  [ "$prev" = --target ] && target=$a
  prev=$a
done
case $(basename "$PWD") in
  webview) bin=shibacode-webview ;;
  *) bin=shibacode ;;
esac
if [ -n "$target" ]; then out="target/shiba/$target/release"; else out="target/shiba/release"; fi
mkdir -p "$out"
dir=$(cd "$(dirname "$0")" && pwd)
cp "$dir/stub-template" "$out/$bin"
chmod +x "$out/$bin"
SH
  chmod +x "$fake"

  if ! SHIBAC=$fake sh "$tmp/scripts/release.sh" --stub-binaries "$triple" >"$tmp/run.log" 2>&1; then
    cat "$tmp/run.log" >&2
    die "self-test: child run failed"
  fi

  pkg=shibacode-$triple
  # Relative to its dir: GNU tar reads a `C:/…` archive path (Windows TMPDIR) as host `C`.
  listing=$(cd "$tmp/dist" && tar -tzf "$pkg.tar.gz")
  for want in "$pkg/shibacode" "$pkg/shibacode-webview" "$pkg/gui-dist/index.html" "$pkg/README.md" "$pkg/LICENSE" "$pkg/THIRD-PARTY-NOTICES.md"; do
    printf '%s\n' "$listing" | grep -qxF "$want" || die "self-test: tarball missing $want"
  done
  sumline=$(cat "$tmp/dist/$pkg.tar.gz.sha256")
  case $sumline in
    *'  '"$pkg.tar.gz") ;;
    *) die "self-test: bad checksum line: $sumline" ;;
  esac
  hash=${sumline%% *}
  [ "${#hash}" -eq 64 ] || die "self-test: checksum is not 64 hex chars: $sumline"
  (cd "$tmp/dist" && if command -v shasum >/dev/null 2>&1; then shasum -a 256 -c "$pkg.tar.gz.sha256"; else sha256sum -c "$pkg.tar.gz.sha256"; fi) >/dev/null \
    || die "self-test: checksum does not verify"
  # The child must actually run the smoke/otool/codesign steps, not skip them
  # silently: --stub-binaries stubs are shell scripts, so otool/codesign announce
  # their stub skip and the self-test asserts those announcements (and the smoke).
  grep -q "release: smoke" "$tmp/run.log" || die "self-test: smoke step did not run in the child"
  case $triple in
    *-apple-darwin)
      grep -q "release: otool check skipped (--stub-binaries" "$tmp/run.log" || die "self-test: otool stub-skip did not run in the child"
      grep -q "release: codesign skipped (--stub-binaries" "$tmp/run.log" || die "self-test: codesign stub-skip did not run in the child"
      ;;
  esac
  # --formula: synthetic dist/*.sha256 (one triple missing) -> version + the
  # three present hashes filled, the missing one left as the placeholder.
  mkdir -p "$tmp/fdist"
  printf '%s  %s\n' "$(printf 'a%.0s' $(seq 64))" "shibacode-aarch64-apple-darwin.tar.gz" >"$tmp/fdist/shibacode-aarch64-apple-darwin.tar.gz.sha256"
  printf '%s  %s\n' "$(printf 'b%.0s' $(seq 64))" "shibacode-x86_64-apple-darwin.tar.gz" >"$tmp/fdist/shibacode-x86_64-apple-darwin.tar.gz.sha256"
  printf '%s  %s\n' "$(printf 'c%.0s' $(seq 64))" "shibacode-aarch64-unknown-linux-gnu.tar.gz" >"$tmp/fdist/shibacode-aarch64-unknown-linux-gnu.tar.gz.sha256"
  fshown=$(SHIBACODE_DIST="$tmp/fdist" sh "$tmp/scripts/release.sh" --formula v9.9.9) \
    || die "self-test: --formula failed"
  printf '%s' "$fshown" | grep -qF 'version "9.9.9"' || die "self-test: --formula version not filled"
  printf '%s' "$fshown" | grep -qF "sha256 \"$(printf 'a%.0s' $(seq 64))\"" || die "self-test: --formula aarch64-darwin hash not filled"
  printf '%s' "$fshown" | grep -qF "sha256 \"$(printf 'b%.0s' $(seq 64))\"" || die "self-test: --formula x86_64-darwin hash not filled"
  printf '%s' "$fshown" | grep -qF "sha256 \"$(printf 'c%.0s' $(seq 64))\"" || die "self-test: --formula linux hash not filled"
  [ "$(printf '%s' "$fshown" | grep -c 'sha256 "REPLACE_WITH_SHA256_FROM_THE_RELEASE"')" = 1 ] \
    || die "self-test: --formula should leave exactly the missing triple's placeholder"
  echo "release: self-test ok"
}

if [ "$self_test" = 1 ]; then
  run_self_test
  exit 0
fi

{ [ -x "$SHIBAC" ] || command -v "$SHIBAC" >/dev/null 2>&1; } || die "no shibac at $SHIBAC (SHIBAC=<path> picks the compiler)"

case $triple in
  *-apple-darwin) darwin=1 ;;
  *) darwin=0 ;;
esac

# Static OpenSSL 3 for every build. A cross build uses the cross
# OpenSSL prefix (and, for x86_64, the cross compiler); the host
# build asks Homebrew, whose prefix differs between arm64 and Intel. Keying on
# the triple alone would make a native Intel build demand the cross cache.
SHIBA_STATIC_C=openssl; export SHIBA_STATIC_C
if [ "$darwin" = 1 ]; then
  if [ "$triple" = "$host_triple" ]; then
    openssl_prefix=$(brew --prefix openssl@3 2>/dev/null || echo /opt/homebrew/opt/openssl@3)
  else
    openssl_prefix=$HOME/.cache/shiba/openssl/$triple
    if [ "$triple" = x86_64-apple-darwin ]; then
      SHIBA_CC_X86_64_APPLE_DARWIN="clang -arch x86_64"; export SHIBA_CC_X86_64_APPLE_DARWIN
    fi
  fi
  PKG_CONFIG_PATH="$openssl_prefix/lib/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"; export PKG_CONFIG_PATH
  if [ "$stub_binaries" != 1 ] && [ ! -d "$openssl_prefix/lib/pkgconfig" ]; then
    if [ "$triple" = "$host_triple" ]; then
      die "no OpenSSL pkgconfig dir at $openssl_prefix/lib/pkgconfig (brew install openssl@3)"
    fi
    die "no cross OpenSSL pkgconfig dir at $openssl_prefix/lib/pkgconfig (build it first)"
  fi
elif [ "$triple" != "$host_triple" ]; then
  # A Linux cross build would otherwise hand the host's pkg-config archives to
  # the target linker and fail late with an architecture error.
  die "a Linux cross build needs PKG_CONFIG_PATH for $triple (host pkg-config would give the wrong arch)"
elif [ "$stub_binaries" != 1 ]; then
  # A native Linux build: distros ship no libssl.a, so build the pinned,
  # sha256-checked OpenSSL 3 into ~/.cache/shiba/openssl/<triple> (cached).
  openssl_prefix=$(sh "$ROOT/scripts/openssl-static.sh") || die "no static OpenSSL (scripts/openssl-static.sh failed)"
  PKG_CONFIG_PATH="$openssl_prefix/lib/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"; export PKG_CONFIG_PATH
fi
target_flag=
[ "$triple" = "$host_triple" ] || target_flag="--target $triple"

if [ "$triple" = "$host_triple" ]; then
  outdir="$ROOT/target/shiba/release"
  helperdir="$ROOT/webview/target/shiba/release"
else
  outdir="$ROOT/target/shiba/$triple/release"
  helperdir="$ROOT/webview/target/shiba/$triple/release"
fi
BIN=$outdir/shibacode
HELPER=$helperdir/shibacode-webview

# Word splitting of $SHIBAC_FLAGS / $target_flag is intended.
echo "release: building $triple with $SHIBAC $SHIBAC_FLAGS build --release $target_flag"
(cd "$ROOT" && "$SHIBAC" $SHIBAC_FLAGS build --release $target_flag)
(cd "$ROOT/webview" && "$SHIBAC" $SHIBAC_FLAGS build --release $target_flag)
[ -x "$BIN" ] || die "build produced no $BIN"
[ -x "$HELPER" ] || die "webview build produced no $HELPER"

if [ "$darwin" = 1 ]; then
  if [ "$stub_binaries" = 1 ]; then
    echo "release: otool check skipped (--stub-binaries: stub binaries are not Mach-O)"
  else
    for f in "$BIN" "$HELPER"; do
      listing=$(otool -L "$f")
      case $listing in
        *libssl*|*libcrypto*) die "$f links OpenSSL dynamically (otool -L): $listing" ;;
      esac
    done
    echo "release: otool check ok"
  fi
else
  # Linux equivalent: a static OpenSSL link is the whole point of SHIBA_STATIC_C,
  # and nothing else verifies it once the build succeeds.
  for f in "$BIN" "$HELPER"; do
    listing=$(ldd "$f" 2>/dev/null || true)
    case $listing in
      *libssl*|*libcrypto*) die "$f links OpenSSL dynamically (ldd): $listing" ;;
    esac
  done
  echo "release: ldd check ok (no dynamic libssl/libcrypto)"
fi

runner=
smoke=1
if [ "$triple" != "$host_triple" ]; then
  if [ "$triple" = x86_64-apple-darwin ] && [ "$(uname -m)" = arm64 ] \
     && arch -x86_64 /usr/bin/true 2>/dev/null; then
    runner="arch -x86_64"
  else
    smoke=0
  fi
fi
if [ "$smoke" = 1 ]; then
  want_version=$(sed -n 's/^version = "\(.*\)"/\1/p' "$ROOT/shiba.toml" | head -n 1)
  got=$($runner "$BIN" --version) || die "$BIN --version failed"
  [ "$got" = "shibacode $want_version" ] \
    || die "--version says '$got', want 'shibacode $want_version' (bump src/base/version.shiba)"
  $runner "$BIN" --help >/dev/null
  echo "release: smoke ok ($got)"
else
  echo "release: WARNING: no smoke for $triple (not executable on this host); tarball is untested" >&2
fi

# Sign BEFORE packaging, so the tarball ships signed binaries.
if [ "$darwin" = 1 ]; then
  if [ "$stub_binaries" = 1 ]; then
    echo "release: codesign skipped (--stub-binaries: stub binaries are not Mach-O)"
  else
    for f in "$BIN" "$HELPER"; do
      codesign --force --sign - --timestamp=none "$f"
    done
    for f in "$BIN" "$HELPER"; do
      codesign --verify --verbose=2 "$f"
    done
    echo "release: codesign ok"
  fi
fi

pkg=shibacode-$triple
[ -f "$ROOT/LICENSE" ] || die "LICENSE missing at $ROOT/LICENSE; the package would be undistributable"
# The GUI assets travel in the tarball: `--gui` reads `<exe dir>/gui-dist` or
# `<exe dir>/../share/shibacode/gui-dist`, and the formula installs the latter.
guidist=$ROOT/gui/dist
if [ ! -f "$guidist/index.html" ]; then
  if [ "$stub_binaries" = 1 ]; then
    mkdir -p "$guidist"
    printf '<!doctype html><title>stub gui/dist</title>\n' >"$guidist/index.html"
  else
    die "no gui/dist/index.html; run: npm --prefix gui run build"
  fi
fi
mkdir -p "$ROOT/dist"
rm -rf "$ROOT/dist/$pkg"
mkdir -p "$ROOT/dist/$pkg"
cp "$BIN" "$ROOT/dist/$pkg/shibacode"
cp "$HELPER" "$ROOT/dist/$pkg/shibacode-webview"
cp "$ROOT/README.md" "$ROOT/dist/$pkg/README.md"
cp "$ROOT/LICENSE" "$ROOT/dist/$pkg/LICENSE"
cp "$ROOT/THIRD-PARTY-NOTICES.md" "$ROOT/dist/$pkg/THIRD-PARTY-NOTICES.md"
cp -R "$guidist" "$ROOT/dist/$pkg/gui-dist"
tar -czf "$ROOT/dist/$pkg.tar.gz" -C "$ROOT/dist" "$pkg"
(cd "$ROOT/dist" && { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$pkg.tar.gz"; else sha256sum "$pkg.tar.gz"; fi; } | sed "s/ \*/  /" >"$pkg.tar.gz.sha256")
echo "release: dist/$pkg.tar.gz"
echo "release: dist/$pkg.tar.gz.sha256"
