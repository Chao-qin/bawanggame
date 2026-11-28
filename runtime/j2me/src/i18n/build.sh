#!/bin/bash
# Adds the GBK/GB2312/GB18030 converters (natives in compat-i18n.js) to java/classes.jar.
set -e
cd "$(dirname "$0")"
JAR=../../java/classes.jar
CLS=$(mktemp -d)
javac -source 8 -target 8 -nowarn -encoding UTF-8 -bootclasspath "$JAR" -d "$CLS" $(find java -name '*.java')
TMP=$(mktemp -d)
cp "$JAR" "$TMP/classes.jar"
zip -qd "$TMP/classes.jar" 'com/sun/cldc/i18n/j2me/GB*' >/dev/null 2>&1 || true
(cd "$CLS" && zip -qr "$TMP/classes.jar" .)
cp "$TMP/classes.jar" "$JAR"
rm -rf "$CLS" "$TMP"
echo "OK: java/classes.jar"
