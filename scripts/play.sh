#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
sdk="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}"
export PATH="$JAVA_HOME/bin:$sdk/build-tools/36.0.0:$PATH"
tool="${BUNDLETOOL:-$PWD/../work/play/bundletool.jar}"
key="$HOME/.android/inviteall-upload"
mkdir -p build
# Ship activation off or live. A test key would accept codes from unpaid test orders.
grep -Eq '^const activation = (null|\{"mode":"live",.*\});$' web/activation.js || { echo "Run node website/key.cjs --live (or without flags) first." >&2; exit 1; }
# Existing Play listing. Never silently replace the registered upload identity.
if [[ ! -s "$key/upload.p12" || ! -s "$key/password" ]]; then
  echo "Restore the registered InviteAll Play upload key and password before signing." >&2
  exit 1
fi
[[ -f "$tool" ]] || { echo "Set BUNDLETOOL to the bundletool-all jar." >&2; exit 1; }
tmp=$(mktemp -d "$PWD/build/play-XXXXXX")
trap 'rm -rf "$tmp"' EXIT
ANDROID_HOME="$sdk" "${GRADLE:-android/gradlew}" -p android bundleRelease
cp build/gradle/outputs/bundle/release/InviteAll-release.aab "$tmp/InviteAll.aab"
jarsigner -keystore "$key/upload.p12" -storepass:file "$key/password" "$tmp/InviteAll.aab" inviteall
jarsigner -verify "$tmp/InviteAll.aab"
java -jar "$tool" validate --bundle="$tmp/InviteAll.aab"
java -jar "$tool" build-apks --bundle="$tmp/InviteAll.aab" --output="$tmp/test.apks" --mode=universal --ks="$key/upload.p12" --ks-pass="file:$key/password" --ks-key-alias=inviteall
unzip -p "$tmp/test.apks" universal.apk > build/Play-test.apk
apksigner verify build/Play-test.apk
cp "$tmp/InviteAll.aab" build/InviteAll.aab
