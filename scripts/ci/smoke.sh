#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
#
# Runs the release APK on an Android emulator in CI and tries what can't be tested off a phone:
# the app starts (with no internet permission), the look-up popup from a text selection, and
# Circle to look up: the bubble, the frozen screen, a circle drawn around a word, the popup with
# what was circled, Add; then holding the volume button; then practice in notifications: a
# text-style message answered in the notification, an answer typed into one, and the replies
# back in the app; and that the home-screen widget is offered. It reports what it saw: notes on the
# run's page, and in the run's log La Langua's own log, Android's crash log and screenshots
# (base64 JPEGs between "=====SHOT name=====" and "=====END=====").
# It never fails the run: an emulator isn't a phone, so it informs, it doesn't block a release.
#   bash scripts/ci/smoke.sh path/to/app.apk

set +e
APK="$1"
PKG=org.lalangua.app
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${RUNNER_TEMP:-/tmp}/smoke"
rm -rf "$OUT" && mkdir -p "$OUT"
: > "$OUT/shots.txt"

note() { echo "::notice title=Emulator::$*"; echo "NOTE: $*"; }
warn() { echo "::warning title=Emulator::$*"; echo "WARN: $*"; }
shot() {
  adb exec-out screencap -p > "$OUT/$1.png" 2>/dev/null && echo "$1" >> "$OUT/shots.txt"
}
dump() {
  rm -f "$OUT/ui.xml"
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  adb pull /sdcard/ui.xml "$OUT/ui.xml" > /dev/null 2>&1
}
texts() { python3 "$HERE/ui.py" texts "$OUT/ui.xml" | head -40 | tr '\n' '|'; }
applog() { adb shell cat /data/data/$PKG/files/log.tsv 2> /dev/null | cut -f3-; }
tap_text() {  # regex: taps the first node whose text matches; returns 1 if none
  dump
  local hit
  hit=$(python3 "$HERE/ui.py" find "$OUT/ui.xml" "$1") || return 1
  read -r l t r b _ <<< "$hit"
  adb shell input tap $(((l + r) / 2)) $(((t + b) / 2))
}

echo "::group::Setting up the emulator"
adb root > /dev/null 2>&1
sleep 3
adb wait-for-device
adb install -r -g "$APK" || { warn "The APK didn't install"; exit 0; }
sleep 8
# an emulator just booted may show "isn't responding" for its launcher: close such dialogs
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null 2>&1
echo "::endgroup::"

if adb shell dumpsys package $PKG | grep -q "android.permission.INTERNET"; then
  warn "The installed app lists the INTERNET permission"
else
  note "Installed: no INTERNET permission"
fi

# ---- 1. the app starts -----------------------------------------------------------------------
adb logcat -c
adb shell am start -W -n $PKG/.MainActivity
sleep 25
shot 1-app
dump
if adb shell pidof $PKG > /dev/null; then
  note "The app runs. On screen: $(texts | cut -c1-300)"
else
  warn "The app isn't running after starting it"
fi

# ---- 2. the popup from a text selection ---------------------------------------------------------
adb shell am start -W -a android.intent.action.PROCESS_TEXT -t text/plain --es android.intent.extra.PROCESS_TEXT pague -n $PKG/.PopupActivity
sleep 10
shot 2-popup-selected
dump
note "Popup for the selection 'pague': box '$(python3 "$HERE/ui.py" edit "$OUT/ui.xml")'; on screen: $(texts | cut -c1-300)"
adb shell input keyevent KEYCODE_BACK
sleep 2

# ---- 3. Circle to look up: bubble, circle, popup, Add ------------------------------------------
adb shell settings put secure enabled_accessibility_services $PKG/$PKG.CaptureService
adb shell settings put secure accessibility_enabled 1
sleep 5
adb shell input keyevent KEYCODE_HOME
sleep 1
adb shell am start -W -a android.settings.SETTINGS
sleep 5
shot 3-settings-with-bubble
dump
target=$(python3 "$HERE/ui.py" find "$OUT/ui.xml" '^(Batería|Pantalla|Sonido|Almacenamiento|Aplicaciones|Battery|Display|Sound|Storage|Apps)$')
bubble=$(applog | grep -o 'bubble at [0-9]*,[0-9]*' | tail -1 | grep -o '[0-9]*,[0-9]*')
echo "target: $target / bubble: $bubble"
if [ -z "$bubble" ]; then
  warn "No bubble (the service didn't start?). Log: $(applog | grep -i 'circle' | tail -5 | tr '\n' '|')"
elif [ -z "$target" ]; then
  warn "No word to circle found in Settings: $(texts | cut -c1-300)"
else
  read -r l t r b word <<< "$target"
  adb shell input tap "${bubble%,*}" "${bubble#*,}"
  sleep 3
  shot 4-frozen
  cmds=$(python3 "$HERE/ui.py" circle $(((l + r) / 2)) $(((t + b) / 2)) $(((r - l) / 2 + 45)) $(((b - t) / 2 + 30)) 20)
  adb shell "$cmds"
  sleep 12
  shot 5-popup-circled
  dump
  box=$(python3 "$HERE/ui.py" edit "$OUT/ui.xml")
  if [ -n "$box" ]; then
    note "Circled '${word//_/ }': the popup's box says '$box'"
  else
    warn "Circled '${word//_/ }': no popup box. On screen: $(texts | cut -c1-300)"
  fi
  if tap_text '^(\+ ?)?(Add|Keep it)$'; then
    sleep 3
    shot 6-after-add
    adb shell am start -W -n $PKG/.MainActivity
    sleep 6
    dump
    shot 7-app-after-add
    note "App after Add: $(texts | cut -c1-300)"
  else
    warn "No Add button found"
  fi
fi
echo "::group::Circle to look up: the app's log"
applog | grep -iE 'circle|popup' | tail -30
echo "::endgroup::"

# ---- 3b. Spanish with accents: circle an example sentence on a look-up page, tap a word ----------
adb shell am start -W -n $PKG/.MainActivity
sleep 3
if tap_text '^Look up$' && sleep 2 && dump && box=$(python3 "$HERE/ui.py" editbox "$OUT/ui.xml"); then
  read -r l t r b <<< "$box"
  adb shell input tap $(((l + r) / 2)) $(((t + b) / 2))
  sleep 1
  adb shell input text pague
  adb shell input keyevent KEYCODE_ENTER
  sleep 6
  dump
  shot 8-lookup-page
  sentence=$(python3 "$HERE/ui.py" find "$OUT/ui.xml" '^Cada uno pag')
  chip=$(python3 "$HERE/ui.py" find "$OUT/ui.xml" '^pagué( noun)?$')
  if [ -n "$sentence" ]; then
    read -r l t r b w <<< "$sentence"
    adb shell input tap "${bubble%,*}" "${bubble#*,}"
    sleep 3
    cmds=$(python3 "$HERE/ui.py" circle $(((l + r) / 2)) $(((t + b) / 2)) $(((r - l) / 2 + 30)) $(((b - t) / 2 + 10)) 24)
    adb shell "$cmds"
    sleep 12
    shot 9-popup-sentence
    dump
    note "Circled '${w//_/ }': the popup's box says '$(python3 "$HERE/ui.py" edit "$OUT/ui.xml")'"
    adb shell input keyevent KEYCODE_BACK
    sleep 2
  else
    warn "No example sentence on the look-up page: $(texts | cut -c1-300)"
  fi
  if [ -n "$chip" ]; then
    read -r l t r b w <<< "$chip"
    adb shell input tap "${bubble%,*}" "${bubble#*,}"
    sleep 3
    adb shell input tap $(((l * 3 + r) / 4)) $(((t + b) / 2))
    sleep 10
    shot 10-popup-tapped
    dump
    note "Tapped '${w//_/ }': the popup's box says '$(python3 "$HERE/ui.py" edit "$OUT/ui.xml")'"
    adb shell input keyevent KEYCODE_BACK
    sleep 2
  fi
else
  warn "Couldn't open the Look up tab: $(texts | cut -c1-200)"
fi

# ---- 4. Back closes the frozen screen; the volume button: hold it, and a quick press --------------
# Real button presses go in through the emulator's input device (keys typed with "adb shell
# input" skip Android's accessibility filter, so they'd never reach the service).
VOLDEV=$(adb shell getevent -pl 2> /dev/null | tr -d '\r' | awk '/add device/ {dev = $4} /KEY_VOLUMEUP/ {print dev; exit}')
echo "volume-up device: $VOLDEV"
press() {  # seconds to hold volume up (down and up in one shell, so adb's own delay doesn't add)
  adb shell "sendevent $VOLDEV 1 115 1; sendevent $VOLDEV 0 0 0; sleep $1; sendevent $VOLDEV 1 115 0; sendevent $VOLDEV 0 0 0"
}
starts() { applog | grep -c 'started (volume button)'; }
volumes() { for st in 2 3 5; do adb shell cmd media_session volume --stream $st --get 2> /dev/null | grep -o 'volume is [0-9]*' | tr '\n' ' '; done; }

adb shell input keyevent KEYCODE_HOME
sleep 2
adb shell input tap "${bubble%,*}" "${bubble#*,}"
sleep 3
adb shell input keyevent KEYCODE_BACK
sleep 2
if applog | tail -4 | grep -q 'cancelled'; then note "Back closed the frozen screen"; else warn "Back didn't close the frozen screen: $(applog | tail -3 | tr '\n' '|')"; fi
shot 11-after-back

adb shell am start -W -n $PKG/.MainActivity
sleep 4
tap_text '^Back$' && sleep 2  # the look-up page from 3b
if tap_text '^(Settings|Ajustes)$' && sleep 2 && tap_text '^Circle to look up' && sleep 3 && tap_text '^Hold a volume button'; then
  sleep 2
  shot 12-capture-settings
  adb shell input keyevent KEYCODE_HOME
  sleep 4
  if [ -z "$VOLDEV" ]; then
    warn "No input device with a volume-up key on the emulator"
  else
    n0=$(starts)
    press 1.2
    sleep 3
    shot 13-volume-frozen
    if [ "$(starts)" -gt "$n0" ]; then
      note "Holding volume up started a capture"
    else
      warn "Holding volume up didn't start a capture: $(applog | tail -4 | tr '\n' '|')"
    fi
    adb shell input keyevent KEYCODE_BACK
    sleep 3
    before=$(volumes)
    n0=$(starts)
    press 0.05
    sleep 1
    shot 14-quick-press
    after=$(volumes)
    if [ "$(starts)" -gt "$n0" ]; then warn "A quick press started a capture"; else note "A quick press didn't start a capture (it goes to Android's volume: see the screenshot)"; fi
    note "Quick volume-up press: ring/media/notification $before -> $after (with nothing playing, Android's first press only shows the volume slider)"
  fi
else
  warn "Couldn't reach the Circle to look up settings in the app: $(texts | cut -c1-300)"
fi

# ---- 5. notification practice: a text to reply to, an answer typed in --------------------------
saved() { applog | grep -c "$1"; }
reply_in_notification() {  # $1: button text, $2: text to type (spaces as %s), $3: log line to expect
  local n0
  n0=$(saved "$3")
  adb shell cmd statusbar expand-notifications
  sleep 3
  dump
  if ! tap_text "^($1|${1^^})\$"; then
    warn "No '$1' button in the notification: $(texts | head -14 | tr '\n' '|' | cut -c1-300)"
    adb shell cmd statusbar collapse
    return 1
  fi
  sleep 2
  adb shell input text "$2"
  sleep 1
  adb shell input keyevent KEYCODE_ENTER
  sleep 3
  if [ "$(saved "$3")" -le "$n0" ]; then
    tap_text '^(Send|Enviar|SEND)$' && sleep 3
  fi
  if [ "$(saved "$3")" -gt "$n0" ]; then return 0; fi
  return 1
}
adb shell am start -W -n $PKG/.MainActivity
sleep 4
tap_text '^Back$' && sleep 2
if tap_text '^(Settings|Ajustes)$' && sleep 2 && tap_text '^Notification practice' && sleep 3; then
  # the switch at the top of the page (notifications were allowed at install)
  tap_text '^Send me questions'
  sleep 3
  shot 15-notification-settings
  for _ in 1 2 3 4; do
    if tap_text '^Question$'; then break; fi
    adb shell input swipe 540 1900 540 900 300
    sleep 1
  done
  sleep 4
  if reply_in_notification Reply 'Si,%sya%sla%spague%sayer' 'Reply saved'; then
    note "A text-style message: the reply typed in the notification was saved"
  else
    warn "The reply to a text-style message wasn't saved: $(applog | tail -4 | tr '\n' '|')"
  fi
  dump
  shot 16-replied
  note "The message after replying: $(texts | head -10 | tr '\n' '|' | cut -c1-240)"
  adb shell cmd statusbar collapse
  sleep 2
  adb shell am start -W -n $PKG/.MainActivity
  sleep 3
  tap_text '^Typed$' || { adb shell input swipe 540 1900 540 900 300; sleep 1; tap_text '^Typed$'; }
  sleep 4
  if reply_in_notification Answer 'la%scuenta' 'Typed answer in a notification'; then
    note "An answer typed into a notification was checked: $(applog | grep 'Typed answer in a notification' | tail -1 | cut -c1-160)"
  else
    warn "An answer typed into a notification wasn't checked: $(applog | tail -4 | tr '\n' '|')"
  fi
  dump
  shot 17-typed-result
  note "The notification after the typed answer: $(texts | head -10 | tr '\n' '|' | cut -c1-240)"
  adb shell cmd statusbar collapse
  sleep 2
  # back in the app: the reply is in Your replies
  adb shell am start -W -n $PKG/.MainActivity
  sleep 5
  tap_text '^Back$' && sleep 2
  if tap_text '^(Settings|Ajustes)$' && sleep 2 && tap_text '^Your replies' && sleep 3; then
    for _ in 1 2 3; do
      dump
      texts | grep -qi 'ya la pague ayer' && break
      sleep 2
    done
    shot 18-your-replies
    if texts | grep -qi 'ya la pague ayer'; then note "Your replies shows the reply"; else warn "Your replies: $(texts | head -12 | tr '\n' '|' | cut -c1-300)"; fi
  else
    warn "Couldn't open Your replies: $(texts | head -12 | tr '\n' '|' | cut -c1-300)"
  fi
else
  warn "Couldn't reach Notification practice in the app: $(texts | cut -c1-300)"
fi
if adb shell dumpsys appwidget 2> /dev/null | grep -q "org.lalangua.app/.Widget\|org.lalangua.app.Widget"; then note "The home-screen widget is offered to the launcher"; else warn "The home-screen widget isn't listed by Android"; fi

# ---- what happened --------------------------------------------------------------------------------
crashes=$(adb logcat -d -b crash | grep -c "FATAL EXCEPTION")
if [ "$crashes" = "0" ]; then note "No crashes"; else warn "$crashes crash(es): see Android's crash log in the run log"; fi
echo "::group::La Langua's log"
applog | tail -150
echo "::endgroup::"
echo "::group::Android's crash log"
adb logcat -d -b crash | tail -120
echo "::endgroup::"
echo "::group::Android's log: the app, ML Kit, data transport, accessibility"
adb logcat -d | grep -iE "lalangua|mlkit|vision|TransportRuntime|datatransport|SecurityException|AccessibilityManager|Capacitor" | tail -200
echo "::endgroup::"
echo "::group::Permissions on the phone"
adb shell dumpsys package $PKG | sed -n '/requested permissions:/,/User 0:/p' | head -40
echo "::endgroup::"

# ---- screenshots, small, for reading back from the run log -------------------------------------
if ! command -v convert > /dev/null; then pip install --quiet pillow > /dev/null 2>&1; fi
while read -r n; do
  [ -f "$OUT/$n.png" ] || continue
  if command -v convert > /dev/null; then
    convert "$OUT/$n.png" -resize 360x -quality 62 "$OUT/$n.jpg"
  else
    python3 -c "import sys; from PIL import Image; im=Image.open(sys.argv[1]).convert('RGB'); im.thumbnail((360, 2000)); im.save(sys.argv[2], quality=62)" "$OUT/$n.png" "$OUT/$n.jpg"
  fi
  echo "=====SHOT $n====="
  base64 -w 100 "$OUT/$n.jpg"
  echo "=====END====="
done < "$OUT/shots.txt"
exit 0
