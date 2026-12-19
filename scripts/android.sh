#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
SDK="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}"
export PATH="$JAVA_HOME/bin:$SDK/build-tools/36.0.0:$PATH"
jar="$SDK/platforms/android-36/android.jar"
mkdir -p build
tmp=$(mktemp -d "$PWD/build/android-XXXXXX")
mkdir -p "$tmp/classes" "$tmp/dex"
aapt2 compile --dir android/res -o "$tmp/res.zip"
aapt2 link -I "$jar" --manifest android/AndroidManifest.xml -A web -o "$tmp/app.apk" "$tmp/res.zip"
javac --release 11 -cp "$jar" -d "$tmp/classes" android/src/app/inviteall/mobile/*.java
d8 --min-api 30 --lib "$jar" --output "$tmp/dex" "$tmp"/classes/app/inviteall/mobile/*.class
(cd "$tmp/dex"; zip -q "$tmp/app.apk" classes.dex)
zipalign -f 4 "$tmp/app.apk" "$tmp/align.apk"
ks="${DEBUG_KEYSTORE:-$HOME/.android/debug.keystore}"
if [[ ! -f "$ks" ]]; then
 ks=build/debug.keystore
 if [[ ! -f "$ks" ]]; then keytool -genkeypair -keystore "$ks" -storepass android -keypass android -alias androiddebugkey -dname "CN=Android Debug" -keyalg RSA -validity 3650; fi
fi
apksigner sign --ks "$ks" --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --out build/InviteAll.apk "$tmp/align.apk"
apksigner verify --verbose build/InviteAll.apk
