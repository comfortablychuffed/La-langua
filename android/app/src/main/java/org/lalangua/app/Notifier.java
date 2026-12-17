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
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The app's notifications: practice questions (with sound and popping up, or silent), and the
 * listening controls. Each kind has its own channel, so Android's settings can change one
 * without the other.
 */
final class Notifier {
    static final String CH_QUIZ = "quiz";
    static final String CH_QUIET = "quiz_quiet";
    static final String CH_LISTEN = "listen";
    static final int QUIZ_ID = 4100;
    static final int LISTEN_ID = 4200;
    private static final int ACCENT = 0xFFC2502B;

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

    /** Tapping the notification opens the app (route: what to show, such as word:w_123). */
    static PendingIntent openApp(Context ctx, String route, int req) {
        Intent i = new Intent(ctx, MainActivity.class)
            .setAction(Intent.ACTION_VIEW)
            .putExtra("route", route == null ? "" : route)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static NotificationCompat.Builder quizBase(Context ctx, JSONObject item, boolean sound) {
        String word = item.optString("word", "");
        return new NotificationCompat.Builder(ctx, sound ? CH_QUIZ : CH_QUIET)
            .setSmallIcon(R.drawable.ic_stat_langua)
            .setColor(ACCENT)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(sound ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_LOW)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setDeleteIntent(broadcast(ctx, Quiz.ACTION_DISMISS, 46, item.optString("key"), null))
            .setContentIntent(openApp(ctx, word.isEmpty() ? "" : "word:" + word, 47));
    }

    /** The question: "What does “pagar” mean?" with Reveal (and Play, for by-ear questions). */
    static boolean question(Context ctx, JSONObject item, boolean sound) {
        if (!allowed(ctx)) {
            LanguaApp.log(ctx, "Notifications are off for the app: no practice question");
            return false;
        }
        String key = item.optString("key");
        NotificationCompat.Builder b = quizBase(ctx, item, sound)
            .setContentTitle(item.optString("q"))
            .setContentText(item.optString("qSub"))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(item.optString("qSub")))
            .addAction(0, "Reveal", broadcast(ctx, Quiz.ACTION_REVEAL, 41, key, null));
        if ("ear".equals(item.optString("kind"))) b.addAction(0, "▶ Play", broadcast(ctx, Quiz.ACTION_PLAY, 42, key, null));
        return notify(ctx, QUIZ_ID, b.build());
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
        NotificationCompat.Builder b = quizBase(ctx, item, sound)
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
