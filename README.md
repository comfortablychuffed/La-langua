# La Langua

An open-source vocabulary app for Android, free, with no account and no ads. Spanish first.

You meet a word in the news, a post, a meme or a show. Select it in any app (Google Translate,
Chrome, Instagram, messages) and pick **La Langua** in the menu: a card slides up over that app
with the base word (pagué → pagar, hinchas → hincha, se queda → quedarse), what the form is
(yo · preterite), meanings, example sentences, the conjugation and the word family. Decide
there: **Add** it, or **Skip** an obscure word you don't want to spend effort on. Then practice
the words you kept, including right in notifications ("What does pagar mean?" → Reveal →
✓ Got it / ✗ Missed) without opening the app.

Where you can't select text (Reddit, Instagram, a paused show), **Circle to look up**: tap the
La Langua bubble or hold a volume button, and circle the word on the frozen screen.

The dictionary is in the app and works offline. The app has no internet permission: your words
stay on your phone, and nothing is sent anywhere.

## Install

1. On the phone, open this project's GitHub page, then **Releases**, and download
   `la-langua-<version>.apk`.
2. Open the downloaded file. The first time, Android asks to allow installs from your browser
   or Files app; allow it for that app.
3. Open La Langua. To bring in the word lists you already have, go to **Words**, then
   **Import**, and pick CSV files or a zip of them (the columns: `category, spanish,
   true_english, literal_translation, also_used_as, part_of_speech, notes, date_added`).
4. To get questions in notifications: **Settings**, **Notification practice**, turn it on, and
   allow notifications when Android asks.
5. In **Settings**, **Staying on**, set the battery to **Unrestricted** (tap **Allow**). Without
   it, Android (and Motorola's battery manager on a razr) may stop the app, and the questions
   stop until you open it again.

To update, install the newer APK over the old one; your words and progress stay. Every release
is signed with the same key. To check a download, compare the signing certificate's SHA-256
fingerprint (Android's package installer, or `apksigner verify --print-certs`):

```
52:42:BF:D2:CC:39:36:DB:6C:A5:18:7C:6C:BC:09:15:D5:6C:63:4D:97:BC:86:31:CA:19:7A:65:87:D3:50:85
```

## Looking words up

- **From another app**: select the word, then **La Langua** in the menu that appears (on some
  phones it's under ⋮). Select a whole sentence to get its words as buttons to tap, each with
  its literal reading under it ("Tengo 5 años": *I have 5 years*), or **Look up all of it** for
  a phrase. **Share** text to La Langua works too.
- **Anywhere, by circling it**: see **Circle to look up**, below.
- **From a screenshot or a photo**: share a screenshot to La Langua, or use the camera button in
  the popup or on the **Look up** tab. The text is found on the phone (Google ML Kit, packed into
  the app) and each word is outlined to tap.
- **In the app**: the **Look up** tab. Type (suggestions as you type) or paste. Type an
  **English** word ("ceiling", "to cook") to find the Spanish words for it, best first.
- **How you'd really say it**: with the separate, open-source
  [Offline Translator](https://github.com/DavidVentura/offline-translator) app installed (and its
  Spanish downloaded), a sentence or phrase also shows its natural translation under the
  word-by-word one, and an English phrase shows in Spanish. **Settings**, **Natural
  translations** has the steps and what that app sees.
- **A word you already have**, looked up again from outside the app, counts as a miss for it
  (once a day, with Undo): it comes back sooner.

The popup shows what it's looking up in a box at the top: fix it there if the selection or the
circle caught too much or too little, and it looks it up again.

## Circle to look up

For apps where you can't select text. Android 11 or later.

1. **Settings**, **Circle to look up**, **Turn on**. In Android's accessibility settings, open
   **La Langua: Circle to look up** (under **Installed apps** or **Downloaded apps**) and switch
   it on.
2. If Android says **Restricted setting** (it does for apps installed from an APK): back in La
   Langua tap **App info**, then **⋮** at the top right, **Allow restricted settings**, confirm,
   and switch it on again.
3. A small La Langua bubble now floats over other apps; drag it where you like. Tap it: the
   screen freezes. Circle the word (or underline it, or tap it). The popup opens with what you
   circled in a box (fix it if it was misread) and the card below: **Add**.
4. Or hold a volume button (switch it on in the same settings, and pick up or down). Hold it for
   half a second; a quick press still changes the volume.

✕, Back, or a minute without drawing closes the frozen screen. Apps that block screenshots
(most streaming video, banking) come out black: use a photo of the screen instead.

## Sharing words

All your words, a list or a single word can go to someone else's La Langua as a QR code, phone to
phone:

1. **Words**, **Share all my words**. For one list: open it, **⋮**, **Share as a QR code**. For
   one word: **Share** on its page.
2. On the other phone: **Words**, **Scan someone's words**, **Take a photo of it**. Get close, so
   the code fills most of the picture.
3. It shows the words with what its own dictionary says about each; pick which to add, and the
   list to put them in.

One code holds a whole list, up to about 2,000 words of the dictionary (fewer when many are
phrases of your own, which bring their meaning along). Both phones need La Langua 0.5.0 or newer
for that; **Show smaller codes** makes several of about 50 words, for an older version or a
camera that can't read the big one. **Send as a file instead** shares a CSV for someone who isn't
there. The code holds the words, the list's name, and your meanings for phrases a dictionary
doesn't have. Your progress, notes and reminders aren't in it.

## Backups

**Settings**, **Automatic backup**, **Pick a folder**: from then on a copy of everything (words,
progress, lists, replies, settings) goes there once a week when you open the app, and the last
five are kept; how often and how many can be changed. If the folder syncs to a computer or a
cloud, your words are safe even if the phone isn't. **Back up everything now** makes one file by
hand. To get your words back, on this phone or a new one: **Settings**, **Import**, and pick the
newest file.

## Privacy and security

- **No internet.** The app doesn't have Android's INTERNET permission (the build fails if it
  ever does), so nothing in it can be sent anywhere: not your words, not what you circle, not the
  log. No account, no ads, no analytics. The dictionary and the text reader are in the app.
- **Offline Translator**, if you install it, is another app: sentences and phrases you look up, a
  word the dictionary doesn't have, and the sentence a circled word was in are handed to it
  inside the phone. That app does have internet permission, to download its languages; its
  makers say it translates on the phone and sends nothing. La Langua checks the app is signed by
  its makers before handing it anything, and Settings can switch it off. Your word list,
  practice and replies are never handed over.
- **QR codes**: the photo of a code is taken with the phone's own camera app, so La Langua has no
  camera permission; it's read on the phone and deleted. Codes from others are checked, and
  nothing is added until you've seen it.
- **Circle to look up** is an accessibility service, and Android warns that such a service could
  see your screen. This one asks Android for no screen content and no events: it can't read what
  apps show or follow what you do. It takes a picture of the screen only when you tap the bubble
  or hold the button; the picture is read on the phone and let go, and a small crop of what you
  circled is kept for the popup and deleted within minutes. While the volume option is on,
  button presses pass through it so it can tell when you hold that button; it ignores the rest
  and keeps nothing. Turn it off at any time in Android's accessibility settings.
- **What the app keeps**: your words, lists, practice history, settings and the log, in the
  app's private storage. They're left out of Android's cloud backup. Backups are files you keep
  yourself (plain JSON: keep them somewhere you trust). For the automatic one you pick a folder
  with Android's own picker, which lets the app into that folder and nowhere else; what
  happens to the folder from there, such as syncing it, is up to you.
- **What other apps can send it**: selected or shared text (cut to 2,000 characters) and shared
  pictures (only from another app's content link). Its screens can't open links to websites
  (except the project's own page, in your browser), read files directly, or use location.
- **Permissions**: notifications (practice questions); start at boot (so questions keep coming
  after a restart); media playback in the background and keeping the processor awake (listening
  with the screen off); asking to ignore battery optimization (only when you tap Allow); and
  network state (asked for by Google's text reader: it only tells whether the phone is online,
  and without the internet permission the app can't use the connection).

Every card shows how common the word is, and how many times you've looked it up: a word you keep
looking up is one to add. **Home** lists the ones you keep looking up.

Added words go to **Found words**, or to lists you make (**Words** tab). A form you looked up
(dijeron) is kept as its base word (decir), with the form, the sentence you saw it in, an example
and key forms.

## Practicing

- **Practice** (Home): due words, then new ones, a few a day. A new card comes back the same day
  until it's been right three times, and once more the next morning; from then on Got it or
  Missed decides when it returns (spaced repetition, timed by FSRS for the retention you pick).
  These settings start at what studies of learning words recommend, and **Settings**,
  **Practice** changes each of them. Four kinds of
  card for each word: what it means, how to say it (English → Spanish, typed if you like: a
  missing accent still counts, nouns need el or la), by ear (hear it, know it) and dictation
  (hear it, type it). Typing another of your words marks the two as a mix-up, practiced side
  by side. A word that keeps slipping asks for a reminder of your own. A new word waits while
  a look-alike (same family, a shared meaning) is still being learned.
- **Coverage** (Home): how many of the 1,000, 3,000 and 5,000 most used words you know, and the
  most used ones you don't have yet.
- **Conjugate**: drills on the tenses and persons you pick, typed or flipped; yo and tú only,
  or all of them (vos and vosotros too, to recognize). Weak spots come back more.
- **Listen**: a list read aloud (Spanish, a pause, the English, the example) with the screen
  off; Pause, Next and Stop are on the notification.
- **Notification practice**: every 15 minutes to 12 hours, between the hours and on the days you
  choose, from all words or one list; with sound or silent; pause for an hour, until tomorrow,
  or turn it off. How many new words a day, how many others come before a word is repeated, how
  many questions are texts, and how many can wait unanswered are settings too, each with a
  recommended choice, and a line that says how many different words to expect. **Reveal** shows
  the word, a sentence and its conjugation; **✓ Got it** or **✗ Missed** counts like a practice
  card, and then **Another** brings the next question right away. "How do you say…?" questions can be answered by
  typing right in the notification. **Text-style** messages use one of your words like a text
  from someone ("¿Ya pagaste la cuenta?"): reply in Spanish in the notification; replies are
  kept in Settings → Your replies to export as a CSV. They're real sentences from Tatoeba,
  picked because they work as a text; **Weird** retires one that doesn't and sends another.
  **Prompt packs** (a CSV of word, style, message) add your own. Tapping a notification opens
  its question in the app, and it stays in the notifications until it's answered.
- **Rest** or **Remove** a word, from a notification you've answered, a practice card or its page.
  Rest: it stays out of practice for a week, a month or until you bring it back, and keeps its
  progress. Remove: it's in **Words**, **Removed** for 30 days, to bring back with its progress.
- **Home-screen widget**: a card to flip and mark without opening the app (Settings → Home-screen
  widget says how to add it).

## When something goes wrong

**Settings**, **Log**, **Share log** sends the app's log with the phone's details (model, Android
version, battery setting, why Android last stopped the app). If Android stops the app, the next
time you open it a notice on Home says when and why, with a fix.

## Building from source

Needs Node 22.13 or later and, for the Android app, JDK 21 and the Android SDK.

```
npm ci
npm test                      # the screens, the conjugation engine, look-ups
npm run test:java             # the Android side's plain-Java parts
git clone https://github.com/doozan/spanish_data.git ../spanish_data
git -C ../spanish_data checkout d23e4048b98f58fa75da92aa44295af418c31cd6   # scripts/dict/data.json
npm run dict -- ../spanish_data   # builds dist-dict/es.db (about 45 s)
npm run dict:check                # real look-ups against it
npm run build                     # the screens in a browser: serve dist/ (dictionary included)
npm run android:sync              # the Android project's files, dictionary included
cd android && ./gradlew assembleDebug
```

GitHub Actions builds the signed APK on every push to `main` and makes a Release for each
`v*` tag (`.github/workflows/android.yml`); it needs the repository secret
`LL_KEYSTORE_PASSWORD`. It checks the APK's permissions (no INTERNET) and runs it on an Android
emulator, trying the popup, Circle to look up, practice notifications, scanning QR codes, the
automatic backup and the link to Offline Translator (`scripts/ci/smoke.sh`).

Which notification question comes next is decided on the phone while the app is closed
(`QuizQueue.java`), and the preview in Settings follows the same rules (`src/core/order.js`). Both
are tested on the same recorded cases; after changing the rules, record them again:
`node scripts/order-cases.mjs > test/fixtures/order.tsv`.

### How it's laid out

- `src/core/`: the dictionary look-ups (and English to Spanish), words and lists, spaced
  repetition (FSRS), typed answers and dictation, the word-for-word reading, look-alikes,
  coverage, notification questions, their order and text-style messages, sharing words as QR codes
  (`places.js`: a word as its place in the dictionary, so a whole list fits), drills, import and
  backup. Language-neutral.
- `src/lang/es/`: everything Spanish: the conjugation engine (Wiktionary's `{{es-conj}}`
  rules, 8,710 of 8,828 verbs exactly as Wiktionary has them), finding the base word of a form
  (pronouns attached too: dámelo, quédate), reflexive verbs, plurals and feminines.
- `src/ui/`: the screens; `src/platform/`: Android (a Capacitor plugin) or a browser stand-in.
- `android/app/src/main/java/org/lalangua/app/`: the Android side: the dictionary file, the
  voice, notification questions and their alarm, listening, text in pictures, the popup over
  other apps, Circle to look up (`CaptureService`, `CaptureView`, `Bubble`, and `Lasso`, which
  decides which words a stroke picks), typed answers and replies in notifications (`Answer`,
  `TextLog`), which question comes when while the app is closed (`QuizQueue`), the link to
  Offline Translator (`Translator`, with that app's interface in `src/main/aidl/`), the
  automatic backup's folder (`AutoBackup`), the home-screen widget (`Widget`), the log.
- `scripts/dict/`: builds the dictionary from spanish_data (`chat.mjs` picks the sentences that
  work as a text message).

Another language is a new `src/lang/<code>/` with the same exports as `src/lang/es/index.js`,
and a dictionary builder for it.

## Credits and licenses

The app's code is © the La Langua contributors, under the GNU General Public License version 3
only (`LICENSE`). As an additional permission under section 7 of the GPL, the app may be combined
and distributed with Google Play services and ML Kit libraries (used to read text in pictures),
under their own terms.

Also in the app: [uqr](https://github.com/unjs/uqr) (draws QR codes) and
[zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (reads them), MIT, the latter with
[ZXing-C++](https://github.com/zxing-cpp/zxing-cpp), Apache 2.0; and the interface files of
[Offline Translator](https://github.com/DavidVentura/offline-translator), GPL-3.0-or-later or MIT.

The Spanish dictionary in the app is built from:

- [Wiktionary](https://en.wiktionary.org) (meanings, word forms, conjugations), CC BY-SA, by
  its contributors;
- [Tatoeba](https://tatoeba.org) (example sentences), CC BY 2.0 FR, by its contributors;
- [FrequencyWords](https://github.com/hermitdave/FrequencyWords) by Hermit Dave (how common each
  word is, from film and TV subtitles), CC BY-SA 4.0;
- as prepared by Jeff Doozan in [spanish_data](https://github.com/doozan/spanish_data), CC BY 4.0.

The dictionary file is changed from these sources (shortened, combined, indexed) and is shared
under CC BY-SA 4.0.
