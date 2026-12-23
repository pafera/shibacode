#!/usr/bin/env bash
# Build with shibac and install it to shibacode.
# OpenSSL is linked statically, as release.sh does, from the pinned and
# sha256-checked build scripts/openssl-static.sh caches in ~/.cache/shiba/openssl
# (first run: ~3 min, needs perl, make, cc, curl). --dynamic-openssl links the
# system libssl.so instead: faster, but the binary then runs only where that
# soname exists.
set -euo pipefail

BIN_DIR="$HOME/bin"
NAME=shibacode
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
SHIBAC="${SHIBAC:-$(command -v shibac || echo "$HOME/bin/shibac")}"

STATIC_OPENSSL=1
case "${1:-}" in
    "") ;;
    --dynamic-openssl) STATIC_OPENSSL=0 ;;
    -h|--help) echo "usage: install-linux.sh [--dynamic-openssl]   (SHIBAC=<path> picks the compiler; default shibac)"; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
esac

[[ -x "$SHIBAC" ]] || { echo "no shibac at $SHIBAC (get it from https://github.com/pafera/shibalang/releases)" >&2; exit 1; }
# `import c` (audio, sqlite, tls, ...) needs libclang; without it the build dies with E1016.
# No `grep -q`: under pipefail its early exit SIGPIPEs ldconfig and fails the pipeline.
if [[ -z "${LIBCLANG_PATH:-}" ]] && ! ldconfig -p 2>/dev/null | grep 'libclang[-.0-9]*\.so' >/dev/null; then
    echo "libclang not found (needed for import c): install clang (e.g. sudo pacman -S clang / sudo apt install libclang-dev) or set LIBCLANG_PATH" >&2
    exit 1
fi
if [[ "$STATIC_OPENSSL" == 1 ]]; then
    openssl_prefix=$(sh "$SCRIPT_DIR/openssl-static.sh") \
        || { echo "no static OpenSSL (scripts/openssl-static.sh failed); --dynamic-openssl skips it" >&2; exit 1; }
    export SHIBA_STATIC_C=openssl
    export PKG_CONFIG_PATH="$openssl_prefix/lib/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"
fi

echo "Building $NAME release with $("$SHIBAC" --version)..."
(cd "$PROJECT_DIR" && "$SHIBAC" ${SHIBAC_FLAGS:-} build --release)

BIN="$PROJECT_DIR/target/shiba/release/shibacode"
if [[ "$STATIC_OPENSSL" == 1 ]] && ldd "$BIN" 2>/dev/null | grep -E 'libssl|libcrypto' >/dev/null; then
    echo "$BIN still links OpenSSL dynamically; not installing it" >&2
    exit 1
fi
mkdir -p "$BIN_DIR"
# Replace, not overwrite: a running copy keeps its inode and is not corrupted.
cp "$BIN" "$BIN_DIR/.$NAME.new"
chmod +x "$BIN_DIR/.$NAME.new"
mv -f "$BIN_DIR/.$NAME.new" "$BIN_DIR/$NAME"

if missing=$(ldd "$BIN_DIR/$NAME" 2>/dev/null | grep 'not found'); then
    echo "missing shared libraries: $missing" >&2
    exit 1
fi

# VERSION in src/base/version.shiba is kept by hand.
want=$(sed -n 's/^version = "\(.*\)"/\1/p' "$PROJECT_DIR/shiba.toml" | head -n1)
got=$("$BIN_DIR/$NAME" --version)
[[ "$got" == "shibacode $want" ]] || { echo "--version says '$got', shiba.toml says $want: bump src/base/version.shiba" >&2; exit 1; }
echo "$got"
echo "Installed $BIN_DIR/$NAME"
