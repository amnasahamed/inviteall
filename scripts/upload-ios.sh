#!/bin/bash
set -e
cd "$(dirname "$0")/.."
d=build
mkdir -p "$d"
xcodebuild -project ios/InviteAll.xcodeproj -scheme InviteAll -configuration Release -destination 'generic/platform=iOS' -allowProvisioningUpdates -derivedDataPath "$PWD/build/personal" -archivePath "$PWD/build/InviteAll-1.xcarchive" archive > "$d/release.log" 2>&1
xcodebuild -exportArchive -archivePath "$PWD/build/InviteAll-1.xcarchive" -exportOptionsPlist "scripts/upload.plist" -exportPath "$PWD/build/iOSExport" -allowProvisioningUpdates > "$d/upload.log" 2>&1
