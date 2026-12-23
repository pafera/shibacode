#!/bin/sh
# Assemble ShibaCode.app + .dmg from the release staging.
#
#   sh scripts/bundle-macos.sh [<triple>] [--target <triple>]
#   sh scripts/bundle-macos.sh --self-test
#
# This layout needs no code change: the launcher exports SHIBACODE_GUI_DIST
# pointing at Resources/gui-dist (the first lookup in
# src/front/gui/static_files.shiba) and the helper sits beside the CLI
# (MacOS/shibacode-webview), so the binaries from
# dist/shibacode-<triple>/ (scripts/release.sh) drop straight in behind a
# tiny launcher script. gui-dist must NOT live under MacOS/: codesign
# treats everything there as nested code and refuses the unsigned web
# assets; under Resources/ they are sealed resources instead. Signed
# inside-out (each Mach-O binary, then the
# .app, never --deep), verified strict, then packed into a UDZO dmg with
# an /Applications symlink beside the app.
#
# The bundle consumes release.sh's staging (dist/shibacode-<triple>/) and
# never invokes shibac; SHIBAC / SHIBAC_FLAGS are accepted (and unused) so
# callers can pass them uniformly, as in install-macos.sh.
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)

# --stub-assets is passed only by --self-test's child run: stub binaries
# are shell scripts, not Mach-O, and gui/dist is a stub, so the npm build
# and the codesign steps do not apply to them.
stub_assets=0

die() { echo "bundle: $*" >&2; exit 1; }

host_triple=
if [ "$(uname -s)" = Darwin ]; then
  case "$(uname -m)" in
    arm64) host_triple=aarch64-apple-darwin ;;
    x86_64) host_triple=x86_64-apple-darwin ;;
  esac
fi

usage() {
  echo "usage: sh scripts/bundle-macos.sh [<triple>] [--target <triple>] [--self-test]"
  echo "  no triple: bundle the host triple (${host_triple:-unknown})"
  echo "  needs dist/shibacode-<triple>/ from scripts/release.sh"
  echo "  SHIBAC / SHIBAC_FLAGS accepted but unused (consumes release.sh staging)"
}

triple=
self_test=0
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
    --stub-assets) stub_assets=1; shift ;;
    --target)
      [ $# -ge 2 ] || die "--target needs a triple"
      set_triple "$2"; shift 2 ;;
    --target=*) set_triple "${1#--target=}"; shift ;;
    -h|--help) usage; exit 0 ;;
    -*) die "unknown option: $1" ;;
    *) set_triple "$1"; shift ;;
  esac
done

# --stub-assets exists for --self-test's child run, which works in a copy under
# $TMPDIR. Refuse it in a real checkout: a stubbed bundle still writes
# dist/ShibaCode.app and the .dmg, unsigned and with stub GUI assets, and
# neither the name nor the artifact says so.
if [ "$stub_assets" = 1 ] && [ -e "$ROOT/.git" ]; then
  die "--stub-assets is for --self-test's temp copy only; refusing to stub a real bundle"
fi
[ -n "$triple" ] || triple=$host_triple
[ -n "$triple" ] || die "cannot determine the host triple; pass one explicitly"

run_self_test() {
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  mkdir -p "$tmp/scripts" "$tmp/gui/icons" "$tmp/gui/dist" "$tmp/dist/shibacode-$triple"
  cp "$ROOT/scripts/bundle-macos.sh" "$tmp/scripts/bundle-macos.sh"
  cp "$ROOT/shiba.toml" "$tmp/shiba.toml"
  cp "$ROOT/gui/icons/icon.icns" "$tmp/gui/icons/icon.icns"
  printf '%s\n' '<!doctype html><title>stub</title>' >"$tmp/gui/dist/index.html"
  for bin in shibacode shibacode-webview; do
    printf '%s\n' '#!/bin/sh' "echo stub $bin" >"$tmp/dist/shibacode-$triple/$bin"
    chmod +x "$tmp/dist/shibacode-$triple/$bin"
  done

  if ! sh "$tmp/scripts/bundle-macos.sh" --stub-assets "$triple" >"$tmp/run.log" 2>&1; then
    cat "$tmp/run.log" >&2
    die "self-test: child run failed"
  fi

  app=$tmp/dist/ShibaCode.app
  for want in Contents/Info.plist Contents/MacOS/shibacode Contents/MacOS/shibacode-webview \
              Contents/Resources/gui-dist/index.html Contents/Resources/icon.icns; do
    [ -f "$app/$want" ] || die "self-test: bundle missing $want"
  done
  [ -x "$app/Contents/MacOS/ShibaCodeLauncher" ] || die "self-test: launcher is not executable"
  grep -qF 'SHIBACODE_GUI_DIST="$(dirname "$0")/../Resources/gui-dist" exec' "$app/Contents/MacOS/ShibaCodeLauncher" \
    || die "self-test: launcher does not set SHIBACODE_GUI_DIST and exec shibacode --gui"
  plutil -lint "$app/Contents/Info.plist" >/dev/null \
    || die "self-test: Info.plist fails plutil -lint"
  ver=$(sed -n 's/^version = "\(.*\)"/\1/p' "$ROOT/shiba.toml" | head -n 1)
  for want in 'com.pafera.shibacode' 'ShibaCode uses the microphone for voice input.' "$ver" '11.0'; do
    grep -qF "$want" "$app/Contents/Info.plist" || die "self-test: Info.plist missing '$want'"
  done
  grep -q "bundle: codesign skipped (--stub-assets" "$tmp/run.log" || die "self-test: codesign stub-skip was not announced"
  grep -q "bundle: npm build skipped (--stub-assets" "$tmp/run.log" || die "self-test: npm-build stub-skip was not announced"
  dmg=$tmp/dist/ShibaCode-$ver-$triple.dmg
  [ -f "$dmg" ] || die "self-test: dmg missing for $ver/$triple"
  hdiutil verify "$dmg" >/dev/null || die "self-test: dmg fails hdiutil verify"
  dmgmnt=$(mktemp -d)
  diskutil image attach --mountOptions nobrowse --readOnly --mountPoint "$dmgmnt" "$dmg" >/dev/null \
    || die "self-test: dmg does not attach"
  if [ ! -d "$dmgmnt/ShibaCode.app" ]; then
    hdiutil detach "$dmgmnt" >/dev/null 2>&1 || true
    die "self-test: dmg does not contain ShibaCode.app"
  fi
  hdiutil detach "$dmgmnt" >/dev/null 2>&1 || true
  rmdir "$dmgmnt" 2>/dev/null || true
  echo "bundle: self-test ok"
}

if [ "$self_test" = 1 ]; then
  run_self_test
  exit 0
fi

ver=$(sed -n 's/^version = "\(.*\)"/\1/p' "$ROOT/shiba.toml" | head -n 1)
[ -n "$ver" ] || die "no version in shiba.toml"

stage=$ROOT/dist/shibacode-$triple
[ -x "$stage/shibacode" ] && [ -x "$stage/shibacode-webview" ] \
  || die "no release staging at $stage; run: sh scripts/release.sh $triple"
[ -f "$ROOT/gui/icons/icon.icns" ] || die "no icon at gui/icons/icon.icns"

if [ "$stub_assets" != 1 ]; then
  # Fresh gui/dist, mirroring install-macos.sh: build when missing or any
  # frontend input is newer than it.
  needs_build=0
  if [ ! -f "$ROOT/gui/dist/index.html" ]; then
    needs_build=1
  elif [ -n "$(find "$ROOT/gui/src" "$ROOT/gui/scripts" "$ROOT/gui/index.html" \
        "$ROOT/gui/package.json" "$ROOT/gui/package-lock.json" \
        "$ROOT/gui/vite.config.ts" "$ROOT/gui/tsconfig.json" \
        -newer "$ROOT/gui/dist/index.html" -print -quit 2>/dev/null)" ]; then
    needs_build=1
  fi
  if [ "$needs_build" = 1 ]; then
    [ -d "$ROOT/gui/node_modules" ] || npm --prefix "$ROOT/gui" ci --prefer-offline
    npm --prefix "$ROOT/gui" run build
  fi
else
  echo "bundle: npm build skipped (--stub-assets: stub gui/dist)"
fi
[ -f "$ROOT/gui/dist/index.html" ] || die "no gui/dist/index.html; run: npm --prefix gui run build"

app=$ROOT/dist/ShibaCode.app
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$stage/shibacode" "$app/Contents/MacOS/shibacode"
cp "$stage/shibacode-webview" "$app/Contents/MacOS/shibacode-webview"
chmod +x "$app/Contents/MacOS/shibacode" "$app/Contents/MacOS/shibacode-webview"
cp -R "$ROOT/gui/dist" "$app/Contents/Resources/gui-dist"
cp "$ROOT/gui/icons/icon.icns" "$app/Contents/Resources/icon.icns"
cat >"$app/Contents/MacOS/ShibaCodeLauncher" <<'EOS'
#!/bin/sh
SHIBACODE_GUI_DIST="$(dirname "$0")/../Resources/gui-dist" exec "$(dirname "$0")/shibacode" --gui "$@"
EOS
chmod +x "$app/Contents/MacOS/ShibaCodeLauncher"

cat >"$app/Contents/Info.plist" <<EOS
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleName</key>
	<string>ShibaCode</string>
	<key>CFBundleDisplayName</key>
	<string>ShibaCode</string>
	<key>CFBundleIdentifier</key>
	<string>com.pafera.shibacode</string>
	<key>CFBundleExecutable</key>
	<string>ShibaCodeLauncher</string>
	<key>CFBundleIconFile</key>
	<string>icon</string>
	<key>CFBundlePackageType</key>
	<string>APPL</string>
	<key>CFBundleShortVersionString</key>
	<string>$ver</string>
	<key>CFBundleVersion</key>
	<string>$ver</string>
	<key>LSMinimumSystemVersion</key>
	<string>11.0</string>
	<key>NSHighResolutionCapable</key>
	<true/>
	<key>NSMicrophoneUsageDescription</key>
	<string>ShibaCode uses the microphone for voice input.</string>
</dict>
</plist>
EOS
plutil -lint "$app/Contents/Info.plist" >/dev/null \
  || die "Info.plist fails plutil -lint"

if [ "$stub_assets" = 1 ]; then
  echo "bundle: codesign skipped (--stub-assets: stub binaries are not Mach-O)"
else
  # Inside-out: each Mach-O binary first, then the .app (no --deep).
  for f in "$app/Contents/MacOS/shibacode" "$app/Contents/MacOS/shibacode-webview"; do
    codesign --force --sign - --timestamp=none "$f"
  done
  codesign --force --sign - --timestamp=none "$app"
  codesign --verify --strict --verbose=2 "$app"
  echo "bundle: codesign ok"
fi

# `diskutil image create from <folder>` fails intermittently (error 156): fill a blank image instead.
dmg_stage=$(mktemp -d)
mnt=$dmg_stage/mnt
mkdir "$mnt"
trap 'diskutil eject "$mnt" >/dev/null 2>&1; rm -rf "$dmg_stage"' EXIT
kb=$(du -sk "$app" | cut -f1)
diskutil image create blank --size $(( (kb + kb / 2 + 16384) * 1024 )) --fs APFS --volumeName ShibaCode "$dmg_stage/rw.dmg"
diskutil image attach --nobrowse --mountPoint "$mnt" "$dmg_stage/rw.dmg" >/dev/null
ditto "$app" "$mnt/ShibaCode.app"
ln -s /Applications "$mnt/Applications"
diskutil eject "$mnt" >/dev/null
dmg=$ROOT/dist/ShibaCode-$ver-$triple.dmg
rm -f "$dmg"
diskutil image create from --format UDZO "$dmg_stage/rw.dmg" "$dmg"
hdiutil verify "$dmg" >/dev/null || die "dmg fails hdiutil verify: $dmg"
rm -rf "$dmg_stage"
trap - EXIT

echo "bundle: dist/ShibaCode.app"
echo "bundle: dist/ShibaCode-$ver-$triple.dmg"
