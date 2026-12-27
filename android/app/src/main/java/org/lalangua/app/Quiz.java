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
import java.util.List;
import java.util.Random;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Practice in notifications, the Android half. The screens hand over a queue of ready-made
 * questions and the schedule (quizSync). An inexact alarm fires about every so often within the
 * set hours; each time the next question is posted: the first in the queue whose time has come
 * ("from"; a word due tomorrow morning waits for it). Reveal, Got it and Missed, a typed answer,
 * a reply to a text-style message and Weird are handled in QuizReceiver without opening the app:
 * answers go to the journal, typed text to the text log, for the screens to read. The order,
 * and what comes back when, is in QuizQueue. The home-screen widget (Widget.java) asks from the
 * same queue.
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
    static final String EXTRA_OK = "ok";
    static final String EXTRA_KEY = "key";
    static final String EXTRA_TEXT = "text";

    private static final String P_SCHED = "quizSched";
    private static final String P_POS = "quizPos";
    private static final String P_CURRENT = "quizCurrent";
    private static final String P_ARMED = "quizArmedFor";
    private static final String P_FIRED = "quizLastFire";
    private static final String P_POSTED_AT = "quizLastPosted";
    private static final String P_POSTED = "quizPosted";
    private static final String P_MISSED = "quizMissedSince";
    private static final int ALARM_REQ = 41;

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

    /** Replies and typed answers, for the screens (TextLog.java). */
    static synchronized TextLog texts(Context ctx) {
        if (texts == null) texts = new TextLog(new File(ctx.getApplicationContext().getFilesDir(), "quiz-texts.tsv"));
        return texts;
    }

    // ---- the queue and the schedule, from the screens --------------------------------------

    /** Saves the questions and the schedule, and sets the next alarm. Returns the next time. */
    static synchronized long sync(Context ctx, JSONArray items, JSONObject sched) {
        writeText(queueFile(ctx), items.toString());
        SharedPreferences p = LanguaApp.prefs(ctx);
        // a missed alarm noted earlier stays until the app has seen it; a new schedule starts fresh
        p.edit().putString(P_SCHED, sched.toString()).putInt(P_POS, 0).apply();
        Widget.refresh(ctx);
        return arm(ctx);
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

    static JSONArray queue(Context ctx) {
        try {
            return new JSONArray(readText(queueFile(ctx), "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    // ---- the alarm ------------------------------------------------------------------------

    private static PendingIntent alarmIntent(Context ctx) {
        Intent i = new Intent(ctx, QuizReceiver.class).setAction(ACTION_ALARM);
        return PendingIntent.getBroadcast(ctx, ALARM_REQ, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Sets the next alarm (inexact, allowed while the phone dozes). Returns its time, or -1. */
    static synchronized long arm(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        QuizSchedule s = schedule(ctx);
        SharedPreferences p = LanguaApp.prefs(ctx);
        noteMissed(ctx);
        if (am == null) return -1;
        if (!s.on || queue(ctx).length() == 0) {
            am.cancel(alarmIntent(ctx));
            p.edit().putLong(P_ARMED, 0).apply();
            return -1;
        }
        long now = System.currentTimeMillis();
        long next = s.next(now, TimeZone.getDefault(), new Random(), 0.15);
        if (next < 0) {
            am.cancel(alarmIntent(ctx));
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
        if (armed <= 0 || fired >= armed) return;
        Intent i = new Intent(ctx, QuizReceiver.class).setAction(ACTION_ALARM);
        if (PendingIntent.getBroadcast(ctx, ALARM_REQ, i, PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE) != null) return;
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

    // ---- questions --------------------------------------------------------------------------

    /** Posts the next question whose time has come. Returns false when there's nothing to ask. */
    static synchronized boolean post(Context ctx) {
        List<JSONObject> q = items(ctx);
        if (q.isEmpty()) return false;
        long[] froms = new long[q.size()];
        for (int i = 0; i < froms.length; i++) froms[i] = q.get(i).optLong("from", 0);
        int pos = position(ctx, q.size());
        int at = QuizQueue.next(froms, pos, System.currentTimeMillis());
        if (at < 0 || !show(ctx, q.get(at))) return false;
        // the ones skipped over keep their turn: this one goes in front of them
        int next = QuizQueue.take(q, at, pos);
        if (at != pos) save(ctx, q);
        LanguaApp.prefs(ctx).edit().putInt(P_POS, next).apply();
        return true;
    }

    /** The questions waiting, as a list to change; save() writes it back. */
    private static List<JSONObject> items(Context ctx) {
        JSONArray q = queue(ctx);
        List<JSONObject> l = new ArrayList<>();
        for (int i = 0; i < q.length(); i++) if (q.optJSONObject(i) != null) l.add(q.optJSONObject(i));
        return l;
    }

    private static void save(Context ctx, List<JSONObject> l) {
        writeText(queueFile(ctx), new JSONArray(l).toString());
    }

    /** Where in the queue the next question is looked for. */
    private static int position(Context ctx, int size) {
        return size == 0 ? 0 : Math.max(0, LanguaApp.prefs(ctx).getInt(P_POS, 0)) % size;
    }

    /** Posts this question now (Settings, "Try it"), as the current one. */
    static synchronized boolean postItem(Context ctx, JSONObject item) {
        return item != null && item.length() > 0 && show(ctx, item);
    }

    private static boolean show(Context ctx, JSONObject item) {
        SharedPreferences p = LanguaApp.prefs(ctx);
        long now = System.currentTimeMillis();
        try {
            item.put("postedAt", now);
        } catch (JSONException ignored) {
            // a plain value: can't fail
        }
        boolean sound = schedJson(ctx).optBoolean("sound", true);
        if (!Notifier.question(ctx, item, sound)) return false;
        p.edit().putString(P_CURRENT, item.toString()).putLong(P_POSTED_AT, now).putInt(P_POSTED, p.getInt(P_POSTED, 0) + 1).apply();
        LanguaApp.log(ctx, "Practice question: " + item.optString("key") + " (" + item.optString("style", "flip") + ")");
        return true;
    }

    static JSONObject current(Context ctx) {
        try {
            return new JSONObject(LanguaApp.prefs(ctx).getString(P_CURRENT, "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    /** Got it / Missed: into the journal; a missed question, or a new card's, comes back (askAgain). */
    static synchronized void answer(Context ctx, String key, boolean ok) {
        JSONObject item = itemFor(ctx, key);
        journal(ctx).add(System.currentTimeMillis(), ok, item.optString("kind"), item.optString("card"), item.optString("key", key == null ? "" : key));
        Notifier.cancelQuestion(ctx);
        askAgain(ctx, item, ok);
        Widget.refresh(ctx);
        LanguaApp.log(ctx, "Answered in a notification: " + item.optString("key") + (ok ? " got it" : " missed"));
    }

    /** The question a button belongs to: the one showing, or an older one from the queue. */
    private static JSONObject itemFor(Context ctx, String key) {
        JSONObject item = current(ctx);
        if (key != null && !key.equals(item.optString("key"))) {
            JSONObject found = find(ctx, key);
            if (found != null) item = found;
        }
        return item;
    }

    /** An answer typed into a "type it" question: checked, recorded, the result shown. */
    static synchronized void typed(Context ctx, String key, String text) {
        JSONObject item = itemFor(ctx, key);
        if (item.length() == 0) return;
        Answer.Result r = Answer.check(text, Notifier.list(item.optJSONArray("accept")), Notifier.list(item.optJSONArray("bare")), Notifier.list(item.optJSONArray("articles")), item.optBoolean("needArticle", false), item.optString("expected", item.optString("a")));
        long now = System.currentTimeMillis();
        journal(ctx).add(now, r.ok, item.optString("kind"), item.optString("card"), item.optString("key", key == null ? "" : key));
        texts(ctx).add(now, "type", r.ok, item.optString("word"), "", item.optString("key"), "", item.optString("q"), text);
        Notifier.typedResult(ctx, item, r, schedJson(ctx).optBoolean("sound", true));
        askAgain(ctx, item, r.ok);
        Widget.refresh(ctx);
        LanguaApp.log(ctx, "Typed answer in a notification: " + item.optString("key") + (r.ok ? " right" : " wrong") + (r.accent ? " (accent)" : "") + (r.article.isEmpty() ? "" : " (article " + r.article + ")"));
    }

    /** A reply to a text-style message: kept for the app, shown under the message. */
    static synchronized void reply(Context ctx, String key, String text) {
        JSONObject item = itemFor(ctx, key);
        if (item.length() == 0 || text == null || text.trim().isEmpty()) return;
        texts(ctx).add(System.currentTimeMillis(), item.optString("style", "question"), null, item.optString("word"), item.optString("target"), item.optString("key"), item.optString("prompt"), item.optString("msg"), text.trim());
        Notifier.message(ctx, item, schedJson(ctx).optBoolean("sound", true), text.trim());
        LanguaApp.log(ctx, "Reply saved: " + item.optString("key") + " (" + text.trim().length() + " characters)");
    }

    /**
     * Weird: this message won't be sent again (the app notes it when it opens), and another text
     * takes its place, so the chance to practice isn't lost. Without another, it just goes.
     */
    static synchronized void weird(Context ctx, String key) {
        JSONObject item = itemFor(ctx, key);
        String msg = item.optString("msg");
        if (msg.isEmpty()) return;
        texts(ctx).add(System.currentTimeMillis(), "weird", null, item.optString("word"), item.optString("target"), item.optString("key"), item.optString("prompt"), msg, "");
        LanguaApp.log(ctx, "Marked weird: " + item.optString("key"));
        JSONObject other = dropMessage(ctx, msg);
        if (other == null || !show(ctx, other)) Notifier.cancelQuestion(ctx);
    }

    /** Takes a message out of the queue, and the next text too, to send in its place (or null). */
    private static JSONObject dropMessage(Context ctx, String msg) {
        List<JSONObject> l = items(ctx);
        int pos = position(ctx, l.size());
        for (int i = l.size() - 1; i >= 0; i--) {
            if (!msg.equals(l.get(i).optString("msg"))) continue;
            l.remove(i);
            if (i < pos) pos--;
        }
        JSONObject other = null;
        for (int i = 0; i < l.size() && other == null; i++) {
            int at = (pos + i) % l.size();
            if (!"msg".equals(l.get(at).optString("kind"))) continue;
            other = l.get(at);
            pos = QuizQueue.take(l, at, pos);
        }
        save(ctx, l);
        LanguaApp.prefs(ctx).edit().putInt(P_POS, pos).apply();
        return other;
    }

    /** The question with this key, for the app to open it: the one showing, or one from the queue. */
    static JSONObject item(Context ctx, String key) {
        JSONObject cur = current(ctx);
        if (key == null || key.equals(cur.optString("key"))) return cur;
        JSONObject o = find(ctx, key);
        return o == null ? new JSONObject() : o;
    }

    /** Answered in the app: its notification goes, if it's still that question's. */
    static synchronized void done(Context ctx, String key) {
        if (key != null && key.equals(current(ctx).optString("key"))) Notifier.cancelQuestion(ctx);
    }

    private static JSONObject find(Context ctx, String key) {
        JSONArray q = queue(ctx);
        for (int i = 0; i < q.length(); i++) {
            JSONObject o = q.optJSONObject(i);
            if (o != null && key.equals(o.optString("key"))) return o;
        }
        return null;
    }

    /**
     * After an answer: a missed question comes back a few questions later, and a new card until
     * it's been right often enough today, then once more the next morning (QuizQueue.after). A
     * question from "Try one now" isn't part of the queue.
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
            l.add(Math.min(l.size(), position(ctx, l.size()) + a.after), again);
            save(ctx, l);
        } catch (JSONException e) {
            LanguaApp.log(ctx, "Couldn't ask again: " + e.getMessage());
        }
    }

    /** For the screens: {queue, nextAt, lastPostedAt, posted, missedSince}. */
    static JSONObject status(Context ctx) {
        SharedPreferences p = LanguaApp.prefs(ctx);
        JSONObject o = new JSONObject();
        try {
            o.put("queue", queue(ctx).length());
            o.put("nextAt", p.getLong(P_ARMED, 0));
            o.put("lastPostedAt", p.getLong(P_POSTED_AT, 0));
            o.put("posted", p.getInt(P_POSTED, 0));
            o.put("missedSince", p.getLong(P_MISSED, 0));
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
