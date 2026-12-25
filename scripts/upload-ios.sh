#!/bin/bash
set -e
cd "$(dirname "$0")/.."
# Ship activation off or live. A test key would accept codes from unpaid test orders.
grep -Eq '^const activation = (null|\{"mode":"live",.*\});$' web/activation.js || { echo "Run node website/key.cjs --live (or without flags) first." >&2; exit 1; }
d=build
mkdir -p "$d"
xcodebuild -project ios/InviteAll.xcodeproj -scheme InviteAll -configuration Release -destination 'generic/platform=iOS' -allowProvisioningUpdates -derivedDataPath "$PWD/build/personal" -archivePath "$PWD/build/InviteAll-1.xcarchive" archive > "$d/release.log" 2>&1
xcodebuild -exportArchive -archivePath "$PWD/build/InviteAll-1.xcarchive" -exportOptionsPlist "scripts/upload.plist" -exportPath "$PWD/build/iOSExport" -allowProvisioningUpdates > "$d/upload.log" 2>&1
