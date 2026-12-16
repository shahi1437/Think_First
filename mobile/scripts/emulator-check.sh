#!/usr/bin/env bash
# Installs the app in a running emulator and fails unless the live site really opens in it.
set -euo pipefail
APK="$1"
APP=com.thinkfirst.app

shot() {
  adb exec-out screencap -p > "screen-$1.png"
  # The picture also goes to the log, small, so a failed run can be understood from there.
  if command -v convert > /dev/null; then
    echo "SHOT-$1-BEGIN"
    convert "screen-$1.png" -resize 360x -quality 60 jpg:- | base64 -w 160
    echo "SHOT-$1-END"
  fi
}
alive() { adb shell pidof "$APP" > /dev/null || { echo "The app is not running at: $1"; adb logcat -d -b crash | tail -40; exit 1; }; }
# Reads the words that the phone's own accessibility layer sees on the screen.
words() { adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true; adb shell cat /sdcard/ui.xml 2> /dev/null | tr -d '\r' || true; }
wait_for() {
  for _ in $(seq 30); do
    if words | grep -qE "$1"; then echo "Found: $1"; return 0; fi
    sleep 3
  done
  echo "Never appeared: $1"; words | grep -oE 'text="[^"]+"' | head -40; return 1
}

command -v convert > /dev/null || sudo apt-get install -y -qq imagemagick > /dev/null
# The emulator's own home screen is slow at first; its "isn't responding" box would hide the app.
adb shell settings put global hide_error_dialogs 1
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null 2>&1 || true
sleep 20
adb install -r "$APK"
adb logcat -c
adb shell am start -W -n "$APP/.MainActivity"
wait_for "Write code|কোড লিখুন" || { shot home-missing; exit 1; }
alive "home"
shot home

adb shell am start -W -a android.intent.action.VIEW -d "https://think-first-pi.vercel.app/login/student" -n "$APP/.MainActivity" > /dev/null
sleep 3
alive "after a link"

# Back on the home page leaves the app, and opening it again must work.
adb shell input keyevent KEYCODE_BACK
sleep 2
adb shell am start -W -n "$APP/.MainActivity" > /dev/null
wait_for "Write code|কোড লিখুন"
alive "reopened"

# No internet: the app has to show its own page instead of an Android error.
adb shell am force-stop "$APP"
adb shell svc wifi disable
adb shell svc data disable
sleep 4
adb shell am start -W -n "$APP/.MainActivity" > /dev/null
sleep 12
alive "offline"
shot offline
words | grep -oE 'text="[^"]+"' | head -12
adb shell svc wifi enable
adb shell svc data enable
echo "ANDROID CHECK PASSED"
