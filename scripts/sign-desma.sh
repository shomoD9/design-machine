#!/bin/sh
# Signs one desma with the only right it needs, which is to compile JavaScript. make-app.sh and make-plugin.sh call it with the
# file. The signature is ad hoc unless DESMA_SIGN_ID names an identity.
set -eu
identity=${DESMA_SIGN_ID:--}
timestamp=--timestamp=none
if [ "$identity" != - ]; then timestamp=--timestamp; fi
entitlements=$(mktemp "${TMPDIR:-/tmp}/desma.entitlements.XXXXXX")
trap 'rm -f "$entitlements"' EXIT
cat > "$entitlements" <<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>com.apple.security.cs.allow-jit</key>
    <true/>
</dict>
</plist>
XML
plutil -lint -- "$entitlements" >/dev/null
codesign --force --options runtime "$timestamp" --sign "$identity" --identifier desma --entitlements "$entitlements" "$1"
