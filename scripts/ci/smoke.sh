#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
#
# Runs the release APK on an Android emulator in CI and tries what can't be tested off a phone:
# the app starts (with no internet permission), the look-up popup from a text selection, and
# Circle to look up: the bubble, the frozen screen, a circle drawn around a word, the popup with
# what was circled, Add; then holding the volume button; scanning QR codes (a photo with the
# camera app, a picture of a code with a few words, and one with a whole list); practice in
# notifications: tapping one opens its question and leaves it there, a text-style message marked
# Weird and another answered in the notification, an answer typed into one, then Another, Rest,
# Undo and Remove, two questions waiting at once, and what of that is back in the app; the
# automatic backup into a folder picked with Android's picker; that the home-screen widget is
# offered; and the link to Offline Translator, the real one, after refusing a copy signed by
# someone else (older emulator images can't run its translating part; the workflow's "translator"
# job does that on Android 16). It reports what it saw: notes on the run's page, and in the run's
# log La Langua's own log, Android's crash log and screenshots
# (base64 JPEGs between "=====SHOT name=====" and "=====END=====").
# It never fails the run: an emulator isn't a phone, so it informs, it doesn't block a release.
#   bash scripts/ci/smoke.sh path/to/app.apk [picture of a QR code] [folder from translator.py] [translator]
# (a picture of a whole list's code is next to the first one: qr.png, qr-list.png)
# With "translator" at the end, only the link to Offline Translator is tried.

set +e
APK="$1"
QR="$2"
OT="$3"
ONLY="$4"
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
# what's on the screen; a page over a tab comes last (the tab under it is listed too)
texts() { python3 "$HERE/ui.py" texts "$OUT/ui.xml" | head -40 | tr '\n' '|'; }
page() { python3 "$HERE/ui.py" texts "$OUT/ui.xml" | tail -28 | tr '\n' '|'; }
sees() { python3 "$HERE/ui.py" texts "$OUT/ui.xml" | grep -qiE "$1"; }
applog() { adb shell cat /data/data/$PKG/files/log.tsv 2> /dev/null | cut -f3-; }
tap_text() {  # regex: taps the first node whose text matches (with "last" after it, the last one); returns 1 if none
  dump
  local hit
  hit=$(python3 "$HERE/ui.py" "${2:-find}" "$OUT/ui.xml" "$1") || return 1
  read -r l t r b _ <<< "$hit"
  adb shell input tap $(((l + r) / 2)) $(((t + b) / 2))
}

reach() {  # regex: scrolls until the first match is in sight, clear of the bar at the bottom, then taps it
  # $2: how far down counts as in sight; a page without that bar reaches to about 2340
  local hit l t r b w n
  for n in 1 2 3 4 5 6 7 8 9; do
    dump
    if hit=$(python3 "$HERE/ui.py" find "$OUT/ui.xml" "$1"); then
      read -r l t r b w <<< "$hit"
      if [ "$t" -gt 220 ] && [ "$b" -lt "${2:-2140}" ] && [ $((b - t)) -gt 30 ]; then
        adb shell input tap $(((l + r) / 2)) $(((t + b) / 2))
        return 0
      fi
    fi
    adb shell input swipe 540 1700 540 1000 300
    sleep 1
  done
  return 1
}

echo "::group::Setting up the emulator"
adb root > /dev/null 2>&1
sleep 3
adb wait-for-device
# the screen stays on: a tap on a sleeping one only wakes it
adb shell svc power stayon true
adb shell settings put system screen_off_timeout 1800000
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

if [ -z "$ONLY" ]; then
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

# ---- 5. scanning a QR code: a photo with the camera app, then a picture of a code ---------------
to_scan() {
  adb shell am start -W -n $PKG/.MainActivity
  sleep 3
  for _ in 1 2 3; do tap_text '^Back$' || break; sleep 1; done
  tap_text '^Words$' && sleep 2
  for _ in 1 2 3; do
    tap_text '^Scan someone' && { sleep 2; return 0; }
    adb shell input swipe 540 1800 540 900 300
    sleep 1
  done
  return 1
}
if to_scan && tap_text '^Take a photo of it'; then
  sleep 8
  dump
  shot 19-camera
  note "The camera app opened without a camera permission in La Langua: $(adb shell dumpsys activity activities 2> /dev/null | grep -m1 -oE 'topResumedActivity=.*' | cut -c1-120)"
  for _ in 1 2 3; do tap_text '^(NEXT|Next|OK|Got it|While using the app|WHILE USING THE APP|Continue|CONTINUE)$' && sleep 2; done
  tap_text '^(Shutter|Shutter button|Take photo|Take picture)$' || adb shell input keyevent KEYCODE_CAMERA
  sleep 5
  shot 20-photo-taken
  tap_text '^(Done|DONE|Accept|OK|Confirm)$'
  sleep 8
  dump
  shot 21-after-photo
  if applog | tail -12 | grep -q 'no code in the picture'; then note "The photo came back and was read (no code in it, as expected)"; else warn "The photo didn't come back: $(texts | cut -c1-200) / $(applog | tail -4 | tr '\n' '|')"; fi
else
  warn "Couldn't reach Scan: $(texts | cut -c1-240)"
fi
scan_picture() {  # $1: the picture, $2: what the screenshots' names start with
  adb shell mkdir -p /sdcard/Pictures
  adb push "$1" "/sdcard/Pictures/$(basename "$1")" > /dev/null
  adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null 2>&1
  adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file:///sdcard/Pictures/$(basename "$1")" > /dev/null 2>&1
  sleep 3
  if ! { to_scan && tap_text '^Choose a picture'; }; then warn "Couldn't reach Scan again: $(texts | cut -c1-240)"; return 1; fi
  sleep 7
  dump
  shot "$2-picker"
  if ! tap_text '(Photo|Image|Foto|Media).* (taken|tomada)'; then warn "No picture in the picker: $(texts | cut -c1-240)"; return 1; fi
  sleep 10
  dump
  shot "$2-words-from-code"
}
if [ -f "$QR" ] && scan_picture "$QR" 22; then
  if sees 'Add 3 words'; then
    note "Read the QR code: $(page | grep -oE 'From a friend.*' | cut -c1-260)"
    tap_text 'Add 3 words' && sleep 3
    dump
    shot 24-words-added
    if sees 'From a friend \(shared\)'; then note "The words are in a list of their own"; else warn "After adding: $(texts | cut -c1-240)"; fi
  else
    warn "The QR code wasn't read: $(page | cut -c1-240) / $(applog | tail -4 | tr '\n' '|')"
  fi
fi
# a whole list of 300 words in one code (the newest picture comes first in the picker)
LIST="${QR%.png}-list.png"
if [ -f "$LIST" ] && scan_picture "$LIST" 24b; then
  if sees 'Add (300|29[0-9]) words'; then
    note "Read a whole list from one code: $(python3 "$HERE/ui.py" texts "$OUT/ui.xml" | grep -E '300 words|Add [0-9]+ words' | tr '\n' '|')"
    tap_text 'Add (300|29[0-9]) words' && sleep 6
    dump
    shot 24c-list-added
    if sees 'A friend’s words \(shared\)'; then note "All of them in a list of their own: $(texts | grep -oE '(All words|A friend’s words \(shared\)) [0-9]+' | tr '\n' ' ')"; else warn "After adding the list: $(texts | cut -c1-240)"; fi
    sleep 5
    note "Examples and forms for them: $(applog | grep -o '[0-9]* words filled in from the dictionary' | tail -1)"
  else
    warn "The whole list's code wasn't read: $(page | cut -c1-240) / $(applog | tail -4 | tr '\n' '|')"
  fi
fi

# ---- 6. notification practice: a text to reply to, an answer typed in --------------------------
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
waiting() { adb shell cmd notification list 2> /dev/null | grep -cE "$PKG\|410[0-9]\|"; }  # practice notifications in the shade
posted() { [ "$(waiting)" -gt 0 ]; }
shade() { python3 "$HERE/ui.py" texts "$OUT/ui.xml" | head -14 | tr '\n' '|' | cut -c1-240; }
send_one() {  # taps "Send one now", waits for the question, says how long it took
  local n0 t0
  n0=$(saved 'Practice question: ')
  reach '^Send one now$' 2340 || { echo "no button"; return; }
  t0=$(date +%s%N)
  for _ in $(seq 1 40); do
    if [ "$(saved 'Practice question: ')" -gt "$n0" ]; then sleep 1; echo "$((($(date +%s%N) - t0) / 1000000 - 1000)) ms"; return; fi
    sleep 0.2
  done
  echo "nothing in $((($(date +%s%N) - t0) / 1000000)) ms"
}
step() {  # $1: a button in the notification, $2: what it should show then, $3: the screenshot's name
  adb shell cmd statusbar expand-notifications
  sleep 2
  if ! tap_text "^($1|${1^^})\$"; then
    warn "No '$1' button in the notification: $(shade)"
    return 1
  fi
  sleep 3
  dump
  shot "$3"
  if sees "$2"; then note "$1: $(shade)"; else warn "After '$1' the notification shows: $(shade) / $(applog | tail -3 | tr '\n' '|')"; return 1; fi
}
tap_notification() {  # $1: a button on it; taps the notification itself, above the button
  adb shell cmd statusbar expand-notifications
  sleep 3
  dump
  local hit
  hit=$(python3 "$HERE/ui.py" find "$OUT/ui.xml" "^($1|${1^^})\$") || { adb shell cmd statusbar collapse; return 1; }
  read -r _ t _ _ _ <<< "$hit"
  adb shell input tap 540 $((t - 90))
}
adb shell am start -W -n $PKG/.MainActivity
sleep 4
tap_text '^Back$' && sleep 2
if tap_text '^(Settings|Ajustes)$' && sleep 2 && tap_text '^Notification practice' && sleep 3; then
  # the switch at the top of the page (notifications were allowed at install)
  tap_text '^Send me questions'
  sleep 5
  dump
  shot 15-notification-settings
  if sees 'different words?'; then note "The preview: $(python3 "$HERE/ui.py" texts "$OUT/ui.xml" | tr '\n' ' ' | grep -oE 'The next 2 days.{0,120}')"; else warn "No preview: $(page | cut -c1-300)"; fi
  reach '^Question$' || warn "No 'Question' to try"
  sleep 4
  # tapping it opens the same message in the app, and it stays in the notifications
  if tap_notification Reply; then
    sleep 4
    dump
    shot 15b-tapped-message
    if sees '^Reply in Spanish'; then note "Tapped the message: it opened in the app, to reply to"; else warn "Tapped the message, but the app shows: $(page | cut -c1-300)"; fi
    adb shell input keyevent KEYCODE_BACK
    sleep 2
    if posted; then note "Backed out without answering: the notification is still there"; else warn "The notification went away without an answer"; fi
  else
    warn "Couldn't tap the message notification"
  fi
  # Weird: that one is retired, another takes its place
  n0=$(saved 'Practice question: msg')
  adb shell cmd statusbar expand-notifications
  sleep 3
  if tap_text '^(Weird|WEIRD)$'; then
    sleep 3
    dump
    shot 15c-after-weird
    if [ "$(saved 'Marked weird')" -gt 0 ] && [ "$(saved 'Practice question: msg')" -gt "$n0" ]; then note "Weird: retired, and another message came: $(texts | head -14 | tr '\n' '|' | cut -c1-200)"; else warn "Weird: $(applog | tail -4 | tr '\n' '|')"; fi
  else
    warn "No Weird button: $(texts | head -14 | tr '\n' '|' | cut -c1-200)"
  fi
  adb shell cmd statusbar collapse
  sleep 1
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
  # Another, straight from there; then a word put to rest, brought back, and removed
  step Another '^(Reveal|REVEAL)$' 17d-another && step Reveal 'Got it' 17e-revealed && step '✓ Got it' '^(Another|ANOTHER)$' 17f-got-it &&
    step Rest 'rests for a week' 17g-rest && step 'Until I say' 'is resting' 17h-resting && step Undo 'is back' 17i-back && step Remove 'is removed' 17j-removed
  # an answered notification goes by itself after two minutes; a question that took its place stays
  if step Another '^(Reveal|REVEAL|Reply|REPLY)$' 17k-another; then
    adb shell cmd statusbar collapse
    sleep 135
    if [ "$(waiting)" = 1 ]; then note "Two minutes later, the question from Another is still there"; else warn "The question from Another went away by itself: $(waiting) waiting"; fi
  fi
  adb shell cmd statusbar expand-notifications
  sleep 2
  tap_text '^(Clear all|CLEAR ALL)$|^Clear all notifications$'
  sleep 2
  adb shell cmd statusbar collapse
  sleep 2
  # "Send one now" three times: two wait, the third takes the first one's place
  adb shell am start -W -n $PKG/.MainActivity
  sleep 3
  d1=$(send_one); w1=$(waiting)
  d2=$(send_one); w2=$(waiting)
  d3=$(send_one); w3=$(waiting)
  adb shell cmd statusbar expand-notifications
  sleep 3
  dump
  shot 17l-two-waiting
  if [ "$w1 $w2 $w3" = "1 2 2" ]; then note "Unanswered questions: two wait at once, no more (each came $d1, $d2, $d3 after the tap): $(shade)"; else warn "Unanswered questions waiting after each of three: $w1 $w2 $w3 ($d1, $d2, $d3 after the tap): $(shade)"; fi
  # swiped away, both: the next part starts with none
  tap_text '^(Clear all|CLEAR ALL)$|^Clear all notifications$'
  sleep 3
  note "After clearing the shade, $(waiting) practice notifications are left"
  adb shell cmd statusbar collapse
  sleep 2
  # a card: tapped, backed out of, tapped again and answered in the app
  adb shell am start -W -n $PKG/.MainActivity
  sleep 3
  for _ in 1 2 3 4; do
    if tap_text '^Card$'; then break; fi
    adb shell input swipe 540 1000 540 1600 300
    sleep 1
  done
  sleep 4
  if tap_notification Reveal; then
    sleep 4
    dump
    shot 17b-tapped-card
    if sees '^Show$' && ! sees '^Got it$'; then note "Tapped a card's notification: its question, answer hidden: $(page | rev | cut -c1-90 | rev)"; else warn "Tapped a card's notification, but the app shows: $(page | cut -c1-300)"; fi
    adb shell input keyevent KEYCODE_BACK
    sleep 2
    if posted; then note "Backed out: the card's notification is still there"; else warn "The card's notification went away without an answer"; fi
    n0=$(waiting)
    if tap_notification Reveal && sleep 4 && tap_text '^Show$' && sleep 2 && tap_text '^Got it$'; then
      sleep 3
      shot 17c-answered-in-app
      if [ "$(waiting)" -ge "$n0" ]; then warn "Answered in the app, but the notification is still there"; else note "Answered in the app: the notification is gone"; fi
      tap_text '^Done$' && sleep 1
    else
      warn "Couldn't answer the tapped card in the app: $(page | cut -c1-300)"
    fi
  else
    warn "Couldn't tap the card's notification"
  fi
  # back in the app: the reply is in Your replies
  adb shell am start -W -n $PKG/.MainActivity
  sleep 5
  tap_text '^Back$' && sleep 2
  if tap_text '^(Settings|Ajustes)$' && sleep 2 && reach '^Your replies' && sleep 3; then
    for _ in 1 2 3; do
      dump
      sees 'ya la pague ayer' && break
      sleep 2
    done
    shot 18-your-replies
    if sees 'ya la pague ayer' && sees 'Bring back'; then note "Your replies shows the reply, and the message marked weird"; else warn "Your replies: $(page | cut -c1-300)"; fi
  else
    warn "Couldn't open Your replies: $(texts | head -12 | tr '\n' '|' | cut -c1-300)"
  fi
  # the word removed in a notification: in the app's Removed list, to bring back
  tap_text '^Back$' && sleep 2
  if tap_text '^Words$' && sleep 3; then
    reach '^Removed'
    sleep 2
    dump
    shot 18b-removed
    if sees 'days left' && sees '^Bring back$'; then note "The removed word is in Words, Removed: $(page | grep -oE 'Removed words stay.*' | cut -c1-220)"; else warn "No removed word in the app: $(page | cut -c1-300)"; fi
    tap_text '^Back$' && sleep 1
  fi
else
  warn "Couldn't reach Notification practice in the app: $(texts | cut -c1-300)"
fi

# ---- 6b. the automatic backup: a folder picked with Android's picker, a copy in it ----------------
adb shell am start -W -n $PKG/.MainActivity
sleep 3
for _ in 1 2 3; do tap_text '^Back$' || break; sleep 1; done
if tap_text '^(Settings|Ajustes)$' && sleep 2 && reach '^Automatic backup' && sleep 2 && tap_text '^Pick a folder$' last; then
  sleep 5
  dump
  shot 18c-folder-picker
  note "Android's folder picker: $(texts | cut -c1-200)"
  if tap_text '^(Use this folder|USE THIS FOLDER)$' && sleep 3 && { shot 18d-allow; tap_text '^(Allow|ALLOW)$'; }; then
    sleep 5
    dump
    shot 18e-backed-up
    copy=$(adb shell ls /sdcard/Documents 2> /dev/null | tr -d '\r' | grep la-langua-backup_auto | head -1)
    if [ -n "$copy" ]; then note "Backed up to Documents: $copy, $(adb shell stat -c %s "/sdcard/Documents/$copy" | tr -d '\r') bytes, starts $(adb shell head -c 60 "/sdcard/Documents/$copy")"; else warn "No copy in the folder: $(page | cut -c1-240) / $(applog | tail -4 | tr '\n' '|')"; fi
    tap_text '^Back up now$' && sleep 4
    note "Copies after Back up now: $(adb shell ls /sdcard/Documents | grep -c la-langua-backup_auto)"
    # the folder is gone: it says so instead of failing quietly
    adb shell mv /sdcard/Documents /sdcard/Elsewhere
    sleep 2
    tap_text '^Back up now$' && sleep 4
    dump
    shot 18f-folder-gone
    if sees 'didn.t work'; then note "With the folder gone: $(page | grep -oE 'The last copy[^|]*\|?[^|]*' | cut -c1-200)"; else warn "With the folder gone: $(page | cut -c1-240) / $(applog | tail -4 | tr '\n' '|')"; fi
    adb shell mv /sdcard/Elsewhere /sdcard/Documents
  else
    warn "Couldn't pick the folder: $(texts | cut -c1-300)"
    adb shell input keyevent KEYCODE_BACK
  fi
else
  warn "Couldn't reach Automatic backup: $(page | cut -c1-300)"
fi

if adb shell dumpsys appwidget 2> /dev/null | grep -q "org.lalangua.app/.Widget\|org.lalangua.app.Widget"; then note "The home-screen widget is offered to the launcher"; else warn "The home-screen widget isn't listed by Android"; fi

fi  # ONLY

# ---- 7. Offline Translator: a copy signed by someone else is refused, the real one translates ------
to_translator() {
  adb shell am force-stop $PKG
  adb shell am start -W -n $PKG/.MainActivity
  sleep 12
  for _ in 1 2 3 4 5; do
    tap_text '^(Settings|Ajustes)$' && sleep 3 && tap_text '^Natural translations' && sleep 4 && return 0
    sleep 4
  done
  return 1
}
OTP=dev.davidv.translator
if [ -f "$OT/translator.apk" ]; then
  SIGNER=$(ls "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -1)
  keytool -genkeypair -keystore "$OUT/other.jks" -storepass password -alias other -keyalg RSA -dname CN=Other -validity 30 > /dev/null 2>&1
  "$SIGNER" sign --ks "$OUT/other.jks" --ks-pass pass:password --out "$OUT/copy.apk" "$OT/translator.apk" > /dev/null 2>&1
  if [ -z "$ONLY" ] && adb install "$OUT/copy.apk" > "$OUT/install.txt" 2>&1; then
    to_translator
    dump
    shot 25-translator-copy
    if sees 'Not the original app'; then note "A translator signed by someone else is refused"; else warn "With a translator signed by someone else: $(page | cut -c1-300)"; fi
    adb uninstall $OTP > /dev/null 2>&1
  elif [ -z "$ONLY" ]; then
    warn "The re-signed copy didn't install: $(tail -1 "$OUT/install.txt" | cut -c1-200)"
  fi
  if adb install "$OT/translator.apk" > "$OUT/install.txt" 2>&1; then
    # its Spanish files, where it keeps them
    adb shell "mkdir -p /data/data/$OTP/files/bin"
    adb push "$OT"/files/bin/. /data/data/$OTP/files/bin/ > /dev/null
    adb shell "chown -R \$(stat -c %u:%g /data/data/$OTP) /data/data/$OTP/files && restorecon -RF /data/data/$OTP"
    to_translator
    dump
    note "Offline Translator: $(page | grep -oE '(Installed \([^)]*\)|Not installed|Not the original app)[^|]*\|[^|]*' | head -1); its files: $(adb shell ls /data/data/$OTP/files/bin 2> /dev/null | tr '\n' ' ')"
    adb logcat -c
    if tap_text '^Translate$'; then
      for _ in 1 2 3 4 5 6 7 8 9 10; do
        sleep 4
        dump
        sees '^Translating' || break
      done
      shot 26-translated
      note "¿Ya pagaste la cuenta? -> $(page | grep -oE 'Translate\|[^|]*' | head -1 | cut -c11-)"
    else
      warn "No Translate button: $(page | cut -c1-300)"
    fi
    adb shell "am start -W -a android.intent.action.PROCESS_TEXT -t text/plain --es android.intent.extra.PROCESS_TEXT '¿Me puedes prestar tu bicicleta por un par de días?' -n $PKG/.PopupActivity"
    sleep 14
    dump
    shot 27-popup-translation
    if sees 'In English'; then note "The popup: $(page | grep -oE 'Literally:.*' | cut -c1-240)"; else warn "No translation in the popup: $(page | cut -c1-300) / $(applog | tail -4 | tr '\n' '|')"; fi
    echo "::group::Offline Translator's log"
    adb logcat -d | grep -iE "AidlTranslationService|translator|slimt|ndk_translation|houdini" | tail -60
    echo "::endgroup::"
  else
    warn "Offline Translator didn't install on the emulator: $(tail -1 "$OUT/install.txt" | cut -c1-200)"
  fi
fi

# ---- what happened --------------------------------------------------------------------------------
crashes=$(adb logcat -d -b crash | grep -c "FATAL EXCEPTION")
if [ "$crashes" = "0" ]; then note "No crashes"; else warn "$crashes crash(es): see Android's crash log in the run log"; fi
echo "::group::La Langua's log"
adb shell cat /data/data/$PKG/files/log.tsv 2> /dev/null | tr -d '\r' | grep -vE 'Circle to look up: (on|off|bubble at)' | tail -170 |
  python3 -c 'import sys, time
for l in sys.stdin:
    p = l.rstrip("\n").split("\t", 2)
    if len(p) == 3 and p[1].isdigit(): print(time.strftime("%H:%M:%S", time.localtime(int(p[1]) / 1000)) + "." + p[1][-3:], p[2])'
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
