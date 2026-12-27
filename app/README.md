# Desma.app

Build from the checkout root on Apple silicon with macOS 15+, Blood 0.0.19 and Node. Keep at least 2 GiB free and run one Blood build at a time.

```sh
scripts/make-app.sh
open "target/release/Desma.app"
```

The bundle is signed ad hoc for local use by default. Set `DESMA_SIGN_ID` when signing with an existing Developer ID, or pass `--no-sign` to inspect an unsigned bundle. If this checkout has no package cache, copy the configured checkout's `.blood/pkgs` here and run `BLOOD_JOBS=2 ~/.blood/default/blood pkg fetch --offline`.

Build and run against the checkout's server and assets with a private state folder.

```sh
mkdir -p target
BLOOD_JOBS=2 ~/.blood/default/blood build server.main -o target/desma
node scripts/host-js.mjs > target/host.js
BLOOD_JOBS=2 ~/.blood/default/blood build app.main -o target/desma-app
DESMA_STATE="$(mktemp -d "$PWD/target/desma-dev.XXXXXX")" DESMA_DEV=1 ./target/desma-app
```

The app runs `desma ensure` itself. Set `DESMA_PATH` to an absolute path if your development executable lives elsewhere. `DESMA_DEV=1` enables the WebKit inspector.

## Desktop checks still open

To test without touching the installed app, copy the bundle, change its bundle ID and name, sign it again, and open it with its own `DESMA_STATE`. WebKit keeps cookies per bundle ID, so two copies with the same ID sign each other out.

- Launch from Finder, full screen, and header drag with a real mouse.
- Shortcuts typed on the keyboard, in the editor and in text fields. A shortcut the page handles should run once.
- Links to other sites, Show in Finder, Finder drops, and the alert, confirm and prompt sheets.
- Replacing an existing file from the save sheet.
