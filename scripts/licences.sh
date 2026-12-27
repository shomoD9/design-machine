#!/bin/sh
# Puts the licence texts that travel with the app into a folder: "licences.sh FOLDER BLOOD". make-app.sh and make-plugin.sh call it
# with the folder Licences of their package and the Blood program that built it, because Blood's own code is compiled into both
# programs and its notices have to be those of that very version.
set -eu
cd "$(dirname "$0")/.."

[ $# -eq 2 ] || { printf '%s\n' 'usage: licences.sh FOLDER BLOOD' >&2; exit 2; }
folder=$1
# ~/.blood/default is a link to the version in use. The texts lie beside the real program.
blood=$(dirname "$(realpath "$(command -v "$2")")")
mkdir -p "$folder"
cp LICENSE THIRD-PARTY.md web/fonts/DepartureMono-OFL.txt web/fonts/instrument-sans-OFL.txt "$folder/"
cp "$blood/LICENSE" "$folder/Blood-LICENSE"
cp "$blood/THIRD-PARTY-NOTICES.md" "$folder/Blood-THIRD-PARTY-NOTICES.md"
cp "$blood/UNICODE-LICENSE.txt" "$folder/UNICODE-LICENSE.txt"
chmod 644 "$folder"/*
