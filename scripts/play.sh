#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
sdk="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}"
export PATH="$JAVA_HOME/bin:$sdk/build-tools/36.0.0:$PATH"
tool="${BUNDLETOOL:-$PWD/../work/play/bundletool.jar}"
key="$HOME/.android/inviteall-upload"
mkdir -p "$key" build
chmod 700 "$key"
# Ship activation off or live. A test key would accept codes from unpaid test orders.
grep -Eq '^const activation = (null|\{"mode":"live",.*\});$' web/activation.js || { echo "Run node website/key.cjs --live (or without flags) first." >&2; exit 1; }
if [[ ! -e "$key/upload.p12" && ! -e "$key/password" ]]; then
 openssl rand -hex 32 > "$key/password"
 keytool -genkeypair -storetype PKCS12 -keystore "$key/upload.p12" -storepass:file "$key/password" -alias inviteall -dname 'CN=InviteAll Upload' -keyalg RSA -keysize 3072 -validity 10000
fi
tmp=$(mktemp -d "$PWD/build/play-XXXXXX")
mkdir -p "$tmp/classes" "$tmp/base/dex" "$tmp/base/manifest"
jar="$sdk/platforms/android-36/android.jar"
aapt2 compile --dir android/res -o "$tmp/res.zip"
aapt2 link -I "$jar" --proto-format --manifest android/AndroidManifest.xml -A web -o "$tmp/app.apk" "$tmp/res.zip"
unzip -q "$tmp/app.apk" -d "$tmp/base"
mv "$tmp/base/AndroidManifest.xml" "$tmp/base/manifest/"
javac --release 11 -cp "$jar" -d "$tmp/classes" android/src/app/inviteall/mobile/*.java
d8 --min-api 30 --lib "$jar" --output "$tmp/base/dex" "$tmp"/classes/app/inviteall/mobile/*.class
(cd "$tmp/base"; zip -qr "$tmp/base.zip" .)
java -jar "$tool" build-bundle --modules="$tmp/base.zip" --output="$tmp/InviteAll.aab"
jarsigner -keystore "$key/upload.p12" -storepass:file "$key/password" "$tmp/InviteAll.aab" inviteall
jarsigner -verify "$tmp/InviteAll.aab"
java -jar "$tool" validate --bundle="$tmp/InviteAll.aab"
java -jar "$tool" build-apks --bundle="$tmp/InviteAll.aab" --output="$tmp/test.apks" --mode=universal --ks="$key/upload.p12" --ks-pass="file:$key/password" --ks-key-alias=inviteall
unzip -p "$tmp/test.apks" universal.apk > build/Play-test.apk
apksigner verify build/Play-test.apk
cp "$tmp/InviteAll.aab" build/InviteAll.aab
