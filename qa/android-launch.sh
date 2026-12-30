#!/bin/bash
# Run against an isolated virtual device with a release APK already installed.
# Each sample stops the app process and preserves its data.
set -euo pipefail
serial=${1:?Supply the emulator serial}
output=${2:?Supply an empty output directory}
count=${3:-5}
app=app.inviteall.mobile
device() { adb -s "$serial" shell "$@"; }
[[ "$serial" == emulator-* && "$(device getprop ro.kernel.qemu)" == 1 ]]
mkdir -p "$output"
for ((run=0; run<=count; run++)); do
  base="$output/$run"
  [[ ! -e "$base.start" ]]
  device am force-stop "$app"
  sleep 1
  since=$(device date +%s.%3N)
  device am start -W -n "$app/.MainActivity" > "$base.start"
  grep -q 'Status: ok' "$base.start"
  grep -q 'LaunchState: COLD' "$base.start"
  sleep 7
  device logcat -d -T "$since" -s ActivityTaskManager | grep -F "Fully drawn $app/" | tail -1 > "$base.drawn"
  device dumpsys gfxinfo "$app" framestats > "$base.frames"
  echo "Run $run (zero is warm-up)"
  cat "$base.drawn"
  grep 'TotalTime:' "$base.start"
  grep -m4 -E '^(Total frames rendered:|Janky frames:|50th percentile:|90th percentile:)' "$base.frames"
done
