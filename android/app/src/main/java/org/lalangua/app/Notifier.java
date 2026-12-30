// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The app's notifications: practice questions (with sound and popping up, or silent), and the
 * listening controls. Each kind has its own channel, so Android's settings can change one
 * without the other. A question comes in its style: flip (Reveal, then Got it / Missed), type
 * (an answer box right in the notification, checked by Answer.java), or a text-style message
 * that uses a word (MessagingStyle, like a text from someone) with a Reply box and Weird, for a
 * message that shouldn't come again. Tapping a question opens the same question in the app, and
 * it stays in the notifications until it's answered. Then, for a couple of minutes, it offers
 * Another, Rest and Remove. Several questions can wait at once, each in a notification of its own
 * (Quiz.java decides which).
 */
final class Notifier {
    static final String CH_QUIZ = "quiz";
    static final String CH_QUIET = "quiz_quiet";
    static final String CH_LISTEN = "listen";
    /** Practice questions use the ids from here on, QUIZ_IDS of them. */
    static final int QUIZ_ID = 4100;
    static final int QUIZ_IDS = 10;
    static final int LISTEN_ID = 4200;
    /** How long Another, Rest and Remove stay after an answer. */
    private static final long AFTER = 2 * 60000L;
    /**
     * A question waits for its answer; a month is as good as forever. It has to say a time: before
     * Android 15 the two minutes of the answered one it takes the place of would go on counting.
     */
    private static final long WAITS = 30 * 24 * 3600000L;
    private static final int ACCENT = 0xFFC2502B;
    // PendingIntent.FLAG_MUTABLE (Android 12): a reply box needs Android to fill in what was typed
    private static final int FLAG_MUTABLE = 0x02000000;

    private Notifier() {}

    static void channels(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel quiz = new NotificationChannel(CH_QUIZ, "Practice questions", NotificationManager.IMPORTANCE_HIGH);
        quiz.setDescription("A question every so often: reveal the answer, then Got it or Missed");
        nm.createNotificationChannel(quiz);
        NotificationChannel quiet = new NotificationChannel(CH_QUIET, "Practice questions (silent)", NotificationManager.IMPORTANCE_LOW);
        quiet.setDescription("The same questions, without sound");
        nm.createNotificationChannel(quiet);
        NotificationChannel listen = new NotificationChannel(CH_LISTEN, "Listening", NotificationManager.IMPORTANCE_LOW);
        listen.setDescription("Controls while words are read aloud");
        listen.setShowBadge(false);
        nm.createNotificationChannel(listen);
    }

    static boolean allowed(Context ctx) {
        if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        return nm == null || nm.areNotificationsEnabled();
    }

    /** Its own code for each notification's buttons, so one question's don't act on another. */
    private static int req(int code, int id) {
        return code + 100 * (id - QUIZ_ID);
    }

    private static Intent action(Context ctx, String action, String key) {
        Intent i = new Intent(ctx, QuizReceiver.class).setAction(action);
        return key == null ? i : i.putExtra(Quiz.EXTRA_KEY, key);
    }

    private static PendingIntent broadcast(Context ctx, int code, int id, Intent i) {
        return PendingIntent.getBroadcast(ctx, req(code, id), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Tapping the notification opens the app (route: what to show, such as quiz:w_123:meaning or word:w_123). */
    static PendingIntent openApp(Context ctx, String route, int req) {
        Intent i = new Intent(ctx, MainActivity.class)
            .setAction(Intent.ACTION_VIEW)
            .putExtra("route", route == null ? "" : route)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /**
     * What every practice notification has. waiting: the question isn't answered yet, so a tap
     * opens it in the app (shown: with its answer, if that's already revealed here) and leaves the
     * notification where it is; once answered, a tap opens the word and clears it, and so do two
     * minutes.
     */
    private static NotificationCompat.Builder quizBase(Context ctx, int id, JSONObject item, boolean sound, boolean waiting, boolean shown) {
        String word = item.optString("word", "");
        String key = item.optString("key");
        String route = waiting ? (shown ? "reveal:" : "quiz:") + key : word.isEmpty() ? "" : "word:" + word;
        return new NotificationCompat.Builder(ctx, sound ? CH_QUIZ : CH_QUIET)
            .setSmallIcon(R.drawable.ic_stat_langua)
            .setColor(ACCENT)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(sound ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_LOW)
            .setOnlyAlertOnce(true)
            .setAutoCancel(!waiting)
            .setTimeoutAfter(waiting ? WAITS : AFTER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setDeleteIntent(broadcast(ctx, 46, id, action(ctx, Quiz.ACTION_DISMISS, key)))
            .setContentIntent(openApp(ctx, route, req(47, id)));
    }

    /** A button with a text box: what's typed comes back to QuizReceiver (action) with the key. */
    private static NotificationCompat.Action replyAction(Context ctx, String action, int code, int id, String key, String button, String hint) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? FLAG_MUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, req(code, id), action(ctx, action, key), flags);
        RemoteInput input = new RemoteInput.Builder(Quiz.EXTRA_TEXT).setLabel(hint).build();
        // no suggested replies: the point is to write it yourself
        return new NotificationCompat.Action.Builder(0, button, pi).addRemoteInput(input).setAllowGeneratedReplies(false).build();
    }

    /** The question, in its style: flip (Reveal), type (an answer box), or a text to reply to. */
    static boolean question(Context ctx, int id, JSONObject item, boolean sound) {
        if (!allowed(ctx)) {
            LanguaApp.log(ctx, "Notifications are off for the app: no practice question");
            return false;
        }
        String style = item.optString("style", "flip");
        if ("question".equals(style) || "comment".equals(style)) return message(ctx, id, item, sound, null);
        String key = item.optString("key");
        NotificationCompat.Builder b = quizBase(ctx, id, item, sound, true, false)
            .setContentTitle(item.optString("q"))
            .setContentText(item.optString("qSub"))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(item.optString("qSub")));
        if ("type".equals(style)) b.addAction(replyAction(ctx, Quiz.ACTION_TYPED, 48, id, key, "Answer", "Type the Spanish"));
        b.addAction(0, "Reveal", broadcast(ctx, 41, id, action(ctx, Quiz.ACTION_REVEAL, key)));
        if ("ear".equals(item.optString("kind"))) b.addAction(0, "▶ Play", broadcast(ctx, 42, id, action(ctx, Quiz.ACTION_PLAY, key)));
        return notify(ctx, id, b.build());
    }

    /**
     * A text-style message: "Sofía: ¿Ya pagaste la cuenta?" with Reply, and Weird for one that
     * shouldn't come again. reply: what you answered (shown under it once it's saved, with the
     * word and its meaning), or null.
     */
    static boolean message(Context ctx, int id, JSONObject item, boolean sound, String reply) {
        if (!allowed(ctx)) return false;
        String key = item.optString("key");
        String from = item.optString("from", "Amigo");
        String msg = item.optString("msg");
        long at = item.optLong("postedAt", System.currentTimeMillis());
        Person you = new Person.Builder().setName("You").build();
        Person them = new Person.Builder().setName(from).build();
        NotificationCompat.MessagingStyle ms = new NotificationCompat.MessagingStyle(you);
        ms.addMessage(msg, at, them);
        NotificationCompat.Builder b = quizBase(ctx, id, item, sound, reply == null, false).setContentTitle(from).setContentText(msg);
        if (reply == null) {
            b.setStyle(ms).setSubText(item.optString("target"));
            b.addAction(replyAction(ctx, Quiz.ACTION_REPLY, 49, id, key, "Reply", "Responde en español"));
            b.addAction(0, "Weird", broadcast(ctx, 40, id, action(ctx, Quiz.ACTION_WEIRD, key)));
        } else {
            ms.addMessage(reply, System.currentTimeMillis(), you);
            String hint = item.optString("hint");
            b.setStyle(ms).setSubText("Saved" + (hint.isEmpty() ? "" : " · " + hint));
            next(ctx, b, id, item);
        }
        return notify(ctx, id, b.build());
    }

    /** After an answer: Another, and for one of your words, Rest and Remove. */
    private static void next(Context ctx, NotificationCompat.Builder b, int id, JSONObject item) {
        String key = item.optString("key");
        b.addAction(0, "Another", broadcast(ctx, 30, id, action(ctx, Quiz.ACTION_ANOTHER, key)));
        if (item.optString("word").isEmpty()) return;
        b.addAction(0, "Rest", broadcast(ctx, 31, id, action(ctx, Quiz.ACTION_REST, key).putExtra(Quiz.EXTRA_DAYS, 7)));
        b.addAction(0, "Remove", broadcast(ctx, 34, id, action(ctx, Quiz.ACTION_REMOVE, key)));
    }

    /** After Got it or Missed: the answer once more, and what to do next. */
    static boolean answered(Context ctx, int id, JSONObject item, boolean ok, boolean sound) {
        if (!allowed(ctx)) return false;
        String a = item.optString("a");
        String sub = item.optString("aSub");
        NotificationCompat.Builder b = quizBase(ctx, id, item, sound, false, true)
            .setContentTitle(ok ? "✓ Got it" : "✗ Missed")
            .setContentText(sub.isEmpty() ? a : a + " — " + sub);
        next(ctx, b, id, item);
        return notify(ctx, id, b.build());
    }

    /** After a typed answer: right or not, the answer, and the word's example and forms. */
    static boolean typedResult(Context ctx, int id, JSONObject item, Answer.Result r, boolean sound) {
        if (!allowed(ctx)) return false;
        StringBuilder body = new StringBuilder(Answer.verdict(r));
        String aSub = item.optString("aSub");
        if (!aSub.isEmpty()) body.append('\n').append(aSub);
        JSONArray lines = item.optJSONArray("lines");
        if (lines != null) for (int i = 0; i < lines.length(); i++) if (!lines.optString(i).isEmpty()) body.append('\n').append(lines.optString(i));
        String expected = item.optString("expected", item.optString("a"));
        NotificationCompat.Builder b = quizBase(ctx, id, item, sound, false, true)
            .setContentTitle((r.ok ? "✓ " : "✗ ") + expected)
            .setContentText(Answer.verdict(r))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body.toString()))
            .setTimeoutAfter(5 * AFTER);
        next(ctx, b, id, item);
        return notify(ctx, id, b.build());
    }

    /** The word a question is about, for the lines below. */
    private static String name(JSONObject item) {
        String t = item.optString("target");
        return t.isEmpty() ? "This word" : "“" + t + "”";
    }

    /** After Rest: for how long, longer if you like, or Undo. days 0: until it's brought back. */
    static boolean resting(Context ctx, int id, JSONObject item, int days, boolean sound) {
        if (!allowed(ctx)) return false;
        String key = item.optString("key");
        NotificationCompat.Builder b = quizBase(ctx, id, item, sound, false, true)
            .setContentTitle(name(item) + (days <= 0 ? " is resting" : days <= 7 ? " rests for a week" : " rests for a month"))
            .setContentText(days <= 0 ? "Bring it back in the app: Words, Resting" : "Then it comes back by itself");
        if (days > 0 && days <= 7) {
            b.addAction(0, "A month", broadcast(ctx, 32, id, action(ctx, Quiz.ACTION_REST, key).putExtra(Quiz.EXTRA_DAYS, 30)));
            b.addAction(0, "Until I say", broadcast(ctx, 33, id, action(ctx, Quiz.ACTION_REST, key).putExtra(Quiz.EXTRA_DAYS, 0)));
        } else b.addAction(0, "Another", broadcast(ctx, 30, id, action(ctx, Quiz.ACTION_ANOTHER, key)));
        b.addAction(0, "Undo", broadcast(ctx, 35, id, action(ctx, Quiz.ACTION_UNDO, key).putExtra(Quiz.EXTRA_WHAT, "rest")));
        return notify(ctx, id, b.build());
    }

    /** After Remove. */
    static boolean removed(Context ctx, int id, JSONObject item, boolean sound) {
        if (!allowed(ctx)) return false;
        String key = item.optString("key");
        NotificationCompat.Builder b = quizBase(ctx, id, item, sound, false, true)
            .setContentTitle(name(item) + " is removed")
            .setContentText("For 30 days it's in the app, under Words, Removed");
        b.addAction(0, "Undo", broadcast(ctx, 36, id, action(ctx, Quiz.ACTION_UNDO, key).putExtra(Quiz.EXTRA_WHAT, "remove")));
        b.addAction(0, "Another", broadcast(ctx, 30, id, action(ctx, Quiz.ACTION_ANOTHER, key)));
        return notify(ctx, id, b.build());
    }

    /** After Undo. */
    static boolean back(Context ctx, int id, JSONObject item, boolean sound) {
        if (!allowed(ctx)) return false;
        NotificationCompat.Builder b = quizBase(ctx, id, item, sound, false, true)
            .setContentTitle(name(item) + " is back")
            .setContentText("With its progress");
        next(ctx, b, id, item);
        return notify(ctx, id, b.build());
    }

    /** After Another, when there's nothing left to ask. */
    static boolean nothing(Context ctx, int id, boolean sound) {
        if (!allowed(ctx)) return false;
        return notify(ctx, id, quizBase(ctx, id, new JSONObject(), sound, false, true).setContentTitle("That’s all for now").setContentText("New questions come when you open La Langua").build());
    }

    /** How Android shows practice questions: the channel's importance (3 and up make a sound), or -1. */
    static int quizImportance(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return -1;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return -1;
        NotificationChannel ch = nm.getNotificationChannel(CH_QUIZ);
        return ch == null ? -1 : ch.getImportance();
    }

    static List<String> list(JSONArray a) {
        List<String> out = new java.util.ArrayList<>();
        if (a != null) for (int i = 0; i < a.length(); i++) out.add(a.optString(i));
        return out;
    }

    /** The answer, in the same notification: the word, its example, its conjugation; Missed / Got it. */
    static boolean answer(Context ctx, int id, JSONObject item, boolean sound) {
        if (!allowed(ctx) || item.length() == 0) return false;
        String key = item.optString("key");
        StringBuilder body = new StringBuilder();
        String aSub = item.optString("aSub");
        if (!aSub.isEmpty()) body.append(aSub);
        JSONArray lines = item.optJSONArray("lines");
        if (lines != null) {
            for (int i = 0; i < lines.length(); i++) {
                String l = lines.optString(i);
                if (l.isEmpty()) continue;
                if (body.length() > 0) body.append('\n');
                body.append(l);
            }
        }
        String text = body.toString();
        String first = text.contains("\n") ? text.substring(0, text.indexOf('\n')) : text;
        NotificationCompat.Builder b = quizBase(ctx, id, item, sound, true, true)
            .setContentTitle(item.optString("a"))
            .setContentText(first)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .addAction(0, "✗ Missed", broadcast(ctx, 43, id, action(ctx, Quiz.ACTION_ANSWER, key).putExtra(Quiz.EXTRA_OK, false)))
            .addAction(0, "✓ Got it", broadcast(ctx, 44, id, action(ctx, Quiz.ACTION_ANSWER, key).putExtra(Quiz.EXTRA_OK, true)));
        if (!item.optString("speakA").isEmpty()) b.addAction(0, "🔊", broadcast(ctx, 45, id, action(ctx, Quiz.ACTION_SPEAK, key)));
        return notify(ctx, id, b.build());
    }

    static void cancel(Context ctx, int id) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(id);
    }

    /** The ids of the practice notifications in the shade now, or null when Android doesn't say. */
    static Set<Integer> active(Context ctx) {
        try {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            StatusBarNotification[] l = nm == null ? null : nm.getActiveNotifications();
            if (l == null) return null;
            Set<Integer> out = new HashSet<>();
            for (StatusBarNotification n : l) if (n.getId() >= QUIZ_ID && n.getId() < QUIZ_ID + QUIZ_IDS) out.add(n.getId());
            return out;
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** The listening controls. */
    static Notification listening(Context ctx, String title, String text, boolean playing, int index, int total) {
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CH_LISTEN)
            .setSmallIcon(R.drawable.ic_stat_langua)
            .setColor(ACCENT)
            .setContentTitle(title == null || title.isEmpty() ? "Listening" : title)
            .setContentText((text == null ? "" : text) + (total > 0 ? "  ·  " + Math.min(index + 1, total) + "/" + total : ""))
            .setOngoing(playing)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(openApp(ctx, "", 50))
            .addAction(0, "⏮", ListenService.control(ctx, "prev", 51))
            .addAction(0, playing ? "Pause" : "Play", ListenService.control(ctx, playing ? "pause" : "resume", 52))
            .addAction(0, "⏭", ListenService.control(ctx, "next", 53))
            .addAction(0, "Stop", ListenService.control(ctx, "stop", 54));
        return b.build();
    }

    static boolean notify(Context ctx, int id, Notification n) {
        try {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm == null) return false;
            nm.notify(id, n);
            return true;
        } catch (SecurityException e) {
            LanguaApp.log(ctx, "Android refused the notification: " + e.getMessage());
            return false;
        }
    }
}
