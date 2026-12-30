// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Practice in notifications, the Android half. The screens hand over a queue of ready-made
 * questions and the schedule (quizSync). An inexact alarm fires about every so often within the
 * set hours; each time the next question is posted, by the rules in QuizQueue: many different
 * words before one comes back, some of them as texts. Reveal, Got it and Missed, a typed answer,
 * a reply to a text-style message and Weird are handled in QuizReceiver without opening the app,
 * and so are the buttons after an answer: Another (the next question now), Rest (the word stays
 * away for a while) and Remove. Answers go to the journal, typed text, Rest and Remove to the
 * text log, for the screens to read. Unanswered questions stay in the notifications, as many as
 * Settings says; a newer one then takes the oldest one's place. The home-screen widget
 * (Widget.java) asks from the same queue.
 */
final class Quiz {
    static final String ACTION_ALARM = "org.lalangua.app.QUIZ_ALARM";
    static final String ACTION_REVEAL = "org.lalangua.app.QUIZ_REVEAL";
    static final String ACTION_ANSWER = "org.lalangua.app.QUIZ_ANSWER";
    static final String ACTION_PLAY = "org.lalangua.app.QUIZ_PLAY";
    static final String ACTION_SPEAK = "org.lalangua.app.QUIZ_SPEAK";
    static final String ACTION_DISMISS = "org.lalangua.app.QUIZ_DISMISS";
    static final String ACTION_TYPED = "org.lalangua.app.QUIZ_TYPED";
    static final String ACTION_REPLY = "org.lalangua.app.QUIZ_REPLY";
    static final String ACTION_WEIRD = "org.lalangua.app.QUIZ_WEIRD";
    static final String ACTION_ANOTHER = "org.lalangua.app.QUIZ_ANOTHER";
    static final String ACTION_REST = "org.lalangua.app.QUIZ_REST";
    static final String ACTION_REMOVE = "org.lalangua.app.QUIZ_REMOVE";
    static final String ACTION_UNDO = "org.lalangua.app.QUIZ_UNDO";
    static final String EXTRA_OK = "ok";
    static final String EXTRA_KEY = "key";
    static final String EXTRA_TEXT = "text";
    static final String EXTRA_DAYS = "days";
    static final String EXTRA_WHAT = "what";

    private static final String P_SCHED = "quizSched";
    private static final String P_CURRENT = "quizCurrent"; // 0.4.0: the one question showing
    private static final String P_SHOWING = "quizShowing";
    private static final String P_LAST_ID = "quizLastId";
    private static final String P_RECENT = "quizRecent";
    private static final String P_SOON = "quizSoon";
    private static final String P_MIX = "quizMix";
    private static final String P_ARMED = "quizArmedFor";
    private static final String P_FIRED = "quizLastFire";
    private static final String P_POSTED_AT = "quizLastPosted";
    private static final String P_POSTED = "quizPosted";
    private static final String P_MISSED = "quizMissedSince";
    private static final int ALARM_REQ = 41;
    /** Android lists a notification a moment after it's posted. */
    private static final long JUST_POSTED = 5000;
    /** An alarm may ring this much late. */
    private static final long LATE = 10 * 60000L;

    private Quiz() {}

    static File queueFile(Context ctx) {
        return new File(ctx.getFilesDir(), "quiz-queue.json");
    }

    private static Journal journal;

    static synchronized Journal journal(Context ctx) {
        if (journal == null) journal = new Journal(new File(ctx.getApplicationContext().getFilesDir(), "quiz-journal.tsv"));
        return journal;
    }

    private static TextLog texts;

    /** Replies, typed answers, and words put to rest or removed, for the screens (TextLog.java). */
    static synchronized TextLog texts(Context ctx) {
        if (texts == null) texts = new TextLog(new File(ctx.getApplicationContext().getFilesDir(), "quiz-texts.tsv"));
        return texts;
    }

    private static Journal askedLog;

    /** Which word each question was about and when, so the screens know whose turn it is. */
    static synchronized Journal askedLog(Context ctx) {
        if (askedLog == null) askedLog = new Journal(new File(ctx.getApplicationContext().getFilesDir(), "quiz-asked.tsv"));
        return askedLog;
    }

    // ---- the queue and the schedule, from the screens --------------------------------------

    /**
     * Saves the questions and the schedule. The alarm that's set stays, unless the times changed:
     * opening the app doesn't put the next question off (also not one that's due any moment: a
     * dozing phone rings a few minutes late). Returns the next time.
     */
    static synchronized long sync(Context ctx, JSONArray items, JSONObject sched) {
        writeText(queueFile(ctx), items.toString());
        SharedPreferences p = LanguaApp.prefs(ctx);
        boolean same = times(schedJson(ctx)).equals(times(sched));
        p.edit().putString(P_SCHED, sched.toString()).apply();
        Widget.refresh(ctx);
        long armed = p.getLong(P_ARMED, 0);
        if (same && items.length() > 0 && armed > p.getLong(P_FIRED, 0) && armed > System.currentTimeMillis() - LATE && alarmSet(ctx)) return armed;
        // a missed alarm noted earlier stays until the app has seen it; a new schedule starts fresh
        return arm(ctx);
    }

    /** The parts of a schedule that say when to ask. */
    private static String times(JSONObject s) {
        return s.optBoolean("on") + " " + s.optInt("everyMin") + " " + s.optInt("startMin") + " " + s.optInt("endMin") + " " + s.optJSONArray("days") + " " + s.optLong("pausedUntil");
    }

    static JSONObject schedJson(Context ctx) {
        try {
            return new JSONObject(LanguaApp.prefs(ctx).getString(P_SCHED, "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    static QuizSchedule schedule(Context ctx) {
        JSONObject s = schedJson(ctx);
        boolean[] days = new boolean[7];
        JSONArray d = s.optJSONArray("days");
        for (int i = 0; i < 7; i++) days[i] = d == null || d.optBoolean(i, true);
        return new QuizSchedule(s.optBoolean("on", false), s.optInt("everyMin", 120), s.optInt("startMin", 480), s.optInt("endMin", 1260), days, s.optLong("pausedUntil", 0));
    }

    /** The questions waiting, as a list to change; save() writes it back. */
    static List<JSONObject> items(Context ctx) {
        return objects(readText(queueFile(ctx), "[]"));
    }

    private static List<JSONObject> objects(String json) {
        List<JSONObject> l = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(json);
            for (int i = 0; i < a.length(); i++) if (a.optJSONObject(i) != null) l.add(a.optJSONObject(i));
        } catch (JSONException e) {
            // unreadable: none
        }
        return l;
    }

    private static void save(Context ctx, List<JSONObject> l) {
        writeText(queueFile(ctx), new JSONArray(l).toString());
    }

    // ---- the alarm ------------------------------------------------------------------------

    private static PendingIntent alarmIntent(Context ctx) {
        Intent i = new Intent(ctx, QuizReceiver.class).setAction(ACTION_ALARM);
        return PendingIntent.getBroadcast(ctx, ALARM_REQ, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static boolean alarmSet(Context ctx) {
        Intent i = new Intent(ctx, QuizReceiver.class).setAction(ACTION_ALARM);
        return PendingIntent.getBroadcast(ctx, ALARM_REQ, i, PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE) != null;
    }

    /** Sets the next alarm (inexact, allowed while the phone dozes). Returns its time, or -1. */
    static synchronized long arm(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        QuizSchedule s = schedule(ctx);
        SharedPreferences p = LanguaApp.prefs(ctx);
        noteMissed(ctx);
        if (am == null) return -1;
        long next = s.on && !items(ctx).isEmpty() ? s.next(System.currentTimeMillis(), TimeZone.getDefault(), new Random(), 0.15) : -1;
        if (next < 0) {
            PendingIntent pi = alarmIntent(ctx);
            am.cancel(pi);
            pi.cancel();
            p.edit().putLong(P_ARMED, 0).apply();
            return -1;
        }
        try {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarmIntent(ctx));
            p.edit().putLong(P_ARMED, next).apply();
        } catch (RuntimeException e) {
            LanguaApp.log(ctx, "Couldn't set the practice alarm: " + e);
            return -1;
        }
        return next;
    }

    /**
     * The alarm is gone without having rung: Force stop (by the person, a cleaner app, or a
     * phone's battery manager) cancels an app's alarms, and questions stop until the app is
     * opened again. Noted for the notice on the home screen.
     */
    private static void noteMissed(Context ctx) {
        SharedPreferences p = LanguaApp.prefs(ctx);
        long armed = p.getLong(P_ARMED, 0);
        long fired = p.getLong(P_FIRED, 0);
        if (armed <= 0 || fired >= armed || alarmSet(ctx)) return;
        long when = Math.min(armed, System.currentTimeMillis());
        if (p.getLong(P_MISSED, 0) >= when) return;
        p.edit().putLong(P_MISSED, when).putLong(P_ARMED, 0).apply();
        LanguaApp.log(ctx, "The practice alarm due " + new java.util.Date(armed) + " was cancelled without ringing: the app was stopped");
    }

    /** After a restart or an update: alarms were cleared by Android, not by a stop. */
    static void rearm(Context ctx) {
        LanguaApp.prefs(ctx).edit().putLong(P_ARMED, 0).apply();
        arm(ctx);
    }

    /** The alarm rang: post the next question if it's within the hours, then set the next alarm. */
    static void onAlarm(Context ctx) {
        LanguaApp.prefs(ctx).edit().putLong(P_FIRED, System.currentTimeMillis()).apply();
        QuizSchedule s = schedule(ctx);
        if (s.allowed(System.currentTimeMillis(), TimeZone.getDefault())) post(ctx);
        arm(ctx);
    }

    // ---- which question ------------------------------------------------------------------------

    private static List<String> strings(Context ctx, String pref) {
        List<String> l = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(LanguaApp.prefs(ctx).getString(pref, "[]"));
            for (int i = 0; i < a.length(); i++) l.add(a.optString(i));
        } catch (JSONException e) {
            // none
        }
        return l;
    }

    private static boolean isText(JSONObject item) {
        return "msg".equals(item.optString("kind"));
    }

    private static String wordOf(JSONObject item) {
        return QuizQueue.wordOf(item.optString("word"), item.optString("key"));
    }

    /** Words put to rest or removed from a notification since the app last looked: not asked any more. */
    static Set<String> away(Context ctx) {
        Set<String> out = new HashSet<>();
        for (TextLog.Entry e : texts(ctx).read()) {
            if ("rest".equals(e.style) || "remove".equals(e.style)) out.add(e.word);
            else if ("unrest".equals(e.style) || "unremove".equals(e.style)) out.remove(e.word);
        }
        return out;
    }

    /**
     * The next question by the rules (QuizQueue.pick), or -1. ok: which ones to choose from;
     * want: a card or a text, if the gap between a word's questions allows it.
     */
    static int choose(Context ctx, List<JSONObject> q, Predicate ok, int want) {
        Set<String> away = away(ctx);
        long[] froms = new long[q.size()];
        String[] words = new String[froms.length];
        boolean[] txt = new boolean[froms.length];
        for (int i = 0; i < froms.length; i++) {
            JSONObject it = q.get(i);
            words[i] = wordOf(it);
            txt[i] = isText(it);
            // (a text's "from" is who it's from, not a time)
            froms[i] = away.contains(it.optString("word")) || !ok.test(it) ? QuizQueue.NEVER : txt[i] ? 0 : it.optLong("from", 0);
        }
        JSONObject s = schedJson(ctx);
        return QuizQueue.pick(froms, words, txt, System.currentTimeMillis(), strings(ctx, P_RECENT), strings(ctx, P_SOON), s.optInt("gap", 12), s.optInt("missGap", 4), want);
    }

    /** Which questions to choose from. */
    interface Predicate {
        boolean test(JSONObject item);
    }

    /** This one is asked: it goes to the end of the queue, and its word waits for others. */
    static void asked(Context ctx, List<JSONObject> q, int at) {
        JSONObject it = q.remove(at);
        q.add(it);
        save(ctx, q);
        String w = wordOf(it);
        List<String> soon = strings(ctx, P_SOON);
        soon.remove(w);
        LanguaApp.prefs(ctx).edit().putString(P_RECENT, new JSONArray(QuizQueue.noteAsked(strings(ctx, P_RECENT), w)).toString()).putString(P_SOON, new JSONArray(soon).toString()).apply();
        if (!it.optString("word").isEmpty()) askedLog(ctx).add(System.currentTimeMillis(), null, it.optString("kind"), it.optString("word"), it.optString("key"));
    }

    static boolean justAsked(Context ctx, JSONObject item) {
        List<String> r = strings(ctx, P_RECENT);
        return !r.isEmpty() && r.get(0).equals(wordOf(item));
    }

    // ---- questions --------------------------------------------------------------------------

    /** Posts the next question. Returns false when there's nothing to ask. */
    static synchronized boolean post(Context ctx) {
        return post(ctx, 0);
    }

    /** id: the notification to put it in (Another), or 0 for one of its own. */
    private static boolean post(Context ctx, int id) {
        List<JSONObject> q = items(ctx);
        Set<String> showing = new HashSet<>();
        for (JSONObject x : showing(ctx)) if (!x.optBoolean("done")) showing.add(wordOf(x.optJSONObject("item")));
        int share = schedJson(ctx).optInt("textShare", 33);
        int mix = LanguaApp.prefs(ctx).getInt(P_MIX, 0);
        int want = QuizQueue.wanted(share, mix);
        // not a word that's waiting in the notifications already, if there's another
        int at = choose(ctx, q, (it) -> !showing.contains(wordOf(it)), want);
        if (at < 0) {
            at = choose(ctx, q, (it) -> true, want);
            // there isn't: it's asked anew, not twice
            if (at >= 0) for (JSONObject x : showing(ctx)) if (x.optInt("id") != id && wordOf(x.optJSONObject("item")).equals(wordOf(q.get(at)))) drop(ctx, x.optInt("id"));
        }
        if (at < 0) return false;
        JSONObject it = q.get(at);
        if (!show(ctx, it, id)) return false;
        LanguaApp.prefs(ctx).edit().putInt(P_MIX, QuizQueue.nextMix(share, mix, isText(it))).apply();
        asked(ctx, q, at);
        Widget.refresh(ctx);
        return true;
    }

    /** Posts this question now (Settings, "Try it"). */
    static synchronized boolean postItem(Context ctx, JSONObject item) {
        return item != null && item.length() > 0 && show(ctx, item, 0);
    }

    private static boolean show(Context ctx, JSONObject item, int id) {
        SharedPreferences p = LanguaApp.prefs(ctx);
        long now = System.currentTimeMillis();
        try {
            item.put("postedAt", now);
        } catch (JSONException ignored) {
            // a plain value: can't fail
        }
        int in = id != 0 ? id : room(ctx);
        if (!Notifier.question(ctx, in, item, sound(ctx))) return false;
        note(ctx, in, item, false);
        p.edit().putLong(P_POSTED_AT, now).putInt(P_POSTED, p.getInt(P_POSTED, 0) + 1).remove(P_CURRENT).apply();
        LanguaApp.log(ctx, "Practice question: " + item.optString("key") + " (" + item.optString("style", "flip") + ")");
        return true;
    }

    static boolean sound(Context ctx) {
        return schedJson(ctx).optBoolean("sound", true);
    }

    // ---- the notifications showing ----------------------------------------------------------------

    /**
     * Practice notifications in the shade: [{id, at, done (answered), item}], oldest first. Ones
     * swiped away or timed out drop out.
     */
    private static List<JSONObject> showing(Context ctx) {
        Set<Integer> active = Notifier.active(ctx);
        long now = System.currentTimeMillis();
        List<JSONObject> l = objects(LanguaApp.prefs(ctx).getString(P_SHOWING, "[]"));
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject x : l) if (x.optJSONObject("item") != null && (active == null || active.contains(x.optInt("id")) || now - x.optLong("at") < JUST_POSTED)) out.add(x);
        return out;
    }

    private static void keep(Context ctx, List<JSONObject> l) {
        LanguaApp.prefs(ctx).edit().putString(P_SHOWING, new JSONArray(l).toString()).apply();
    }

    /** Notes what a notification shows now. done: its question is answered. */
    private static void note(Context ctx, int id, JSONObject item, boolean done) {
        List<JSONObject> l = showing(ctx);
        long at = System.currentTimeMillis();
        for (int i = l.size() - 1; i >= 0; i--) if (l.get(i).optInt("id") == id) l.remove(i);
        try {
            l.add(new JSONObject().put("id", id).put("at", at).put("done", done).put("item", item));
        } catch (JSONException ignored) {
            // plain values
        }
        keep(ctx, l);
    }

    /**
     * Room for a new question: answered ones go, and with as many unanswered ones waiting as
     * Settings allows, so does the oldest. Returns an id none of them has, not the last one
     * either, so Android takes it for a new notification (and makes its sound).
     */
    private static int room(Context ctx) {
        int max = Math.max(1, Math.min(5, schedJson(ctx).optInt("keep", 2)));
        List<JSONObject> l = showing(ctx);
        int waiting = 0;
        for (JSONObject x : l) if (!x.optBoolean("done")) waiting++;
        for (int i = 0; i < l.size(); ) {
            boolean done = l.get(i).optBoolean("done");
            if (!done && waiting < max) {
                i++;
                continue;
            }
            if (!done) waiting--;
            Notifier.cancel(ctx, l.remove(i).optInt("id"));
        }
        keep(ctx, l);
        Set<Integer> used = new HashSet<>();
        for (JSONObject x : l) used.add(x.optInt("id"));
        SharedPreferences p = LanguaApp.prefs(ctx);
        int last = p.getInt(P_LAST_ID, 0);
        for (int n = 1; n <= Notifier.QUIZ_IDS; n++) {
            int i = (last + n) % Notifier.QUIZ_IDS;
            if (used.contains(Notifier.QUIZ_ID + i)) continue;
            p.edit().putInt(P_LAST_ID, i).apply();
            return Notifier.QUIZ_ID + i;
        }
        return Notifier.QUIZ_ID;
    }

    /** The record of the notification with this question, or null. */
    private static JSONObject showingWith(Context ctx, String key) {
        for (JSONObject x : objects(LanguaApp.prefs(ctx).getString(P_SHOWING, "[]"))) {
            JSONObject it = x.optJSONObject("item");
            if (it != null && key != null && key.equals(it.optString("key"))) return x;
        }
        return null;
    }

    private static int idOf(Context ctx, String key) {
        JSONObject x = showingWith(ctx, key);
        return x == null ? Notifier.QUIZ_ID : x.optInt("id", Notifier.QUIZ_ID);
    }

    /** The question with this key: one showing, or one from the queue. Empty when it's gone. */
    static synchronized JSONObject item(Context ctx, String key) {
        JSONObject x = showingWith(ctx, key);
        if (x != null) return x.optJSONObject("item");
        if (key != null) for (JSONObject o : items(ctx)) if (key.equals(o.optString("key"))) return o;
        // still showing from before an update to 0.5.0
        List<JSONObject> old = objects("[" + LanguaApp.prefs(ctx).getString(P_CURRENT, "{}") + "]");
        return !old.isEmpty() && (key == null || key.equals(old.get(0).optString("key"))) ? old.get(0) : new JSONObject();
    }

    private static void drop(Context ctx, int id) {
        List<JSONObject> l = showing(ctx);
        for (int i = l.size() - 1; i >= 0; i--) if (l.get(i).optInt("id") == id) l.remove(i);
        keep(ctx, l);
        Notifier.cancel(ctx, id);
    }

    /** Swiped away. The question stays in the queue, for another time. */
    static synchronized void dismissed(Context ctx, String key) {
        JSONObject x = showingWith(ctx, key);
        if (x == null) return;
        boolean done = x.optBoolean("done");
        drop(ctx, x.optInt("id"));
        if (!done) LanguaApp.log(ctx, "Practice question swiped away: " + key);
    }

    /** Answered in the app: its notification goes, if it's still that question's. */
    static synchronized void done(Context ctx, String key) {
        JSONObject x = showingWith(ctx, key);
        if (x != null) drop(ctx, x.optInt("id"));
    }

    /** Put to rest or removed in the app: its questions leave the notifications. */
    static synchronized void forget(Context ctx, String word) {
        for (JSONObject x : showing(ctx)) if (word != null && !word.isEmpty() && word.equals(x.optJSONObject("item").optString("word"))) drop(ctx, x.optInt("id"));
    }

    // ---- answers -----------------------------------------------------------------------------------

    /** Reveal: the answer, in the same notification. Returns the question. */
    static synchronized JSONObject reveal(Context ctx, String key) {
        JSONObject item = item(ctx, key);
        Notifier.answer(ctx, idOf(ctx, key), item, sound(ctx));
        return item;
    }

    /**
     * Got it / Missed: into the journal; a missed question, or a new card's, comes back
     * (askAgain). The notification then offers Another, Rest and Remove for a moment.
     */
    static synchronized void answer(Context ctx, String key, boolean ok) {
        JSONObject item = item(ctx, key);
        journal(ctx).add(System.currentTimeMillis(), ok, item.optString("kind"), item.optString("card"), item.optString("key", key == null ? "" : key));
        int id = idOf(ctx, key);
        if (item.length() > 0 && Notifier.answered(ctx, id, item, ok, sound(ctx))) note(ctx, id, item, true);
        else drop(ctx, id);
        askAgain(ctx, item, ok);
        Widget.refresh(ctx);
        LanguaApp.log(ctx, "Answered in a notification: " + item.optString("key") + (ok ? " got it" : " missed"));
    }

    /** An answer typed into a "type it" question: checked, recorded, the result shown. */
    static synchronized JSONObject typed(Context ctx, String key, String text) {
        JSONObject item = item(ctx, key);
        if (item.length() == 0) return item;
        Answer.Result r = Answer.check(text, Notifier.list(item.optJSONArray("accept")), Notifier.list(item.optJSONArray("bare")), Notifier.list(item.optJSONArray("articles")), item.optBoolean("needArticle", false), item.optString("expected", item.optString("a")));
        long now = System.currentTimeMillis();
        journal(ctx).add(now, r.ok, item.optString("kind"), item.optString("card"), item.optString("key", key == null ? "" : key));
        texts(ctx).add(now, "type", r.ok, item.optString("word"), "", item.optString("key"), "", item.optString("q"), text);
        int id = idOf(ctx, key);
        Notifier.typedResult(ctx, id, item, r, sound(ctx));
        note(ctx, id, item, true);
        askAgain(ctx, item, r.ok);
        Widget.refresh(ctx);
        LanguaApp.log(ctx, "Typed answer in a notification: " + item.optString("key") + (r.ok ? " right" : " wrong") + (r.accent ? " (accent)" : "") + (r.article.isEmpty() ? "" : " (article " + r.article + ")"));
        return item;
    }

    /** A reply to a text-style message: kept for the app, shown under the message. */
    static synchronized void reply(Context ctx, String key, String text) {
        JSONObject item = item(ctx, key);
        if (item.length() == 0 || text == null || text.trim().isEmpty()) return;
        texts(ctx).add(System.currentTimeMillis(), item.optString("style", "question"), null, item.optString("word"), item.optString("target"), item.optString("key"), item.optString("prompt"), item.optString("msg"), text.trim());
        int id = idOf(ctx, key);
        Notifier.message(ctx, id, item, sound(ctx), text.trim());
        note(ctx, id, item, true);
        LanguaApp.log(ctx, "Reply saved: " + item.optString("key") + " (" + text.trim().length() + " characters)");
    }

    /**
     * Weird: this message won't be sent again (the app notes it when it opens), and another text
     * takes its place, so the chance to practice isn't lost. Without another, it just goes.
     */
    static synchronized void weird(Context ctx, String key) {
        JSONObject item = item(ctx, key);
        String msg = item.optString("msg");
        if (msg.isEmpty()) return;
        int id = idOf(ctx, key);
        texts(ctx).add(System.currentTimeMillis(), "weird", null, item.optString("word"), item.optString("target"), item.optString("key"), item.optString("prompt"), msg, "");
        LanguaApp.log(ctx, "Marked weird: " + item.optString("key"));
        List<JSONObject> q = items(ctx);
        for (int i = q.size() - 1; i >= 0; i--) if (msg.equals(q.get(i).optString("msg"))) q.remove(i);
        int at = choose(ctx, q, Quiz::isText, QuizQueue.TEXT);
        if (at >= 0 && show(ctx, q.get(at), id)) asked(ctx, q, at);
        else {
            save(ctx, q);
            drop(ctx, id);
        }
    }

    /**
     * After an answer: a missed question comes back after a few others, and a new card until it's
     * been right often enough today, then once more the next morning (QuizQueue.after). A question
     * from "Try one now" isn't part of the queue.
     */
    static synchronized void askAgain(Context ctx, JSONObject item, boolean ok) {
        if (item.length() == 0 || item.optString("key").endsWith(":try")) return;
        QuizQueue.Again a = QuizQueue.after(ok, item.optInt("need", 0), item.optLong("needBy", 0), item.optBoolean("morning", false), System.currentTimeMillis(), TimeZone.getDefault());
        List<JSONObject> l = items(ctx);
        if (a == null || l.isEmpty()) return;
        try {
            JSONObject again = new JSONObject(item.toString());
            again.put("key", QuizQueue.againKey(item.optString("key")));
            again.put("from", a.from);
            again.put("need", a.need);
            again.put("needBy", a.needBy);
            again.put("morning", a.morning);
            l.add(0, again);
            save(ctx, l);
            List<String> soon = strings(ctx, P_SOON);
            if (a.soon && !soon.contains(wordOf(item))) {
                soon.add(wordOf(item));
                while (soon.size() > QuizQueue.RECENT_MAX) soon.remove(0);
                LanguaApp.prefs(ctx).edit().putString(P_SOON, new JSONArray(soon).toString()).apply();
            }
        } catch (JSONException e) {
            LanguaApp.log(ctx, "Couldn't ask again: " + e.getMessage());
        }
    }

    // ---- after an answer: Another, Rest, Remove ---------------------------------------------------------

    /** Another: the next question, in the same notification, without a sound. */
    static synchronized void another(Context ctx, String key) {
        int id = idOf(ctx, key);
        LanguaApp.log(ctx, "Another question asked for");
        if (!post(ctx, id)) Notifier.nothing(ctx, id, sound(ctx));
    }

    /** Rest: no more questions about the word for some days (0: until it's brought back in the app). */
    static synchronized void rest(Context ctx, String key, int days) {
        JSONObject item = item(ctx, key);
        if (item.optString("word").isEmpty()) return;
        log(ctx, "rest", item, String.valueOf(days));
        int id = idOf(ctx, key);
        clearOthers(ctx, item, id);
        Notifier.resting(ctx, id, item, days, sound(ctx));
        note(ctx, id, item, true);
        Widget.refresh(ctx);
        LanguaApp.log(ctx, "Put to rest from a notification: " + item.optString("word") + (days > 0 ? " for " + days + " days" : " until brought back"));
    }

    /** Remove: the word leaves the library when the app opens (it keeps it for 30 days), and questions about it stop now. */
    static synchronized void remove(Context ctx, String key) {
        JSONObject item = item(ctx, key);
        if (item.optString("word").isEmpty()) return;
        log(ctx, "remove", item, "");
        int id = idOf(ctx, key);
        clearOthers(ctx, item, id);
        Notifier.removed(ctx, id, item, sound(ctx));
        note(ctx, id, item, true);
        Widget.refresh(ctx);
        LanguaApp.log(ctx, "Removed from a notification: " + item.optString("word"));
    }

    /** Undo, for Rest (what: rest) or Remove (what: remove). */
    static synchronized void undo(Context ctx, String key, String what) {
        JSONObject item = item(ctx, key);
        if (item.optString("word").isEmpty()) return;
        log(ctx, "remove".equals(what) ? "unremove" : "unrest", item, "");
        int id = idOf(ctx, key);
        Notifier.back(ctx, id, item, sound(ctx));
        note(ctx, id, item, true);
        LanguaApp.log(ctx, "Brought back from a notification: " + item.optString("word"));
    }

    private static void log(Context ctx, String what, JSONObject item, String text) {
        texts(ctx).add(System.currentTimeMillis(), what, null, item.optString("word"), item.optString("target"), item.optString("key"), "", "", text);
    }

    /** Other notifications about the same word go. */
    private static void clearOthers(Context ctx, JSONObject item, int id) {
        for (JSONObject x : showing(ctx)) if (x.optInt("id") != id && item.optString("word").equals(x.optJSONObject("item").optString("word"))) drop(ctx, x.optInt("id"));
    }

    /** For the screens: {queue, nextAt, lastPostedAt, posted, missedSince, recent, soon}. */
    static JSONObject status(Context ctx) {
        SharedPreferences p = LanguaApp.prefs(ctx);
        JSONObject o = new JSONObject();
        try {
            o.put("queue", items(ctx).size());
            o.put("nextAt", p.getLong(P_ARMED, 0));
            o.put("lastPostedAt", p.getLong(P_POSTED_AT, 0));
            o.put("posted", p.getInt(P_POSTED, 0));
            o.put("missedSince", p.getLong(P_MISSED, 0));
            o.put("recent", new JSONArray(strings(ctx, P_RECENT)));
            o.put("soon", new JSONArray(strings(ctx, P_SOON)));
        } catch (JSONException ignored) {
            // can't happen with these values
        }
        return o;
    }

    static long missedSince(Context ctx) {
        noteMissed(ctx);
        return LanguaApp.prefs(ctx).getLong(P_MISSED, 0);
    }

    // ---- small file helpers --------------------------------------------------------------

    static void writeText(File f, String text) {
        File tmp = new File(f.getPath() + ".tmp");
        try (OutputStream out = new FileOutputStream(tmp)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            tmp.delete();
            return;
        }
        if (!tmp.renameTo(f)) {
            f.delete();
            tmp.renameTo(f);
        }
    }

    static String readText(File f, String fallback) {
        if (!f.exists()) return fallback;
        try (InputStream in = new FileInputStream(f)) {
            byte[] b = new byte[(int) f.length()];
            int off = 0;
            while (off < b.length) {
                int n = in.read(b, off, b.length - off);
                if (n < 0) break;
                off += n;
            }
            return new String(b, 0, off, StandardCharsets.UTF_8);
        } catch (IOException e) {
            return fallback;
        }
    }
}
