#!/bin/sh
# Build a static OpenSSL 3 for SHIBA_STATIC_C=openssl builds on Linux
# (install-linux.sh, release.sh) and print its prefix on the last line.
#
#   sh scripts/openssl-static.sh
#
# Distros ship only libssl.so/libcrypto.so, and a binary linked against them
# runs only where the same soname exists (Arch has libssl.so.4, Ubuntu 24.04
# libssl.so.3). The static archives go to ~/.cache/shiba/openssl/<triple>,
# the prefix release.sh already uses for cross builds; a second run with the
# same version is a no-op.
#
# Security: the version and the tarball's sha256 are pinned here (checked
# against both the GitHub release digest and openssl.org's .sha256). The
# download is HTTPS-only (file:// is allowed for tests), the checksum is
# verified before anything is extracted, extraction goes into a fresh empty
# directory, and the build is staged and moved into place only once it
# succeeded, so a failure never leaves a half-installed prefix. To upgrade,
# change VERSION and SHA256 together, from the release's published digest.
#
# Root CAs: OPENSSLDIR is compiled in, but shibalang's tls package loads the
# distro bundles itself, so the static build verifies on any distro.
# Runtime loading is off (no-dso, no-module, no-engine): OpenSSL would
# otherwise look for provider and engine .so files under its compiled-in
# prefix on the user's machine. Nothing in shibalang uses either. The build's
# --prefix is a neutral BUILD_PREFIX, not the cache dir, so no $HOME path (and
# no username) is compiled into the binaries; the .pc files are pointed at the
# cache dir after the install.
#
# SHIBA_OPENSSL_PREFIX overrides the prefix; SHIBA_OPENSSL_URL the download
# (tests point it at a bad file:// tarball; the pinned sha256 still applies).
set -eu

VERSION=3.5.10
SHA256=809c73022dfbda5dc7c6c6908cb838d59cbbace61c02f4e6b5cbf0b3c456ca03
# The Configure options; a change to them (like to VERSION) rebuilds the cache.
OPTIONS="no-shared no-dso no-module no-engine no-tests no-docs -fPIC"
BUILD_PREFIX=/opt/shiba-openssl
URL=${SHIBA_OPENSSL_URL:-https://github.com/openssl/openssl/releases/download/openssl-$VERSION/openssl-$VERSION.tar.gz}

die() { echo "openssl-static: $*" >&2; exit 1; }

[ "$(uname -s)" = Linux ] || die "Linux only (macOS uses Homebrew's openssl@3)"
case $(uname -m) in
  x86_64) triple=x86_64-unknown-linux-gnu; target=linux-x86_64 ;;
  aarch64 | arm64) triple=aarch64-unknown-linux-gnu; target=linux-aarch64 ;;
  *) die "no OpenSSL target for $(uname -m)" ;;
esac
prefix=${SHIBA_OPENSSL_PREFIX:-$HOME/.cache/shiba/openssl/$triple}
# The prefix is replaced wholesale (rm -rf) on a rebuild: only an absolute,
# dedicated directory will do.
case $prefix in
  /*) ;;
  *) die "SHIBA_OPENSSL_PREFIX must be an absolute path, not '$prefix'" ;;
esac
prefix=${prefix%/}
case $prefix in
  "" | "$HOME" | "${HOME%/}" | /home | /root | /usr | /usr/local | /opt | /tmp) die "refusing prefix '${prefix:-/}'" ;;
esac
opt_id=$(printf '%s' "$OPTIONS $BUILD_PREFIX" | sha256sum | cut -c1-12)
stamp_name=".shiba-openssl-$VERSION-$SHA256-$opt_id"
stamp="$prefix/$stamp_name"

if [ -f "$stamp" ] && [ -f "$prefix/lib/libssl.a" ] && [ -f "$prefix/lib/libcrypto.a" ] \
    && [ -f "$prefix/lib/pkgconfig/openssl.pc" ]; then
  echo "$prefix"
  exit 0
fi

for tool in perl make cc tar sha256sum; do
  command -v "$tool" >/dev/null 2>&1 || die "building OpenSSL needs $tool"
done
command -v curl >/dev/null 2>&1 || die "downloading OpenSSL needs curl"

mkdir -p "$(dirname "$prefix")"
# One build at a time per prefix: two runs (install-linux.sh beside release.sh)
# would otherwise delete the prefix the other is linking against.
if command -v flock >/dev/null 2>&1; then
  exec 9>"$prefix.lock"
  flock 9
  if [ -f "$stamp" ] && [ -f "$prefix/lib/libssl.a" ] && [ -f "$prefix/lib/libcrypto.a" ] \
      && [ -f "$prefix/lib/pkgconfig/openssl.pc" ]; then
    echo "$prefix"
    exit 0
  fi
fi
# A prefix not made by this script (no stamp of any version) is left alone.
if [ -e "$prefix" ] && [ -n "$(ls -A "$prefix" 2>/dev/null)" ] \
    && [ -z "$(find "$prefix" -maxdepth 1 -name '.shiba-openssl-*' -print -quit 2>/dev/null)" ]; then
  die "$prefix exists and was not made by openssl-static.sh; remove it or set SHIBA_OPENSSL_PREFIX"
fi
# Staged beside the prefix so the final mv stays on one filesystem.
work=$(mktemp -d "$(dirname "$prefix")/.openssl-build.XXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 130' INT TERM
mkdir "$work/dl" "$work/src" "$work/dest"

echo "openssl-static: downloading OpenSSL $VERSION" >&2
curl --proto '=https,file' --proto-redir '=https' --tlsv1.2 -fsSL "$URL" -o "$work/dl/openssl.tar.gz" \
  || die "download failed: $URL"
got=$(sha256sum "$work/dl/openssl.tar.gz" | awk '{print $1}')
[ "$got" = "$SHA256" ] || die "sha256 mismatch for $URL (expected $SHA256, got $got); nothing was installed"

tar -xzf "$work/dl/openssl.tar.gz" -C "$work/src"
srcdir="$work/src/openssl-$VERSION"
[ -f "$srcdir/Configure" ] || die "the tarball has no openssl-$VERSION/Configure"

jobs=$(nproc 2>/dev/null || echo 4)
echo "openssl-static: building OpenSSL $VERSION ($target, static) into $prefix" >&2
# Chained with &&: `set -e` is off inside the `( ) ||` below, so a failed
# Configure would otherwise still run make.
(
  cd "$srcdir" &&
  # -fPIC: the archives are linked into position-independent executables.
  # Word splitting of $OPTIONS is intended.
  ./Configure "$target" $OPTIONS \
    --prefix="$BUILD_PREFIX" --libdir=lib --openssldir=/etc/ssl &&
  make -j"$jobs" build_libs &&
  make install_dev DESTDIR="$work/dest"
) >"$work/build.log" 2>&1 || { tail -n 40 "$work/build.log" >&2; die "the OpenSSL build failed"; }

staged="$work/dest$BUILD_PREFIX"
[ -f "$staged/lib/libssl.a" ] && [ -f "$staged/lib/libcrypto.a" ] && [ -f "$staged/lib/pkgconfig/openssl.pc" ] \
  || die "the OpenSSL install produced no libssl.a/libcrypto.a/openssl.pc"
# pkg-config must find the archives where they end up; CMake files go unused.
for pc in "$staged"/lib/pkgconfig/*.pc; do
  sed "s|^prefix=.*|prefix=$prefix|" "$pc" >"$pc.new" && mv "$pc.new" "$pc"
done
rm -rf "$staged/lib/cmake"
: >"$staged/$stamp_name"
rm -rf "$prefix"
mv "$staged" "$prefix"
echo "openssl-static: installed OpenSSL $VERSION in $prefix" >&2
echo "$prefix"
