# Changelog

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
