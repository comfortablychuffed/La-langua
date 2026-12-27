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
 * Weird (that message won't come again), Play (hear the question, for "by ear"), and setting the alarm again after a restart, an update
 * or a time-zone change.
 */
public class QuizReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        Context ctx = context.getApplicationContext();
        String action = intent.getAction();
        try {
            switch (action) {
                case Quiz.ACTION_ALARM:
                    Quiz.onAlarm(ctx);
                    break;
                case Quiz.ACTION_REVEAL: {
                    JSONObject item = Quiz.current(ctx);
                    JSONObject s = Quiz.schedJson(ctx);
                    Notifier.answer(ctx, item, s.optBoolean("sound", true));
                    if (s.optBoolean("speakOnReveal", false)) say(ctx, item.optString("speakA"), (float) s.optDouble("rate", 1.0));
                    break;
                }
                case Quiz.ACTION_ANSWER:
                    Quiz.answer(ctx, intent.getStringExtra(Quiz.EXTRA_KEY), intent.getBooleanExtra(Quiz.EXTRA_OK, false));
                    break;
                case Quiz.ACTION_TYPED:
                    Quiz.typed(ctx, intent.getStringExtra(Quiz.EXTRA_KEY), typedText(intent));
                    break;
                case Quiz.ACTION_REPLY:
                    Quiz.reply(ctx, intent.getStringExtra(Quiz.EXTRA_KEY), typedText(intent));
                    break;
                case Quiz.ACTION_WEIRD:
                    Quiz.weird(ctx, intent.getStringExtra(Quiz.EXTRA_KEY));
                    break;
                case Quiz.ACTION_PLAY:
                    say(ctx, Quiz.current(ctx).optString("speakQ"), (float) Quiz.schedJson(ctx).optDouble("rate", 1.0));
                    break;
                case Quiz.ACTION_SPEAK:
                    say(ctx, Quiz.current(ctx).optString("speakA"), (float) Quiz.schedJson(ctx).optDouble("rate", 1.0));
                    break;
                case Quiz.ACTION_DISMISS:
                    LanguaApp.log(ctx, "Practice question swiped away");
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

    /** Speaks text while keeping the receiver alive (Android allows about 10 seconds). */
    private void say(Context ctx, String text, float rate) {
        if (text == null || text.isEmpty()) return;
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
