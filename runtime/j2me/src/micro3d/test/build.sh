#!/bin/bash
# Builds the M3DTest MIDlet: build.sh <output.jar>
set -e
cd "$(dirname "$0")"
OUT=$(realpath -m "$1")
CLS=$(mktemp -d)
javac -source 8 -target 8 -nowarn -encoding UTF-8 -bootclasspath ../../../java/classes.jar -d "$CLS" M3DTest.java 2>&1 | grep -v "^warning: \[options\]\|^1 warning" || true
test -f "$CLS/M3DTest.class"
cat > "$CLS/MANIFEST.MF" <<EOF
MIDlet-1: M3DTest, , M3DTest
MIDlet-Name: M3DTest
MIDlet-Vendor: test
MIDlet-Version: 1.0
MicroEdition-Configuration: CLDC-1.1
MicroEdition-Profile: MIDP-2.0
EOF
(cd "$CLS" && jar cfm "$OUT" MANIFEST.MF $(find . -name '*.class'))
rm -rf "$CLS"
echo "OK: $OUT"
