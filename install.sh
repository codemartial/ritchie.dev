#!/bin/sh
# Install the Ritchie compiler (ritchie, rcc and rcrun) for this machine.
#
#   curl -fsSL https://ritchie.dev/install.sh | sh
#
# RITCHIE_BIN_DIR picks the directory the commands go in (default
# ~/.local/bin). The compiled runtime goes in lib/ritchie beside that
# directory (default ~/.local/lib/ritchie), where ritchie looks for it.
#
# The binaries are licensed under the Functional Source License, Version 1.1,
# ALv2 Future License, at https://ritchie.dev/downloads/LICENSE.txt.
#
# The whole script is one function called on the last line, so a download
# cut short runs nothing.
set -eu

main() {
  version='2026-12-28-ef724bdc'
  base=${RITCHIE_DOWNLOAD_URL:-'https://github.com/codemartial/ritchie/releases/download/2026-12-28-ef724bdc'}
  bindir=${RITCHIE_BIN_DIR:-$HOME/.local/bin}
  sharedir=${RITCHIE_SHARE_DIR:-$HOME/.local/share/ritchie}

  case $(uname -s) in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) fail "this installer supports macOS and Linux; for Windows, download the zip from https://ritchie.dev/downloads/releases/" ;;
  esac
  case $(uname -m) in
    x86_64 | amd64) arch=amd64 ;;
    arm64 | aarch64) arch=arm64 ;;
    *) fail "no build for $(uname -m); see https://ritchie.dev/downloads/releases/" ;;
  esac
  # A shell running under Rosetta reports x86_64 on Apple silicon.
  if [ "$os-$arch" = darwin-amd64 ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ]; then
    arch=arm64
  fi

  name=ritchie-$version-$os-$arch
  archive=$name.tar.gz
  case $os-$arch in
    darwin-arm64) expected='c70db023fbf6f6340e668d6b180d96f5dea6b1843bc89e3d063339d770bb5be3' ;;
    darwin-amd64) expected='f04a7018a237953f2adf34da3a4da23fd9eb091079c186f46bbc7a4a076014ab' ;;
    linux-amd64) expected='1f255e74a2a9ccfc764071e798d3d02d3b73f745786b69173d07d791711ce33e' ;;
    linux-arm64) expected='cd972c7d50c7c5dc6d23c0c96ca9a0edbf9a8c56d2551b31de53dfca1ff35cb0' ;;
    *) fail "no build for $os/$arch; see https://ritchie.dev/downloads/releases/" ;;
  esac

  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT INT TERM
  say "downloading $archive"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL -o "$tmp/$archive" "$base/$archive" || fail "could not download $base/$archive"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$tmp/$archive" "$base/$archive" || fail "could not download $base/$archive"
  else
    fail "curl or wget is required"
  fi

  if command -v sha256sum >/dev/null 2>&1; then
    actual=$(sha256sum "$tmp/$archive" | cut -d' ' -f1)
  elif command -v shasum >/dev/null 2>&1; then
    actual=$(shasum -a 256 "$tmp/$archive" | cut -d' ' -f1)
  else
    fail "sha256sum or shasum is required to verify the download"
  fi
  [ "$actual" = "$expected" ] || fail "checksum mismatch for $archive: expected $expected, got $actual"

  tar -xzf "$tmp/$archive" -C "$tmp"
  mkdir -p "$bindir" "$sharedir"
  libdir=$(cd "$bindir/.." && pwd -P)/lib
  mkdir -p "$libdir"
  rm -rf "$libdir/ritchie.new"
  cp -R "$tmp/$name/lib/ritchie" "$libdir/ritchie.new"
  for command in ritchie rcc rcrun; do
    cp "$tmp/$name/bin/$command" "$tmp/$command.new"
    chmod 755 "$tmp/$command.new"
    mv -f "$tmp/$command.new" "$bindir/$command"
  done
  rm -rf "$libdir/ritchie"
  mv "$libdir/ritchie.new" "$libdir/ritchie"
  rm -rf "$sharedir/third-party"
  cp "$tmp/$name/LICENSE" "$sharedir/LICENSE"
  cp -R "$tmp/$name/third-party" "$sharedir/third-party"
  say "installed ritchie $version in $bindir, with its runtime in $libdir/ritchie"
  say "licensed under FSL-1.1-ALv2: $sharedir/LICENSE"

  case ":$PATH:" in
    *":$bindir:"*) ;;
    *) say "add $bindir to PATH, for example: export PATH=\"$bindir:\$PATH\"" ;;
  esac
}

say() { printf 'ritchie-install: %s\n' "$1"; }
fail() { printf 'ritchie-install: %s\n' "$1" >&2; exit 1; }

main "$@"
