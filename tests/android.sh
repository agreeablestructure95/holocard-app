#!/usr/bin/env bash
# Installs the APK on an emulator, opens a card from a link, and fails if the
# app crashes, logs a script error or doesn't show the card.
set -euo pipefail
app=io.github.agreeablestructure95.holocard
mkdir -p shots
shot() { adb exec-out screencap -p > "shots/$1.png"; }
sees() { # is this text on the screen?
  for _ in $(seq 1 12); do
    adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
    if adb shell cat /sdcard/ui.xml | tee shots/ui.xml | grep -qF "$1"; then echo "ok: $1"; return; fi
    sleep 3
  done
  echo "missing: $1"; shot missing; adb logcat -d | grep -E "Capacitor|chromium|AndroidRuntime" | tail -60; exit 1
}
tap() { # the middle of the first thing with exactly this text
  local at
  at=$(python3 - "$1" <<'PY'
import re, sys
for node in re.findall(r"<node [^>]*>", open("shots/ui.xml", encoding="utf8").read()):
    if f'text="{sys.argv[1]}"' in node or f'content-desc="{sys.argv[1]}"' in node:
        a, b, c, d = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups())
        print((a + c) // 2, (b + d) // 2)
        break
PY
)
  adb shell input tap $at
}
# a slow emulator can put "Pixel Launcher isn't responding" over the app; our own
# freezes and crashes are still caught in the log at the end
adb shell settings put global hide_error_dialogs 1
adb install HoloCard.apk
adb logcat -c
adb shell am start -W -n $app/.MainActivity
sees "Hand it out"; sleep 4; shot 1-make

link=$(node --experimental-strip-types --input-type=module -e '
  import { shareLink } from "./src/card/codec.ts"; import { SAMPLE } from "./src/card/types.ts";
  process.stdout.write(shareLink({ ...SAMPLE, name: "Asha Menon" }));')
adb shell "am start -W -a android.intent.action.VIEW -d '$link' $app"
sees "Asha Menon"; sees "Save contact"; sleep 4; shot 2-card

adb shell input keyevent KEYCODE_BACK
sees "Hand it out"; shot 3-back

# a demo card kept on the live server
adb shell "am start -W -a android.intent.action.VIEW -d 'https://agreeablestructure95.github.io/holocard-app/#009223428924475970720636685080711876685133' $app"
sees "Leela Rao"; sees "Live card"; sleep 3; shot 4-live
adb shell input keyevent KEYCODE_BACK
sees "Hand it out"

adb shell pm grant $app android.permission.CAMERA
tap "Scan"
sees "Point the camera"; sleep 3; shot 5-scan

adb logcat -d > shots/log.txt
adb shell dumpsys window displays | grep -iE "mode|refresh" | head -5 || true
if grep -E "FATAL EXCEPTION|ANR in $app|Capacitor/Console: .*(Error|Uncaught)" shots/log.txt; then exit 1; fi
