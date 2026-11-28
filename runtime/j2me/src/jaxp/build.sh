#!/bin/bash
# Adds the JSR-172 SAX subset (javax.xml.parsers, org.xml.sax, com.sun.j2me.jaxp) to java/classes.jar.
set -e
cd "$(dirname "$0")"
JAR=../../java/classes.jar
CLS=$(mktemp -d)
javac -source 8 -target 8 -nowarn -encoding UTF-8 -bootclasspath "$JAR" -d "$CLS" $(find java -name '*.java')
TMP=$(mktemp -d)
cp "$JAR" "$TMP/classes.jar"
zip -qd "$TMP/classes.jar" 'javax/xml/parsers/*' 'org/xml/sax/*' 'com/sun/j2me/jaxp/*' >/dev/null 2>&1 || true
(cd "$CLS" && zip -qr "$TMP/classes.jar" .)
cp "$TMP/classes.jar" "$JAR"
rm -rf "$CLS" "$TMP"
echo "OK: java/classes.jar"
