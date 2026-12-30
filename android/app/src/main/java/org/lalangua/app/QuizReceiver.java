// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import androidx.core.app.RemoteInput;
import org.json.JSONObject;

/**
 * Practice notifications without opening the app: the alarm (post the next question), Reveal
 * (show the answer in the same notification), Got it / Missed (to the journal), an answer typed
 * into the notification (checked there), a reply to a text-style message (kept for the app),
 * Weird (that message won't come again), Play (hear the question, for "by ear"), then Another,
 * Rest, Remove and Undo; and setting the alarm again after a restart, an update or a time-zone
 * change.
 */
public class QuizReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        Context ctx = context.getApplicationContext();
        String action = intent.getAction();
        String key = intent.getStringExtra(Quiz.EXTRA_KEY);
        try {
            switch (action) {
                case Quiz.ACTION_ALARM:
                    Quiz.onAlarm(ctx);
                    break;
                case Quiz.ACTION_REVEAL: {
                    JSONObject item = Quiz.reveal(ctx, key);
                    if (aloud(ctx)) say(ctx, item.optString("speakA"));
                    break;
                }
                case Quiz.ACTION_ANSWER:
                    Quiz.answer(ctx, key, intent.getBooleanExtra(Quiz.EXTRA_OK, false));
                    break;
                case Quiz.ACTION_TYPED: {
                    JSONObject item = Quiz.typed(ctx, key, typedText(intent));
                    if (aloud(ctx)) say(ctx, item.optString("speakA"));
                    break;
                }
                case Quiz.ACTION_REPLY:
                    Quiz.reply(ctx, key, typedText(intent));
                    break;
                case Quiz.ACTION_WEIRD:
                    Quiz.weird(ctx, key);
                    break;
                case Quiz.ACTION_PLAY:
                    say(ctx, Quiz.item(ctx, key).optString("speakQ"));
                    break;
                case Quiz.ACTION_SPEAK:
                    say(ctx, Quiz.item(ctx, key).optString("speakA"));
                    break;
                case Quiz.ACTION_ANOTHER:
                    Quiz.another(ctx, key);
                    break;
                case Quiz.ACTION_REST:
                    Quiz.rest(ctx, key, intent.getIntExtra(Quiz.EXTRA_DAYS, 7));
                    break;
                case Quiz.ACTION_REMOVE:
                    Quiz.remove(ctx, key);
                    break;
                case Quiz.ACTION_UNDO:
                    Quiz.undo(ctx, key, intent.getStringExtra(Quiz.EXTRA_WHAT));
                    break;
                case Quiz.ACTION_DISMISS:
                    Quiz.dismissed(ctx, key);
                    break;
                case Intent.ACTION_BOOT_COMPLETED:
                case Intent.ACTION_MY_PACKAGE_REPLACED:
                    Quiz.rearm(ctx);
                    break;
                case Intent.ACTION_TIME_CHANGED:
                case Intent.ACTION_TIMEZONE_CHANGED:
                    Quiz.arm(ctx);
                    break;
                default:
                    break;
            }
        } catch (RuntimeException e) {
            LanguaApp.log(ctx, "Practice notification problem (" + action + "): " + LanguaApp.stack(e));
        }
    }

    /** What was typed in the notification's box. */
    private static String typedText(Intent intent) {
        Bundle b = RemoteInput.getResultsFromIntent(intent);
        CharSequence t = b == null ? null : b.getCharSequence(Quiz.EXTRA_TEXT);
        if (t == null) t = intent.getStringExtra(Quiz.EXTRA_TEXT);
        return t == null ? "" : t.toString();
    }

    /** "Read the answer aloud" is on. */
    private static boolean aloud(Context ctx) {
        return Quiz.schedJson(ctx).optBoolean("speakOnReveal", false);
    }

    /** Speaks text while keeping the receiver alive (Android allows about 10 seconds). */
    private void say(Context ctx, String text) {
        if (text == null || text.isEmpty()) return;
        float rate = (float) Quiz.schedJson(ctx).optDouble("rate", 1.0);
        final PendingResult pr = goAsync();
        final Handler h = new Handler(Looper.getMainLooper());
        final boolean[] finished = { false };
        Runnable done = () -> {
            if (finished[0]) return;
            finished[0] = true;
            try {
                pr.finish();
            } catch (IllegalStateException ignored) {
                // already finished
            }
        };
        h.postDelayed(done, 9000);
        Speech.get(ctx).speak(text, "es", rate, true, done);
    }
}
