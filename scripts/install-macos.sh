#!/usr/bin/env bash
# Build with shibac and install it to shibacode,
# plus /Applications/ShibaCode.app via bundle-macos.sh.
set -euo pipefail

BIN_DIR="$HOME/bin"
NAME=shibacode
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
SHIBAC="${SHIBAC:-$(command -v shibac || echo "$HOME/bin/shibac")}"

case "${1:-}" in
    "") ;;
    -h|--help) echo "usage: install-macos.sh   (SHIBAC=<path> picks the compiler; default shibac)"; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
esac

[[ -x "$SHIBAC" ]] || { echo "no shibac at $SHIBAC (get it from https://github.com/pafera/shibalang/releases)" >&2; exit 1; }

# Ad-hoc by default. CODESIGN_IDENTITY names a keychain identity: a stable one keeps
# Gatekeeper and TCC grants across rebuilds.
CODESIGN_IDENTITY="${CODESIGN_IDENTITY:--}"
if [[ "$CODESIGN_IDENTITY" == "-" ]]; then
    IDENTITY="-"
elif security find-identity -p codesigning 2>/dev/null | grep -F "\"${CODESIGN_IDENTITY}\"" >/dev/null; then
    IDENTITY="$CODESIGN_IDENTITY"
else
    IDENTITY="-"
    echo "Code-signing identity '$CODESIGN_IDENTITY' not in the keychain; signing ad-hoc." >&2
fi

echo "Building $NAME release with $("$SHIBAC" --version)..."
(cd "$PROJECT_DIR" && "$SHIBAC" ${SHIBAC_FLAGS:-} build --release)
(cd "$PROJECT_DIR/webview" && "$SHIBAC" ${SHIBAC_FLAGS:-} build --release)

BIN="$PROJECT_DIR/target/shiba/release/shibacode"
mkdir -p "$BIN_DIR"
# Replace, not overwrite: a running copy keeps its inode and is not corrupted.
cp "$BIN" "$BIN_DIR/.$NAME.new"
chmod +x "$BIN_DIR/.$NAME.new"
mv -f "$BIN_DIR/.$NAME.new" "$BIN_DIR/$NAME"
codesign -f -s "$IDENTITY" "$BIN_DIR/$NAME"

# The native window is a second package with its own binary, and
# `front::gui::helper::find` looks for it beside the CLI, so it is built and installed here.
HELPER="$PROJECT_DIR/webview/target/shiba/release/shibacode-webview"
[[ -x "$HELPER" ]] || { echo "webview build produced no $HELPER" >&2; exit 1; }
cp "$HELPER" "$BIN_DIR/.shibacode-webview.new"
chmod +x "$BIN_DIR/.shibacode-webview.new"
mv -f "$BIN_DIR/.shibacode-webview.new" "$BIN_DIR/shibacode-webview"
codesign -f -s "$IDENTITY" "$BIN_DIR/shibacode-webview"

# `static_files::locate` finds the GUI assets at `<exe dir>/gui-dist`; ~/bin has no repo to walk up to.
# Rebuild when dist is missing or any frontend input is newer than it.
GUI="$PROJECT_DIR/gui"
if [[ ! -f "$GUI/dist/index.html" ]] || [[ -n "$(find "$GUI/src" "$GUI/scripts" "$GUI/index.html" "$GUI/package.json" "$GUI/package-lock.json" "$GUI/vite.config.ts" "$GUI/tsconfig.json" -newer "$GUI/dist/index.html" -print -quit 2>/dev/null)" ]]; then
    [[ -d "$PROJECT_DIR/gui/node_modules" ]] || npm --prefix "$PROJECT_DIR/gui" ci --prefer-offline
    npm --prefix "$PROJECT_DIR/gui" run build
fi
rm -rf "$BIN_DIR/.gui-dist.new"
cp -R "$PROJECT_DIR/gui/dist" "$BIN_DIR/.gui-dist.new"
rm -rf "$BIN_DIR/gui-dist.old"
[[ -e "$BIN_DIR/gui-dist" ]] && mv "$BIN_DIR/gui-dist" "$BIN_DIR/gui-dist.old"
mv "$BIN_DIR/.gui-dist.new" "$BIN_DIR/gui-dist"
rm -rf "$BIN_DIR/gui-dist.old"

# Non-system dylibs (Homebrew OpenSSL) must exist at their linked paths.
missing=$(otool -L "$BIN_DIR/$NAME" | awk 'NR>1 {print $1}' | grep -v '^/usr/lib/\|^/System/' \
    | while read -r lib; do [[ -e "$lib" ]] || echo "$lib"; done)
if [[ -n "$missing" ]]; then
    echo "missing dylib(s) the binary links: $missing (brew install openssl@4)" >&2
    exit 1
fi

# VERSION in src/base/version.shiba is kept by hand.
want=$(sed -n 's/^version = "\(.*\)"/\1/p' "$PROJECT_DIR/shiba.toml" | head -n1)
got=$("$BIN_DIR/$NAME" --version)
[[ "$got" == "shibacode $want" ]] || { echo "--version says '$got', shiba.toml says $want: bump src/base/version.shiba" >&2; exit 1; }
echo "$got"
echo "Installed $BIN_DIR/$NAME"

# GUI app: stage the fresh binaries as release.sh would, bundle, re-sign with $IDENTITY.
case "$(uname -m)" in arm64) TRIPLE=aarch64-apple-darwin ;; *) TRIPLE=x86_64-apple-darwin ;; esac
STAGE="$PROJECT_DIR/dist/shibacode-$TRIPLE"
mkdir -p "$STAGE"
cp "$BIN" "$HELPER" "$STAGE/"
sh "$SCRIPT_DIR/bundle-macos.sh" "$TRIPLE"
APP=/Applications/ShibaCode.app
rm -rf "/Applications/.ShibaCode.app.new"
cp -R "$PROJECT_DIR/dist/ShibaCode.app" "/Applications/.ShibaCode.app.new"
for f in shibacode shibacode-webview; do
    codesign -f -s "$IDENTITY" "/Applications/.ShibaCode.app.new/Contents/MacOS/$f"
done
codesign -f -s "$IDENTITY" "/Applications/.ShibaCode.app.new"
rm -rf "$APP"
mv "/Applications/.ShibaCode.app.new" "$APP"
echo "Installed $APP"
