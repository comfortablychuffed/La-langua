// SPDX-License-Identifier: GPL-3.0-only
//
// The Android side, reached through the app's own Capacitor plugin ("Langua", in
// android/app/src/main/java/org/lalangua/app/LanguaPlugin.java): the dictionary file, the
// voice, notification practice, listening with the screen off, reading text in pictures, photos
// of QR codes, files, the look-up popup over other apps, Offline Translator, and the log.

import { registerPlugin, Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';

const Langua = registerPlugin('Langua');

function rowsToObjects(res) {
  const cols = res.cols || [];
  return (res.rows || []).map((r) => {
    const o = {};
    for (let i = 0; i < cols.length; i++) o[cols[i]] = r[i];
    return o;
  });
}

export const platform = {
  native: true,
  name: 'android',

  // ---- dictionary ----
  async dictOpen(lang) {
    return Langua.dictOpen({ lang });
  },
  async dictAll(lang, sql, args = []) {
    const res = await Langua.dictQuery({ lang, sql, args: args.map((a) => (a === null || a === undefined ? '' : String(a))) });
    return rowsToObjects(res);
  },

  // ---- voice ----
  async speak(text, { lang = 'es', rate = 1, flush = true } = {}) {
    if (!text) return;
    await Langua.speak({ text, lang, rate, flush });
  },
  async stopSpeaking() {
    await Langua.stopSpeaking();
  },
  async ttsInfo(lang) {
    return Langua.ttsInfo({ lang });
  },
  async ttsInstall() {
    await Langua.ttsInstall();
  },

  // ---- notification practice ----
  async quizSync(items, schedule) {
    return Langua.quizSync({ items, schedule });
  },
  async quizJournal() {
    const r = await Langua.quizJournal();
    return r.entries || [];
  },
  async quizAck(upTo) {
    await Langua.quizAck({ upTo });
  },
  async quizStatus() {
    return Langua.quizStatus();
  },
  async quizTest() {
    return Langua.quizTest();
  },
  async quizTry(item) {
    return Langua.quizTry({ item });
  },
  /** The question a tapped notification asks, or null when it's gone. */
  async quizItem(key) {
    const r = await Langua.quizItem({ key });
    return r.item && r.item.key ? r.item : null;
  },
  async quizDone(key) {
    await Langua.quizDone({ key });
  },
  async quizTexts() {
    const r = await Langua.quizTexts();
    return r.entries || [];
  },
  async quizTextsAck(upTo) {
    await Langua.quizTextsAck({ upTo });
  },
  /** Which words the questions were about: [{seq, at, card: the word}]. */
  async quizAsked() {
    const r = await Langua.quizAsked();
    return r.entries || [];
  },
  async quizAskedAck(upTo) {
    await Langua.quizAskedAck({ upTo });
  },
  /** This word's questions leave the notifications (it's resting, or removed). */
  async quizForget(word) {
    await Langua.quizForget({ word });
  },
  async openQuizChannelSettings() {
    await Langua.openQuizChannelSettings();
  },
  async requestNotifications() {
    return Langua.requestNotifications();
  },

  // ---- listening ----
  async listenStart(items, opts) {
    return Langua.listenStart({ items, ...opts });
  },
  async listenControl(action) {
    return Langua.listenControl({ action });
  },
  async listenState() {
    return Langua.listenState();
  },
  onListen(fn) {
    Langua.addListener('listen', fn);
  },

  // ---- pictures ----
  async ocr(source, uri) {
    const r = await Langua.ocr({ source, uri: uri || '' });
    // the picture is a file in the app's cache: the screens show it through Capacitor's server
    if (r && r.path && !r.image) r.image = Capacitor.convertFileSrc(r.path);
    return r;
  },

  /** A photo (source: camera) or a picture from the phone (gallery): {url, path}, or null. */
  async takePicture(source) {
    const r = await Langua.ocr({ source, uri: '', raw: true });
    return r && r.path ? { path: r.path, url: Capacitor.convertFileSrc(r.path) } : null;
  },
  async dropPicture(path) {
    await Langua.pictureDelete({ path });
  },

  // ---- Offline Translator, a separate app ----
  async translatorStatus() {
    return Langua.translatorStatus();
  },
  async translate(text, from, to) {
    return Langua.translate({ text, from, to });
  },
  async translatorOpen() {
    return Langua.translatorOpen();
  },

  // ---- files ----
  async pickFiles({ mimes = ['*/*'], multiple = true } = {}) {
    const r = await Langua.pickFiles({ mimes, multiple });
    return (r.files || []).map((f) => ({ name: f.name, bytes: b64(f.base64) }));
  },
  async saveFile({ name, mime = 'text/plain', text }) {
    return Langua.saveFile({ name, mime, text });
  },
  async shareFile({ name, mime = 'text/plain', text }) {
    return Langua.shareFile({ name, mime, text });
  },

  // ---- the automatic backup's folder ----
  async backupInfo() {
    return Langua.backupInfo();
  },
  async backupFolder() {
    return Langua.backupFolder();
  },
  async backupWrite({ name, text, keep }) {
    return Langua.backupWrite({ name, text, keep });
  },
  async backupOff() {
    await Langua.backupOff();
  },

  async clipboard() {
    const r = await Langua.clipboard();
    return r.text || '';
  },

  // ---- the look-up popup over other apps ----
  async launchInfo() {
    const r = await Langua.launchInfo();
    if (r && r.capture) r.capture = withImage(r.capture);
    return r;
  },
  onCapture(fn) {
    Langua.addListener('capture', (c) => fn(withImage(c)));
  },
  onOpenWord(fn) {
    Langua.addListener('openWord', fn);
  },
  async closePopup() {
    await Langua.closePopup();
  },
  async openApp(route = '') {
    await Langua.openApp({ route });
  },

  // ---- Circle to look up (the bubble / volume button, CaptureService) ----
  async captureStatus() {
    return Langua.captureStatus();
  },
  async captureSet(opts) {
    await Langua.captureSet(opts);
  },
  async captureOpenSettings() {
    await Langua.captureOpenSettings();
  },

  // ---- staying on: battery and notification settings ----
  async background() {
    return Langua.background();
  },
  async allowBackground() {
    await Langua.allowBackground();
  },
  async openNotificationSettings() {
    await Langua.openNotificationSettings();
  },
  async openUnusedSettings() {
    await Langua.openUnusedSettings();
  },
  async openAppSettings() {
    await Langua.openAppSettings();
  },

  // ---- log ----
  logWrite(line) {
    Langua.logWrite({ level: line.level, area: line.area, text: line.text }).catch(() => {});
  },
  async logRead() {
    const r = await Langua.logRead();
    return r.lines || [];
  },
  async logClear() {
    await Langua.logClear();
  },
  async deviceInfo() {
    return Langua.deviceInfo();
  },

  // ---- app lifecycle ----
  onResume(fn) {
    App.addListener('resume', fn);
  },
  onPause(fn) {
    App.addListener('pause', fn);
  },
  onBack(fn) {
    App.addListener('backButton', fn);
  },
  exitApp() {
    App.exitApp();
  },
};

/** A capture with a picture in the app's cache (shared, or what was circled): shown through Capacitor's server. */
function withImage(c) {
  if (c && c.imagePath && !c.image) return { ...c, image: Capacitor.convertFileSrc(c.imagePath) };
  return c;
}

function b64(s) {
  const bin = atob(s || '');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
