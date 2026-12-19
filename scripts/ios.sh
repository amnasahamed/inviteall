#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
xcodebuild -project ios/InviteAll.xcodeproj -scheme InviteAll -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath "$PWD/build/ios" build
