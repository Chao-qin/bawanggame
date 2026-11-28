#!/bin/bash
set -e
cd "$(dirname "$0")"
JAR=../../java/classes.jar
CLS=$(mktemp -d)
javac -source 8 -target 8 -nowarn -encoding UTF-8 -bootclasspath "$JAR" -d "$CLS" $(find android com java ru -name '*.java') 2>&1 | grep -v "^warning: \[options\]\|^1 warning" || true
test -f "$CLS/ru/woesss/j2me/micro3d/Render.class"
TMP=$(mktemp -d)
cp "$JAR" "$TMP/classes.jar"
zip -qd "$TMP/classes.jar" 'com/mascotcapsule/micro3d/*' 'ru/woesss/j2me/micro3d/*' 'android/*' 'java/nio/*' >/dev/null 2>&1 || true
(cd "$CLS" && zip -qr "$TMP/classes.jar" .)
cp "$TMP/classes.jar" "$JAR"
rm -rf "$CLS" "$TMP"
echo "OK: java/classes.jar"
