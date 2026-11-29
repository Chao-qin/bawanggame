#!/bin/bash
set -e
cd "$(dirname "$0")"
JAR=../../java/classes.jar
CLS=$(mktemp -d)
javac -source 8 -target 8 -nowarn -Xlint:-options -encoding UTF-8 -bootclasspath "$JAR" -d "$CLS" $(find java -name '*.java')
TMP=$(mktemp -d)
cp "$JAR" "$TMP/classes.jar"
zip -qd "$TMP/classes.jar" com/samsung/util/Vibration.class com/siemens/mp/game/Vibrator.class com/motorola/multimedia/Vibrator.class >/dev/null 2>&1 || true
(cd "$CLS" && zip -qr "$TMP/classes.jar" .)
cp "$TMP/classes.jar" "$JAR"
rm -rf "$CLS" "$TMP"
echo "OK: java/classes.jar (vibra)"
