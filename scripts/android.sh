#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}"
"${GRADLE:-android/gradlew}" -p android assembleDebug
cp build/gradle/outputs/apk/debug/InviteAll-debug.apk build/InviteAll.apk
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose build/InviteAll.apk
