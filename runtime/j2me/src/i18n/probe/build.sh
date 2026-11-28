#!/bin/bash
# Builds the I18nProbe test MIDlet (not shipped). Usage: build.sh [out.jar], default games/jar/I18nProbe.jar.
set -e
cd "$(dirname "$0")"
JAR=../../../java/classes.jar
OUT=${1:-../../../../../games/jar/I18nProbe.jar}
CLS=$(mktemp -d)
javac -source 8 -target 8 -nowarn -encoding UTF-8 -bootclasspath "$JAR" -d "$CLS" *.java
printf 'Manifest-Version: 1.0\nMIDlet-1: I18nProbe,,I18nProbe\nMIDlet-Name: I18nProbe\nMIDlet-Vendor: test\nMIDlet-Version: 1.0\nMicroEdition-Configuration: CLDC-1.1\nMicroEdition-Profile: MIDP-2.0\n' > "$CLS/MANIFEST.MF"
rm -f "$OUT"
(cd "$CLS" && jar cfm "$OLDPWD/$OUT.tmp" MANIFEST.MF *.class) && mv "$OUT.tmp" "$OUT"
rm -rf "$CLS"
echo "OK: $OUT"
