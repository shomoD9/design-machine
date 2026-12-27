#!/bin/sh
# Launcher installed by make-extension.sh and make-plugin.sh. Prefer the same or a newer Desma app on this Mac.
# The public plugin's launcher has the same part between the two lines with "checks", so that both choose alike. export-public.sh copies it there.
set -eu

# ---- checks begin
fail() { printf '%s\n' "$1" >&2; exit "${2:-1}"; }

[ "$(uname -s)" = Darwin ] || fail 'desma needs a Mac.'
# A native arm64 shell can identify itself without a sysctl call. The fallback allows a shell under Rosetta.
if [ "$(uname -m)" != arm64 ]; then
    [ "$(sysctl -n hw.optional.arm64 2>/dev/null || printf 0)" = 1 ] || fail 'desma needs a Mac with Apple silicon.'
fi
system=$(sw_vers -productVersion)
[ "${system%%.*}" -ge 15 ] || fail "desma needs macOS 15 or later, and this is macOS $system."

# A launcher may be on PATH or reached through a symlink in another directory.
self=$0
while [ -L "$self" ]; do
    target=$(readlink "$self")
    case $target in
        /*) self=$target ;;
        *) self=$(dirname "$self")/$target ;;
    esac
done
here=$(cd "$(dirname "$self")" && pwd -P)
root=$(dirname "$here")

version_in() { sed -n 's/^ *"version": *"\([0-9.]*\)".*/\1/p' "$1"; }

# Compare version numbers component by component.
reaches() {
    awk -v a="$1" -v b="$2" 'BEGIN {
        if (a !~ /^[0-9]+\.[0-9]+\.[0-9]+$/ || b !~ /^[0-9]+\.[0-9]+\.[0-9]+$/) exit 1
        split(a, x, "."); split(b, y, ".")
        for (i = 1; i <= 3; i++) if (x[i] + 0 != y[i] + 0) exit !(x[i] + 0 > y[i] + 0)
    }'
}

# Sets "found" to the desma of an installed app that has at least version $1. Without one it is empty, and "old" is the version of an
# app that is too old, if there is one.
find_app() {
    found=
    old=
    for folder in "${HOME:-}/Applications" /Applications; do
        app="$folder/Desma.app/Contents"
        [ -x "$app/MacOS/desma" ] || continue
        [ "$(plutil -extract CFBundleIdentifier raw -o - "$app/Info.plist" 2>/dev/null)" = dev.shomo.desma ] || continue
        theirs=$(plutil -extract CFBundleShortVersionString raw -o - "$app/Info.plist" 2>/dev/null) || continue
        if reaches "$theirs" "$1"; then found="$app/MacOS/desma"; return; fi
        old=$theirs
    done
}
# ---- checks end

if [ -f "$root/.claude-plugin/plugin.json" ]; then
    manifest="$root/.claude-plugin/plugin.json"
    bundled="$root/libexec/desma"
else
    manifest="$root/manifest.json"
    bundled="$here/desma-bin"
fi
find_app "$(version_in "$manifest")"
if [ -n "$found" ]; then exec "$found" "$@"; fi
[ -x "$bundled" ] || fail 'This package has no desma in it. Build or install it again.'
exec "$bundled" "$@"
