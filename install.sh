#!/bin/sh
# see-plan installer for macOS and Linux. Never needs root, sudo or admin rights: everything goes under $HOME.
#   curl -fsSL https://github.com/AliA1997/my-lavish/releases/latest/download/install.sh | sh
#   ... | sh -s -- --install-skill      (also copy the Claude Code skill to ~/.claude/skills/my-lavish)
#   ... | sh -s -- --version 4.3.1      (a pinned release; or set SEE_PLAN_VERSION=4.3.1)
# Downloads the latest (or pinned) release, checks it against SHA256SUMS, and installs to ~/.see-plan/bin.
set -eu

VERSION="${SEE_PLAN_VERSION:-latest}"
INSTALL_SKILL="${SEE_PLAN_INSTALL_SKILL:-0}"
INSTALL_DIR="${SEE_PLAN_INSTALL_DIR:-$HOME/.see-plan/bin}"
FROM_FILE=""
SUMS_FILE=""
MODIFY_PATH="${SEE_PLAN_MODIFY_PATH:-1}"
CA="${SEE_PLAN_CA_BUNDLE:-}"
while [ $# -gt 0 ]; do
  case "$1" in
    --install-skill) INSTALL_SKILL=1 ;;
    --version) [ $# -ge 2 ] || { echo "--version needs a value, like --version 4.3.1" >&2; exit 2; }; VERSION="$2"; shift ;;
    --version=*) VERSION="${1#--version=}" ;;
    --from-file) [ $# -ge 2 ] || { echo "--from-file needs a path" >&2; exit 2; }; FROM_FILE="$2"; shift ;;
    --sums) [ $# -ge 2 ] || { echo "--sums needs a path" >&2; exit 2; }; SUMS_FILE="$2"; shift ;;
    --dir) [ $# -ge 2 ] || { echo "--dir needs a path" >&2; exit 2; }; INSTALL_DIR="$2"; shift ;;
    --no-modify-path) MODIFY_PATH=0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

fail() { echo "see-plan install: $*" >&2; exit 1; }

# curl, or wget when curl is missing; SEE_PLAN_CA_BUNDLE trusts a company CA.
download() {
  if command -v curl >/dev/null 2>&1; then
    if [ -n "$CA" ]; then curl -fsSL --cacert "$CA" "$1" -o "$2"; else curl -fsSL "$1" -o "$2"; fi
  elif command -v wget >/dev/null 2>&1; then
    if [ -n "$CA" ]; then wget -q --ca-certificate="$CA" -O "$2" "$1"; else wget -q -O "$2" "$1"; fi
  else
    fail "neither curl nor wget is installed"
  fi
}
# Prints the SHA-256 of $1, or nothing when no tool is available.
sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'
  elif command -v openssl >/dev/null 2>&1; then openssl dgst -sha256 "$1" | awk '{print $NF}'
  fi
}

REPO="https://github.com/AliA1997/my-lavish/releases"
# Release tags are v<semver>; accept 4.3.1 or v4.3.1.
case "$VERSION" in latest|v*) ;; *) VERSION="v$VERSION" ;; esac
if [ "$VERSION" = "latest" ]; then BASE="$REPO/latest/download"; else BASE="$REPO/download/$VERSION"; fi

case "$(uname -s)" in
  Darwin) os=macos ;;
  Linux) os=linux ;;
  *) fail "unsupported OS: $(uname -s). On Windows use install.ps1." ;;
esac
case "$(uname -m)" in
  x86_64|amd64) arch=x64 ;;
  arm64|aarch64) arch=arm64 ;;
  *) fail "unsupported CPU: $(uname -m)" ;;
esac

# The Linux build embeds Node 22, which needs glibc 2.28+ (RHEL/CentOS 8+, Ubuntu 18.10+, Debian 10+).
if [ "$os" = linux ]; then
  glibc="$(getconf GNU_LIBC_VERSION 2>/dev/null | awk '{print $2}')"
  if [ -z "$glibc" ]; then
    echo "warning: glibc not found (Alpine/musl?). The prebuilt binary needs glibc; if it fails, use: npm install -g github:AliA1997/my-lavish" >&2
  else
    major="${glibc%%.*}"; minor="${glibc#*.}"; minor="${minor%%.*}"
    if [ "$major" -lt 2 ] || { [ "$major" -eq 2 ] && [ "$minor" -lt 28 ]; }; then
      fail "this system has glibc $glibc; the see-plan binary needs 2.28 or newer (RHEL/CentOS 7 is too old). Ask for a newer image, or run see-plan inside a container or WSL."
    fi
  fi
fi

ASSET="see-plan-$os-$arch.tar.gz"

# A writable temp folder: /tmp can be read-only or full on locked-down machines, so fall back to $HOME.
TMP="$(mktemp -d 2>/dev/null || true)"
if [ -z "$TMP" ] || [ ! -w "$TMP" ]; then
  TMP="$HOME/.see-plan/tmp.$$"
  mkdir -p "$TMP" || fail "cannot create a temp folder (tried mktemp and $TMP)"
fi
trap 'rm -rf "$TMP"' EXIT

ASSET_NAME="$ASSET" # always check against this platform's entry, even if the archive was renamed
if [ -n "$FROM_FILE" ]; then
  [ -f "$FROM_FILE" ] || fail "--from-file: $FROM_FILE not found"
  cp "$FROM_FILE" "$TMP/$ASSET"
  if [ -n "$SUMS_FILE" ]; then
    [ -f "$SUMS_FILE" ] || fail "--sums: $SUMS_FILE not found"
    cp "$SUMS_FILE" "$TMP/SHA256SUMS"
  fi
else
  echo "Downloading $ASSET ($VERSION) ..."
  if ! download "$BASE/$ASSET" "$TMP/$ASSET"; then
    fail "download failed from $BASE/$ASSET.
  - Behind a company proxy? export HTTPS_PROXY=http://proxy.host:port and run again.
  - TLS/certificate error? export SEE_PLAN_CA_BUNDLE=/path/to/company-ca.pem and run again.
  - github.com blocked? Download $ASSET and SHA256SUMS on another machine, copy them here, and run:
      sh install.sh --from-file $ASSET --sums SHA256SUMS"
  fi
  download "$BASE/SHA256SUMS" "$TMP/SHA256SUMS" || fail "could not download SHA256SUMS from $BASE"
fi

if [ -f "$TMP/SHA256SUMS" ]; then
  expected="$(awk -v n="$ASSET_NAME" '{f=$2; sub(/^\*/, "", f); if (f == n) {print $1; exit}}' "$TMP/SHA256SUMS")"
  [ -n "$expected" ] || fail "SHA256SUMS has no entry for $ASSET_NAME"
  actual="$(sha256 "$TMP/$ASSET")"
  if [ -z "$actual" ]; then
    [ "${SEE_PLAN_SKIP_CHECKSUM:-0}" = 1 ] || fail "no sha256sum, shasum or openssl found, so the download cannot be verified. Install one, or set SEE_PLAN_SKIP_CHECKSUM=1 to install unverified."
    echo "warning: SEE_PLAN_SKIP_CHECKSUM=1; the checksum was NOT checked." >&2
  else
    [ "$expected" = "$actual" ] || fail "checksum mismatch for $ASSET_NAME: expected $expected, got $actual"
    echo "Checksum OK."
  fi
else
  echo "warning: no SHA256SUMS given; the checksum was NOT checked (pass --sums SHA256SUMS)." >&2
fi

mkdir -p "$TMP/unpacked" "$INSTALL_DIR" || fail "cannot create $INSTALL_DIR. Pick a folder you own with --dir <path>."
[ -w "$INSTALL_DIR" ] || fail "$INSTALL_DIR is not writable. Pick a folder you own with --dir <path>."
INSTALL_DIR="$(cd "$INSTALL_DIR" && pwd)" # absolute, so the PATH line works from any folder
tar -xzf "$TMP/$ASSET" -C "$TMP/unpacked" || fail "could not unpack $ASSET_NAME (is it the right file for $os-$arch?)"
# Remove the old program first, so a running or symlinked older release is replaced, not written through.
[ ! -f "$TMP/unpacked/see-plan" ] || rm -f "$INSTALL_DIR/see-plan" "$INSTALL_DIR/see"
for f in see-plan LICENSE NOTICE THIRD_PARTY_LICENSES.txt README.md; do
  [ -f "$TMP/unpacked/$f" ] && cp -f "$TMP/unpacked/$f" "$INSTALL_DIR/"
done
chmod 755 "$INSTALL_DIR/see-plan"
# `see` is the main command; `see-plan` stays as an alias.
ln -sf see-plan "$INSTALL_DIR/see"

if ! version_out="$("$INSTALL_DIR/see-plan" --version 2>&1)"; then
  fail "the binary did not run: $version_out
  If it says 'Permission denied', $INSTALL_DIR is on a noexec mount; reinstall with --dir to a folder that allows running programs."
fi

if [ "$INSTALL_SKILL" = 1 ]; then
  mkdir -p "$HOME/.claude/skills/my-lavish"
  cp -f "$TMP/unpacked/skills/my-lavish/"* "$HOME/.claude/skills/my-lavish/"
  echo "Installed the Claude Code skill to ~/.claude/skills/my-lavish."
else
  echo "Skill not installed. Re-run with --install-skill to add it to ~/.claude/skills."
fi

echo "see $version_out installed to $INSTALL_DIR (see-plan still works)."
case ":$PATH:" in
  ":$INSTALL_DIR:"*) ;; # must be first, so an older copy (for example from npm) never wins
  *)
    shell_rc="$HOME/.profile"
    line="export PATH=\"$INSTALL_DIR:\$PATH\""
    case "${SHELL:-}" in
      */zsh) shell_rc="$HOME/.zshrc" ;;
      */bash) shell_rc="$HOME/.bashrc" ;;
      */fish) shell_rc="$HOME/.config/fish/config.fish"; line="fish_add_path \"$INSTALL_DIR\"" ;;
    esac
    if [ "$MODIFY_PATH" = 1 ] && { [ ! -e "$shell_rc" ] || [ -w "$shell_rc" ]; } && mkdir -p "$(dirname "$shell_rc")" 2>/dev/null; then
      if ! grep -qsF "$INSTALL_DIR" "$shell_rc"; then
        printf '\n# see-plan\n%s\n' "$line" >> "$shell_rc"
        echo "Added $INSTALL_DIR to your PATH in $shell_rc."
      fi
      echo "Open a new terminal, or run: . $shell_rc"
    else
      echo "Add it to your PATH, for example:"
      echo "  echo '$line' >> $shell_rc"
    fi
    ;;
esac
if [ -n "${WSL_DISTRO_NAME:-}" ] || grep -qsi microsoft /proc/version; then
  echo "WSL detected. Keep your projects inside WSL (for example ~/projects), not under /mnt/c: file watching is unreliable there."
  echo "The page opens in your Windows browser. If it does not, run: see url"
fi
# A server from an older release may still be running.
"$INSTALL_DIR/see" stop >/dev/null 2>&1 || echo "Could not stop a running server; run: see stop"
if [ "${SEE_PLAN_NO_OPEN:-0}" != 1 ] && [ -z "${CI:-}" ]; then
  echo "Opening the dashboard ..."
  "$INSTALL_DIR/see-plan" </dev/null || echo "Could not open the dashboard; run: see"
fi
echo "Next: see --help"
