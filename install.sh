#!/bin/sh
# see-plan installer for macOS and Linux.
#   curl -fsSL https://github.com/AliA1997/my-lavish/releases/latest/download/install.sh | sh
#   ... | sh -s -- --install-skill      (also copy the Claude Code skill to ~/.claude/skills/my-lavish)
#   ... | sh -s -- --version 4.3.1      (a pinned release; or set SEE_PLAN_VERSION=4.3.1)
# Downloads the latest (or pinned) release, checks it against SHA256SUMS, and installs to ~/.see-plan/bin.
set -eu

VERSION="${SEE_PLAN_VERSION:-latest}"
INSTALL_SKILL="${SEE_PLAN_INSTALL_SKILL:-0}"
while [ $# -gt 0 ]; do
  case "$1" in
    --install-skill) INSTALL_SKILL=1 ;;
    --version) [ $# -ge 2 ] || { echo "--version needs a value, like --version 4.3.1" >&2; exit 2; }; VERSION="$2"; shift ;;
    --version=*) VERSION="${1#--version=}" ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

REPO="https://github.com/AliA1997/my-lavish/releases"
# Release tags are v<semver>; accept 4.3.1 or v4.3.1.
case "$VERSION" in latest|v*) ;; *) VERSION="v$VERSION" ;; esac
if [ "$VERSION" = "latest" ]; then BASE="$REPO/latest/download"; else BASE="$REPO/download/$VERSION"; fi

case "$(uname -s)" in
  Darwin) os=macos ;;
  Linux) os=linux ;;
  *) echo "Unsupported OS: $(uname -s). On Windows use install.ps1." >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64|amd64) arch=x64 ;;
  arm64|aarch64) arch=arm64 ;;
  *) echo "Unsupported CPU: $(uname -m)" >&2; exit 1 ;;
esac
if [ "$os" = linux ] && [ "$arch" != x64 ]; then
  echo "No Linux $arch build yet. Install with npm instead: npm install -g github:AliA1997/my-lavish" >&2
  exit 1
fi

ASSET="see-plan-$os-$arch.tar.gz"
INSTALL_DIR="$HOME/.see-plan/bin"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Downloading $ASSET ($VERSION) ..."
curl -fsSL "$BASE/$ASSET" -o "$TMP/$ASSET"
curl -fsSL "$BASE/SHA256SUMS" -o "$TMP/SHA256SUMS"

expected="$(grep " \*\{0,1\}$ASSET\$" "$TMP/SHA256SUMS" | awk '{print $1}' | head -n 1)"
[ -n "$expected" ] || { echo "SHA256SUMS has no entry for $ASSET" >&2; exit 1; }
if command -v sha256sum >/dev/null 2>&1; then
  actual="$(sha256sum "$TMP/$ASSET" | awk '{print $1}')"
else
  actual="$(shasum -a 256 "$TMP/$ASSET" | awk '{print $1}')"
fi
[ "$expected" = "$actual" ] || { echo "Checksum mismatch for $ASSET: expected $expected, got $actual" >&2; exit 1; }
echo "Checksum OK."

mkdir -p "$TMP/unpacked" "$INSTALL_DIR"
tar -xzf "$TMP/$ASSET" -C "$TMP/unpacked"
for f in see-plan LICENSE NOTICE THIRD_PARTY_LICENSES.txt README.md; do
  cp -f "$TMP/unpacked/$f" "$INSTALL_DIR/"
done
chmod 755 "$INSTALL_DIR/see-plan"
# `see` is the main command; `see-plan` stays as an alias.
ln -sf see-plan "$INSTALL_DIR/see"

if [ "$INSTALL_SKILL" = 1 ]; then
  mkdir -p "$HOME/.claude/skills/my-lavish"
  cp -f "$TMP/unpacked/skills/my-lavish/"* "$HOME/.claude/skills/my-lavish/"
  echo "Installed the Claude Code skill to ~/.claude/skills/my-lavish."
else
  echo "Skill not installed. Re-run with --install-skill to add it to ~/.claude/skills."
fi

echo "see $("$INSTALL_DIR/see" --version) installed to $INSTALL_DIR (see-plan still works)."
case ":$PATH:" in
  *":$INSTALL_DIR:"*) ;;
  *)
    shell_rc="$HOME/.profile"
    case "${SHELL:-}" in
      */zsh) shell_rc="$HOME/.zshrc" ;;
      */bash) shell_rc="$HOME/.bashrc" ;;
      */fish) shell_rc="$HOME/.config/fish/config.fish" ;;
    esac
    echo "Add it to your PATH, for example:"
    echo "  echo 'export PATH=\"\$HOME/.see-plan/bin:\$PATH\"' >> $shell_rc"
    echo "Then open a new terminal, or run: exec \$SHELL"
    ;;
esac
if [ -n "${WSL_DISTRO_NAME:-}" ]; then
  echo "WSL detected (${WSL_DISTRO_NAME}). Keep your projects inside WSL (for example ~/projects), not under /mnt/c: file watching is unreliable there."
  echo "The page opens in your Windows browser. If it does not, run: see url"
fi
echo "Next: see --help"
