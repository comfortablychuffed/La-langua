# Changelog

## 0.5.0

- **Practice notifications bring many different words.** Before, the same few could come round
  again and again: a new word came back until it was right three times that day, a skipped
  question went back to the front of the line each time the app opened, and texts favored the
  words already started. Now a word waits until 12 others have been asked (4 if you missed it),
  and a new one needs one right answer on its first day. In simulated practice with 60 words and a
  question every 2 hours, two days brought 14 different words, where 0.4.0 brought about 7.
- **All of that can be set**, with the recommended choice marked ★ and one tap to put them all
  back (Settings → Notification practice): how often, any time from 15 minutes to 12 hours; new
  words a day; how many other words before a repeat, and before a missed word; right answers on
  the first day; how many are texts instead of cards, and from which words; how many unanswered
  questions wait. A line at the top says what the settings come to: "The next 2 days: about 13
  questions with 13 different words, 4 of them as texts".
- **Another, Rest, Remove.** After you answer, the notification stays for two minutes with three
  buttons: the next question right away, or a break from this word, or it goes. Both are on
  practice cards and a word's page too.
- **Rest a word** for a week, a month, or until you bring it back: it stays out of practice and
  keeps its progress. **Remove** a word you don't need: it's in Words → Removed for 30 days, with
  its progress, to bring back. Both have Undo.
- **Unanswered questions wait**, two at a time unless you change it. Before, the next one replaced
  it, and without a sound.
- **Your whole list in one QR code.** Words → Share all my words: up to about 2,000 words of the
  dictionary fit in one code (many phrases of your own take a second one). The other phone needs
  0.5.0 too; for an older one, Show smaller codes. Built-in lists such as Struggling can be
  shared and exported as well (⋮).
- **Automatic backup.** Pick a folder once, and a copy of everything goes there every week, the
  last five kept. No storage or internet permission: Android lets the app into that folder only.
  Home says so if it ever stops working.
- Restoring a backup on another phone no longer makes that phone skip its first notification
  answers.
- Opening the app no longer puts the next question off, and the settings show the time the phone
  really has set.
- A list exported here and imported again no longer comes back as "All words 12."

## 0.4.0

- **Tapping a practice notification opens that question**, answer hidden, instead of the word's
  page. Back out without answering and the notification is still there, so an accidental tap
  doesn't cost the practice. Answer it in the app and the notification goes.
- **Better messages in text-style practice.** They now come from real sentences, picked because
  they read like a text from someone: short, everyday, asking you something or saying something
  about the sender, with nothing alarming, flirty or political for your lock screen. No more
  words dropped into ready-made questions ("¿Con quién te gustaría exigir este fin?"). Each
  word keeps up to eight (four questions, four comments). A word without a good sentence gets a
  phrase that asks you to use it. No prompt pack needed.
- **Weird.** A button on each message, in the notification and in the app: it won't be sent
  again, and another one takes its place. Settings → Your replies lists them, to bring back.
- **Study settings from research, all of them editable**: 5 new cards a day; a new card comes back
  the same day until it's been right 3 times, then once more the next morning, then it's spaced
  out; By ear cards on; Remember at 90%. Updating switches to them once (Home says what changed,
  with Undo). Settings → Practice changes any of them, or puts them all back.
- "New words a day" is now called **New cards a day**, which is what it always counted. New
  words and the other cards of words you've started take turns.
- **Notifications keep the schedule while the app is closed**: a word due tomorrow morning waits
  for tomorrow morning, and a new card comes back until it's had its right answers for the day.
- **Share words as a QR code.** A list → ⋮ → Share as a QR code (or the code button on a word);
  on the other phone, Words → Scan someone's words. It shows the words first, with what the
  dictionary says about each, and adds only the ones picked. About 50 words fit in a code; longer
  lists take a few. A code holds just the words: no progress, notes or reminders. The photo is
  taken with the phone's camera app (La Langua has no camera permission), read on the phone and
  deleted.
- **Natural translations of sentences, offline**, if you install the separate Offline Translator
  app: a sentence or phrase you look up also shows how you'd really say it, next to the
  word-by-word reading, and an English phrase shows in Spanish. La Langua still has no internet
  permission; it hands over only text you look up, and only to the copy signed by that app's
  makers. Settings → Natural translations.
- Dictionary examples prefer sentences without names, and Latin American forms over Spain's.

## 0.3.0

- **Word by word.** Select a whole sentence or a phrase and La Langua reads it literally under
  each word: "Tengo 5 años" is *I have 5 years*, "Pagué la cuenta" is *I paid the bill*. Verbs
  get their person and tense in English (tengo: I have; pagará: will pay), plurals stay plural,
  and the little words are read by their neighbors ("la" before a verb is *her*). Where you keep
  a word, your own meaning is used. Keeping a phrase fills in its literal reading.
- **English to Spanish.** Type an English word in Look up ("ceiling", "to cook") and the Spanish
  words for it show up, best first: the main meaning of a common word ranks higher, and Mexican
  and Latin American words come before other regions'. Then look one up and add it.
- **Text-style practice in notifications.** A message arrives like a text that uses one of your
  words ("¿Ya pagaste la cuenta?") and you reply in Spanish right in the notification. As a
  question to answer or a comment to respond to; each can be switched on or off, next to the
  card flip. Replies aren't graded: they're kept in Settings → Your replies, to export as a CSV
  (date, word, message shown, your reply) or delete.
- **Prompt packs.** Messages written for your words (for example by Claude, from a list you
  export) make the texts sound like a real conversation: import a CSV with word, style and
  message. Without one, they come from the dictionary's example sentences and everyday templates.
- **Type the Spanish.** "Say it" cards can be answered by typing, in the app and in a
  notification: a missing accent still counts (with a note); nouns need their article (la
  cuenta), so the gender gets practiced too; one or two letters off says "close". Typing one of
  your other words (presumir for suponer) marks the two as a **mix-up**: they come up side by
  side from then on, and each card says what not to confuse it with.
- **Dictation.** Hear a word (or its example sentence) and type it, checked word by word. From
  Home, a list, or as a card type in Settings.
- **The answer stays hidden until Reveal.** Conjugation questions no longer show the verb's
  meaning before you answer (Settings can bring it back).
- **Smarter scheduling (FSRS).** Reviews are timed by FSRS, the scheduler Anki uses: about the
  same memory with fewer reviews. Pick how well to remember (80 to 95%) in Settings. Your
  progress carries over.
- **Looking up a word you have counts as a miss** (once a day, with Undo): if you had to look it
  up, it didn't come back when you needed it. Words looked up three or more times get their own
  list.
- **Look-alikes are spaced out.** A new word waits while a word it's easy to mix up with (same
  family, a shared meaning, mixed up before) is still being learned.
- **Coverage.** How many of the 1,000, 3,000 and 5,000 most used words you know, and the most
  used ones you don't have yet, to add or mark known.
- **Reminders for words that keep slipping.** When a word starts to struggle, La Langua asks for
  a reminder of your own, shown each time you reveal it.
- **Home-screen widget.** A practice card on your home screen: tap to reveal, then Got it or
  Missed, without opening the app.
- **Silent notifications are pointed out.** When Android shows practice questions silently (no
  sound, no pop-up), Home and Settings say so, with a button to Android's setting.
- "El agua", "el hambre": feminine words starting with a stressed a now show el.

## 0.2.0

- **Circle to look up.** Circle a word in any app, even where you can't select text (Reddit,
  Instagram, a paused show, Google Translate's own text). Tap the La Langua bubble that floats
  over other apps, or hold a volume button: the screen freezes. Circle, underline or tap the
  words; La Langua opens with them in a box you can fix (in case a letter was misread or the
  circle caught too much), the card underneath, and one tap on **Add**. The sentence the word was
  in is kept with it. The bubble and the volume button can each be switched on or off, and you
  pick volume up or down (a quick press still changes the volume). Needs Android 11 or later,
  and turning La Langua on in Android's accessibility settings (Settings → Circle to look up
  shows how, including Android's "Restricted setting" step for apps installed from an APK).
- **The popup shows what it's looking up in a box you can edit**, for selected text too.
  Change it and it looks it up again.
- **No internet permission.** The app can't send anything anywhere, and the build checks it.
  The text reader (Google ML Kit) is now packed into the app instead of being downloaded by
  Google Play services, so reading text works without Play services and without internet, and
  ML Kit's usage reports can't leave the phone.
- **Security**: links that would leave the app are stopped; the screens can't read files,
  location or open windows by themselves; WebView's usage reports and Safe Browsing look-ups are
  off; pictures and text other apps send to La Langua are checked (only another app's content
  link for pictures, text cut to a sensible length); the app reads pictures only from its own
  picture folder. About → Privacy says what stays where.

## 0.1.0

The first version: an Android app for Spanish words you meet in the news, posts, memes and shows.

- **Look words up from any app.** Select a word in Google Translate, Chrome, a post or a message
  and pick **La Langua** in the menu that appears (sometimes under ⋮). A card slides up over that
  app: the base word (pagué → pagar, hinchas → hincha, se queda → quedarse), what the form is
  (yo · preterite), meanings, example sentences, the conjugation, and the word family. Then
  **Add** or **Skip**; you're back where you were. A longer selection shows its words to tap.
- **Share a screenshot** (a paused show's subtitles, a meme) to La Langua, or pick a picture
  in the app: the text in it is found on the phone, with each word outlined to tap.
- **Built-in Spanish dictionary**, offline: about 112,000 words from Wiktionary, 25,000 example
  sentences from Tatoeba, how common each word is from film and TV subtitles. Every verb
  conjugates, reflexive verbs with their pronouns (me quedo, quédate, no te quedes).
- **Your words and lists**: a Found words list for what you come across, lists of your own
  ("playlists"), import of the vocabulary CSV files and zips you already have.
- **Practice**: spaced repetition (got it / missed) for meaning, saying it, and by ear;
  conjugation drills on the tenses and persons you pick (yo and tú only, or all of them).
- **Practice in notifications**: "What does pagar mean?", **Reveal** shows the word, an example
  sentence and its conjugation, then **✓ Got it** or **✗ Missed**, without opening the app. How
  often, which hours, which days, with or without sound, pause, or off.
- **Listening with the screen off**: your words read aloud (Spanish, pause, English, the example)
  with Pause, Next and Stop on the notification.
- **Staying on**: a notice when Android (or the phone's battery manager, as on Motorola razr)
  stopped the app and its notification questions, with a one-tap fix; a log in Settings to share
  when something goes wrong.
