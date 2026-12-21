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
import java.util.Random;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Practice in notifications, the Android half. The screens hand over a queue of ready-made
 * questions and the schedule (quizSync). An inexact alarm fires about every so often within the
 * set hours; each time the next question is posted. Reveal, Got it and Missed, a typed answer
 * and a reply to a text-style message are handled in QuizReceiver without opening the app:
 * answers go to the journal, typed text to the text log, for the screens to read. The
 * home-screen widget (Widget.java) asks from the same queue.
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

    /** Posts the next question. Returns false when there's nothing to ask. */
    static synchronized boolean post(Context ctx) {
        JSONArray q = queue(ctx);
        if (q.length() == 0) return false;
        SharedPreferences p = LanguaApp.prefs(ctx);
        int pos = p.getInt(P_POS, 0);
        JSONObject item = q.optJSONObject(pos % q.length());
        if (item == null) return false;
        if (!show(ctx, item)) return false;
        p.edit().putInt(P_POS, pos + 1).apply();
        return true;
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

    /** Got it / Missed: into the journal; a missed question comes back a few questions later. */
    static synchronized void answer(Context ctx, String key, boolean ok) {
        JSONObject item = itemFor(ctx, key);
        journal(ctx).add(System.currentTimeMillis(), ok, item.optString("kind"), item.optString("card"), item.optString("key", key == null ? "" : key));
        Notifier.cancelQuestion(ctx);
        if (!ok) requeue(ctx, item);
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
        if (!r.ok) requeue(ctx, item);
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

    private static JSONObject find(Context ctx, String key) {
        JSONArray q = queue(ctx);
        for (int i = 0; i < q.length(); i++) {
            JSONObject o = q.optJSONObject(i);
            if (o != null && key.equals(o.optString("key"))) return o;
        }
        return null;
    }

    static void requeue(Context ctx, JSONObject item) {
        JSONArray q = queue(ctx);
        if (q.length() == 0 || item.length() == 0) return;
        int pos = LanguaApp.prefs(ctx).getInt(P_POS, 0) % q.length();
        int at = Math.min(q.length(), pos + 3);
        JSONArray out = new JSONArray();
        for (int i = 0; i < q.length(); i++) {
            if (i == at) out.put(item);
            out.put(q.opt(i));
        }
        if (at >= q.length()) out.put(item);
        writeText(queueFile(ctx), out.toString());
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
