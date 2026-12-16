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
alive() {
  for _ in 1 2 3; do
    adb shell pidof "$APP" > /dev/null && return 0
    sleep 2
  done
  echo "The app is not running at: $1"
  adb logcat -d -b crash | tail -40
  adb logcat -d -b events | grep "$APP" | tail -20
  adb logcat -d | grep -E "lowmemorykiller|lmkd|Killing|Force (stopping|removing)|libc.*Fatal" | tail -15
  exit 1
}
# Reads the words that the phone's own accessibility layer sees on the screen.
words() { adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true; adb shell cat /sdcard/ui.xml 2> /dev/null | tr -d '\r' || true; }
wait_for() {
  for _ in $(seq 30); do
    if words | grep -qE "$1"; then echo "Found: $1"; return 0; fi
    # A dead app is a failure. A living app behind the emulator's own home screen is not.
    alive "waiting for $1"
    if ! adb shell dumpsys activity activities | grep -E "(top|m)ResumedActivity" | grep -q "$APP"; then
      echo "Another screen was in front: $(adb shell dumpsys activity activities | grep -m1 -E "(top|m)ResumedActivity" | tr -d '\r')"
      adb logcat -d -b events | grep -E "$APP" | tail -12
      adb shell am start -W -n "$APP/.MainActivity" > /dev/null
    fi
    sleep 3
  done
  echo "Never appeared: $1"; words | grep -oE 'text="[^"]+"' || true; return 1
}

command -v convert > /dev/null || sudo apt-get install -y -qq imagemagick > /dev/null
# The emulator's own home screen is slow at first; its "isn't responding" box would hide the app.
adb shell settings put global hide_error_dialogs 1
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null 2>&1 || true
sleep 20
adb install -r "$APK"
adb logcat -c
adb shell am start -W -n "$APP/.MainActivity"
wait_for "Choose your login portal|কোথায় ঢুকবে" || { shot home-missing; exit 1; }
alive "home"
shot home

# A signed build does not let anyone look inside its page, so these steps are for test builds.
if [ "${SIGNED_BUILD:-}" != "1" ]; then
page() {
  adb forward tcp:9222 "localabstract:webview_devtools_remote_$(adb shell pidof "$APP" | tr -d '\r')" > /dev/null
  node mobile/scripts/webview-eval.mjs "$1"
}
echo "BRIDGE $(page '(async()=>({native:Capacitor.isNativePlatform(),plugins:Object.keys(Capacitor.Plugins),bar:await Capacitor.Plugins.StatusBar?.getInfo().catch(String),dark:document.documentElement.classList.contains("dark")}))()')"

# The page must have come alive: without this, buttons and the sign-in form do nothing.
for _ in $(seq 20); do
  LIVE="$(page 'Object.keys(document.querySelector("main form")||{}).some((key)=>key.startsWith("__react"))')"
  [ "$LIVE" = "true" ] && break
  sleep 2
done
echo "LIVE $LIVE"
echo "WEBVIEW $(page 'navigator.userAgent')"
echo "COLOUR $(page '(async()=>{const bar=Capacitor.Plugins.StatusBar;const before=await bar.getInfo();await bar.setBackgroundColor({color:"#123456"}).catch(String);const after=await bar.getInfo();return [before.color,after.color,typeof Capacitor.isNativePlatform,Capacitor.getPlatform()]})()')"
[ "$LIVE" = "true" ] || { adb logcat -d | grep -i "chromium\|Console" | tail -30; exit 1; }

# A link inside the app, then the phone's Back button.
tap() { # A real touch: Android ignores Back for pages that no touch has opened.
  local box
  box="$(words | grep -oE "text=\"($1)\"[^>]*bounds=\"[^\"]+\"" | head -1 | grep -oE '[0-9]+,[0-9]+' | tr ',\n' '  ')"
  [ -n "$box" ] || { echo "Nothing to tap: $1"; return 1; }
  read -r x1 y1 x2 y2 <<< "$box"
  adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
}
page 'document.querySelector("main a[href=\"/register\"]").scrollIntoView({block:"center"})' > /dev/null
sleep 2
tap "Create Student Account|ছাত্র অ্যাকাউন্ট খোলো"
wait_for "Full name|পুরো নাম"
alive "register page"
shot register
adb shell input keyevent KEYCODE_BACK
wait_for "Choose your login portal|কোথায় ঢুকবে"
alive "after Back"
echo "PAGE $(page 'location.pathname')"
fi

# No internet: the app has to show its own page instead of an Android error.
adb shell am force-stop "$APP"
adb shell svc wifi disable
adb shell svc data disable
sleep 4
adb shell am start -W -n "$APP/.MainActivity" > /dev/null
wait_for "Offline|অফলাইন" || { shot offline-missing; exit 1; }
alive "offline"
shot offline
adb shell svc wifi enable
adb shell svc data enable
echo "ANDROID CHECK PASSED"
