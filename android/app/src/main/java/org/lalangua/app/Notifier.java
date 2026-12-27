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
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The app's notifications: practice questions (with sound and popping up, or silent), and the
 * listening controls. Each kind has its own channel, so Android's settings can change one
 * without the other. A question comes in its style: flip (Reveal, then Got it / Missed), type
 * (an answer box right in the notification, checked by Answer.java), or a text-style message
 * that uses a word (MessagingStyle, like a text from someone) with a Reply box and Weird, for a
 * message that shouldn't come again. Tapping a question opens the same question in the app, and
 * it stays in the notifications until it's answered.
 */
final class Notifier {
    static final String CH_QUIZ = "quiz";
    static final String CH_QUIET = "quiz_quiet";
    static final String CH_LISTEN = "listen";
    static final int QUIZ_ID = 4100;
    static final int LISTEN_ID = 4200;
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

    private static PendingIntent broadcast(Context ctx, String action, int req, String key, Boolean ok) {
        Intent i = new Intent(ctx, QuizReceiver.class).setAction(action);
        if (key != null) i.putExtra(Quiz.EXTRA_KEY, key);
        if (ok != null) i.putExtra(Quiz.EXTRA_OK, ok.booleanValue());
        return PendingIntent.getBroadcast(ctx, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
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
     * notification where it is; once answered, a tap opens the word and clears it.
     */
    private static NotificationCompat.Builder quizBase(Context ctx, JSONObject item, boolean sound, boolean waiting, boolean shown) {
        String word = item.optString("word", "");
        String route = waiting ? (shown ? "reveal:" : "quiz:") + item.optString("key") : word.isEmpty() ? "" : "word:" + word;
        return new NotificationCompat.Builder(ctx, sound ? CH_QUIZ : CH_QUIET)
            .setSmallIcon(R.drawable.ic_stat_langua)
            .setColor(ACCENT)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(sound ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_LOW)
            .setOnlyAlertOnce(true)
            .setAutoCancel(!waiting)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setDeleteIntent(broadcast(ctx, Quiz.ACTION_DISMISS, 46, item.optString("key"), null))
            .setContentIntent(openApp(ctx, route, 47));
    }

    /** A button with a text box: what's typed comes back to QuizReceiver (action) with the key. */
    private static NotificationCompat.Action replyAction(Context ctx, String action, int req, String key, String button, String hint) {
        Intent i = new Intent(ctx, QuizReceiver.class).setAction(action).putExtra(Quiz.EXTRA_KEY, key);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? FLAG_MUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, req, i, flags);
        RemoteInput input = new RemoteInput.Builder(Quiz.EXTRA_TEXT).setLabel(hint).build();
        // no suggested replies: the point is to write it yourself
        return new NotificationCompat.Action.Builder(0, button, pi).addRemoteInput(input).setAllowGeneratedReplies(false).build();
    }

    /** The question, in its style: flip (Reveal), type (an answer box), or a text to reply to. */
    static boolean question(Context ctx, JSONObject item, boolean sound) {
        if (!allowed(ctx)) {
            LanguaApp.log(ctx, "Notifications are off for the app: no practice question");
            return false;
        }
        String style = item.optString("style", "flip");
        if ("question".equals(style) || "comment".equals(style)) return message(ctx, item, sound, null);
        String key = item.optString("key");
        NotificationCompat.Builder b = quizBase(ctx, item, sound, true, false)
            .setContentTitle(item.optString("q"))
            .setContentText(item.optString("qSub"))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(item.optString("qSub")));
        if ("type".equals(style)) b.addAction(replyAction(ctx, Quiz.ACTION_TYPED, 48, key, "Answer", "Type the Spanish"));
        b.addAction(0, "Reveal", broadcast(ctx, Quiz.ACTION_REVEAL, 41, key, null));
        if ("ear".equals(item.optString("kind"))) b.addAction(0, "▶ Play", broadcast(ctx, Quiz.ACTION_PLAY, 42, key, null));
        return notify(ctx, QUIZ_ID, b.build());
    }

    /**
     * A text-style message: "Sofía: ¿Ya pagaste la cuenta?" with Reply, and Weird for one that
     * shouldn't come again. reply: what you answered (shown under it once it's saved, with the
     * word and its meaning), or null.
     */
    static boolean message(Context ctx, JSONObject item, boolean sound, String reply) {
        if (!allowed(ctx)) return false;
        String key = item.optString("key");
        String from = item.optString("from", "Amigo");
        String msg = item.optString("msg");
        long at = item.optLong("postedAt", System.currentTimeMillis());
        Person you = new Person.Builder().setName("You").build();
        Person them = new Person.Builder().setName(from).build();
        NotificationCompat.MessagingStyle ms = new NotificationCompat.MessagingStyle(you);
        ms.addMessage(msg, at, them);
        NotificationCompat.Builder b = quizBase(ctx, item, sound, reply == null, false).setContentTitle(from).setContentText(msg);
        if (reply == null) {
            b.setStyle(ms).setSubText(item.optString("target"));
            b.addAction(replyAction(ctx, Quiz.ACTION_REPLY, 49, key, "Reply", "Responde en español"));
            b.addAction(0, "Weird", broadcast(ctx, Quiz.ACTION_WEIRD, 40, key, null));
        } else {
            ms.addMessage(reply, System.currentTimeMillis(), you);
            String hint = item.optString("hint");
            b.setStyle(ms).setSubText("Saved" + (hint.isEmpty() ? "" : " · " + hint)).setTimeoutAfter(60000);
        }
        return notify(ctx, QUIZ_ID, b.build());
    }

    /** After a typed answer: right or not, the answer, and the word's example and forms. */
    static boolean typedResult(Context ctx, JSONObject item, Answer.Result r, boolean sound) {
        if (!allowed(ctx)) return false;
        String key = item.optString("key");
        StringBuilder body = new StringBuilder(Answer.verdict(r));
        String aSub = item.optString("aSub");
        if (!aSub.isEmpty()) body.append('\n').append(aSub);
        JSONArray lines = item.optJSONArray("lines");
        if (lines != null) for (int i = 0; i < lines.length(); i++) if (!lines.optString(i).isEmpty()) body.append('\n').append(lines.optString(i));
        String expected = item.optString("expected", item.optString("a"));
        NotificationCompat.Builder b = quizBase(ctx, item, sound, false, true)
            .setContentTitle((r.ok ? "✓ " : "✗ ") + expected)
            .setContentText(Answer.verdict(r))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body.toString()))
            .setTimeoutAfter(10 * 60000);
        if (!item.optString("speakA").isEmpty()) b.addAction(0, "🔊", broadcast(ctx, Quiz.ACTION_SPEAK, 45, key, null));
        return notify(ctx, QUIZ_ID, b.build());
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
    static boolean answer(Context ctx, JSONObject item, boolean sound) {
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
        NotificationCompat.Builder b = quizBase(ctx, item, sound, true, true)
            .setContentTitle(item.optString("a"))
            .setContentText(first)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .addAction(0, "✗ Missed", broadcast(ctx, Quiz.ACTION_ANSWER, 43, key, false))
            .addAction(0, "✓ Got it", broadcast(ctx, Quiz.ACTION_ANSWER, 44, key, true));
        if (!item.optString("speakA").isEmpty()) b.addAction(0, "🔊", broadcast(ctx, Quiz.ACTION_SPEAK, 45, key, null));
        return notify(ctx, QUIZ_ID, b.build());
    }

    static void cancelQuestion(Context ctx) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(QUIZ_ID);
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
