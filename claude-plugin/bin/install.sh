#!/bin/sh
# Installs Desma, or updates it.
#
#   curl -fsSL https://raw.githubusercontent.com/shomoD9/desma-releases/main/install.sh | sh
#
# "desma get" of the Claude Code plugin runs this same file. It downloads the newest release and checks that the app in it is signed by
# its maker, notarized by Apple and able to open on this Mac. The app goes where it already is, else into /Applications when writable,
# else into ~/Applications. A different item at the chosen path stops the installer before the download. It asks for no password,
# and changes no shell file and no setting of another program.
#
# For tests, DESMA_URL and DESMA_TEAM replace the address of the zip and the team that signs. DESMA_TEST=1 takes only a file:// address. It
# leaves out Apple's notary check and nothing else. The team of an ad hoc signature is "not set", as codesign calls it. In a test
# DESMA_APPLICATIONS stands in for /Applications, and programs on PATH stand in for those of macOS.
set -eu

name='Desma'
id=dev.shomo.desma
url=${DESMA_URL:-https://github.com/shomoD9/desma-releases/releases/latest/download/Desma.zip}
team=${DESMA_TEAM:-HAXSBB4A44}
shared=/Applications
test=

# What the last step has to undo or clear away. See tidy.
app=
previous=
work=
stage=
reopen=

say() { printf '%s\n' "$*"; }
fail() { printf '%s\n' "$*" >&2; exit 1; }
there() { [ -e "$1" ] || [ -L "$1" ]; }

# One value of a bundle's Info.plist, or nothing. plutil writes its complaint where the value would be.
value() { found=$(plutil -extract "$2" raw -o - "$1/Contents/Info.plist" 2>/dev/null) && printf '%s' "$found" || true; }
is_ours() { [ ! -L "$1" ] && [ "$(value "$1" CFBundleIdentifier)" = "$id" ]; }
version_of() { value "$1" CFBundleShortVersionString; }

# Whether version $1 is higher than version $2, number by number.
higher() {
    awk -v a="$1" -v b="$2" 'BEGIN {
        split(a, x, "."); split(b, y, ".")
        for (i = 1; i <= 3; i++) if (x[i] + 0 != y[i] + 0) exit !(x[i] + 0 > y[i] + 0)
        exit 1
    }'
}

# Runs at every end, also after Ctrl-C. When the place of the app is empty, what was there goes back.
tidy() {
    result=$?
    trap - EXIT
    trap '' HUP INT TERM
    if [ -n "$previous" ] && there "$previous" && ! there "$app"; then
        if mv "$previous" "$app"; then
            say "The app that was there is back at $app" >&2
        else
            # It may lie in the folder that is cleared below, so leave everything as it is.
            say "The app that was there is now at $previous" >&2
            stage=
        fi
    fi
    # Somebody was working in the app when this began.
    if [ "$result" -ne 0 ] && [ -n "$reopen" ] && there "$app"; then open "$app" || true; fi
    if [ -n "$stage" ]; then rm -rf "$stage" || true; fi
    if [ -n "$work" ]; then rm -rf "$work" || true; fi
    exit "$result"
}

# Sets folder to where the app goes, and other to a second copy of it that stays as it is.
choose() {
    folder=
    other=
    own="$HOME/Applications"
    if is_ours "$own/$name.app"; then folder=$own; fi
    if is_ours "$shared/$name.app"; then
        if [ -z "$folder" ]; then
            folder=$shared
        elif higher "$(version_of "$shared/$name.app")" "$(version_of "$own/$name.app")"; then
            folder=$shared
            other="$own/$name.app"
        else
            other="$shared/$name.app"
        fi
    fi
    if [ -z "$folder" ]; then
        if [ -d "$shared" ] && [ -w "$shared" ]; then folder=$shared; else folder=$own; fi
    fi
    app="$folder/$name.app"
    check_destination
    # Say so before the download. ~/Applications is made later, when the app has passed its checks.
    writable=$folder
    [ -d "$folder" ] || writable=$(dirname "$folder")
    [ -d "$writable" ] && [ -w "$writable" ] || fail "$name cannot go into $folder, because this account may not write there. Nothing was changed."
}

# Refuse any other item at the chosen path, including a symlink. Check again after the download.
check_destination() {
    if there "$app" && ! is_ours "$app"; then
        fail "Something else is at $app. Nothing was changed."
    fi
}

# The app is about 7 MB, and is on the disk three times for a moment.
room() {
    df -kP "$1" | awk 'NR == 2 && $4 ~ /^[0-9]+$/ && $4 < 102400 { exit 1 }' ||
        fail "$name needs 100 MB of free space to install, and this Mac has less. Nothing was changed."
}

download() {
    if [ -n "$test" ]; then only='=file'; else only='=https'; fi
    if [ -t 2 ]; then show=--progress-bar; else show=--silent; fi
    say "Downloading $name..."
    curl --fail --location --show-error "$show" --proto "$only" --proto-redir "$only" --connect-timeout 20 --retry 2 \
        --output "$work/app.zip" "$url" ||
        fail "$name could not be downloaded. Check the connection and run this again. Nothing was changed."
    # A proxy or a sign-in page answers with a page of its own, and a line that broke off leaves half a file.
    ditto -x -k "$work/app.zip" "$work/new" 2>/dev/null && [ -d "$work/new/$name.app" ] && [ ! -L "$work/new/$name.app" ] ||
        fail "What came back is not $name. The download broke off, or a proxy answered in its place. Nothing was changed."
}

# Whether the seal of bundle $1 is whole and of our team. A name in a signature proves nothing, so the certificate has to come from
# Apple, for software that is given out, to this team.
sealed() {
    if [ -n "$test" ] && [ "$team" = 'not set' ]; then
        codesign --verify --deep --strict "$1" 2>/dev/null && codesign -d -vv "$1" 2>&1 | grep -qx 'TeamIdentifier=not set'
    else
        codesign --verify --deep --strict -R "=anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = \"$team\"" "$1" 2>/dev/null
    fi
}

# Everything about the downloaded app that could make it the wrong one, before anything on this Mac is touched.
check() {
    sealed "$1" || fail "The downloaded app is not signed by its maker (team $team). Nothing was changed."
    if [ -n "$test" ]; then
        printf '%s\n' '*** TEST: Apple was not asked whether this app is notarized. Never install a real copy like this. ***' >&2
    else
        spctl --assess --type execute "$1" 2>/dev/null || fail 'Apple has not notarized the downloaded app. Nothing was changed.'
    fi
    is_ours "$1" || fail "The downloaded app is another one ($(value "$1" CFBundleIdentifier)). Nothing was changed."
    system=$(sw_vers -productVersion)
    needs=$(value "$1" LSMinimumSystemVersion)
    if higher "$needs" "$system"; then fail "$name needs macOS $needs or later, and this is macOS $system. Nothing was changed."; fi
    # A shell that runs under Rosetta names the wrong chip.
    chip=$(uname -m)
    if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ]; then chip=arm64; fi
    case $(file -b "$1/Contents/MacOS/$(value "$1" CFBundleExecutable)") in
        *"$chip"*) ;;
        *) fail "$name does not run on the chip of this Mac ($chip). It needs Apple silicon. Nothing was changed." ;;
    esac
}

# The processes that run the program $1. lsof goes by the file itself, so a program of the same name in another place plays no part,
# and txt leaves out those that only read it.
running() { if [ -f "$1" ]; then lsof -a -d txt -t -- "$1" 2>/dev/null || true; fi; }

# An app is asked as by Quit in its menu, so that it can finish. That goes to this one process, and needs no permission to control
# other apps. Anything else gets the signal to end.
ask_to_quit() {
    asked=$(osascript -l JavaScript -e 'ObjC.import("AppKit");
        function run(argv) {
            const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(argv[0]));
            return app.isNil() ? "none" : String(app.terminate);
        }' "$1" 2>/dev/null) || asked=none
    [ "$asked" = true ] || kill "$1" 2>/dev/null || true
}

# Wait up to ten seconds until nothing runs the program $1.
ended() {
    limit=$(($(date +%s) + 10))
    while [ -n "$(running "$1")" ]; do
        [ "$(date +%s)" -lt "$limit" ] || return 1
        sleep 0.2
    done
}

quit() {
    program="$app/Contents/MacOS/$(value "$app" CFBundleExecutable)"
    pids=$(running "$program")
    [ -n "$pids" ] || return 0
    say "Quitting $name..."
    for pid in $pids; do ask_to_quit "$pid"; done
    ended "$program" || fail "$name is still open. Quit it, then run this again. The app was not changed."
    # Reopen the updated app, or the restored copy if placement fails.
    reopen=1
}

# The server of the replaced app would go on answering with the old version. It saves every design before it ends.
stop_server() {
    program="$1/Contents/MacOS/desma"
    servers=
    for pid in $(running "$program"); do
        case "$(ps -o args= -p "$pid" 2>/dev/null) " in *'desma serve '*) servers="$servers $pid"; kill "$pid" 2>/dev/null || true ;; esac
    done
    limit=$(($(date +%s) + 10))
    for pid in $servers; do
        while kill -0 "$pid" 2>/dev/null && [ "$(date +%s)" -lt "$limit" ]; do sleep 0.1; done
    done
}

# Put the checked app in place with two renames, so that there is no moment with half an app.
place() {
    mkdir -p "$folder"
    stage=$(mktemp -d "$folder/.desma.XXXXXX") || fail "$name cannot go into $folder, because this account may not write there. Nothing was changed."
    # A copy that broke off for want of space has no whole seal.
    ditto "$work/new/$name.app" "$stage/$name.app" && sealed "$stage/$name.app" ||
        fail "$name could not be copied into $folder. Nothing was changed."
    check_destination
    if there "$app"; then
        quit
        previous="$stage/previous.app"
        mv "$app" "$previous" ||
            fail "macOS did not let this program move $app. Allow it in System Settings, Privacy & Security, App Management, then run this again. The app was not changed."
    fi
    mv "$stage/$name.app" "$app" || fail "$name could not be put into $folder."
    if [ -n "$previous" ]; then stop_server "$previous"; fi
}

main() {
    [ "$(uname -s)" = Darwin ] || fail "$name is a Mac app, and this is not a Mac."
    [ -n "${HOME:-}" ] || fail 'HOME is not set, so there is no folder to look in.'
    if [ "${DESMA_TEST:-}" = 1 ]; then
        case $url in file://*) ;; *) fail 'DESMA_TEST=1 needs a file:// address in DESMA_URL.' ;; esac
        test=1
        shared=${DESMA_APPLICATIONS:-$shared}
    else
        # The checks are worth nothing with somebody else's codesign.
        PATH=/usr/bin:/bin:/usr/sbin:/sbin
        export PATH
    fi
    # One at a time. The lock is on the home folder itself, so there is no file to clean up, and macOS frees it when a run is killed.
    # Only 75 means that it is taken. A macOS whose lockf cannot do this goes on without.
    exec 9<"$HOME"
    lockf -s -t 0 9 2>/dev/null || [ $? -ne 75 ] || fail "$name is being installed by another run. Wait until that one has ended."
    trap tidy EXIT
    trap 'exit 1' HUP INT TERM

    choose
    work=$(mktemp -d "${TMPDIR:-/tmp}/desma.XXXXXX")
    room "$work"
    room "$writable"
    download
    check "$work/new/$name.app"
    version=$(version_of "$work/new/$name.app")
    if is_ours "$app" && higher "$(version_of "$app")" "$version"; then
        say "The app on this Mac is newer than the release $version, so it stays as it is."
        version=$(version_of "$app")
    else
        place
    fi
    if [ -n "$other" ]; then say "There is another copy, version $(version_of "$other"), at $other. It was not changed."; fi
    if [ -n "$reopen" ]; then open "$app" || true; fi
    say "$name $version is at $app"
    say 'To connect an agent, open the app and press Connect an agent, or Agents, at the top.'
}

# The last line, so that a script that arrives in part does nothing. No program in it may read the rest of the script as its input.
main </dev/null
