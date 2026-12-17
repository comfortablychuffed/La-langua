// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.io.File;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Listening practice that keeps going with the screen off: reads a playlist (word, pause,
 * meaning, example...) with text-to-speech, as a media foreground service with Pause, Next and
 * Stop in its notification. Pauses when another app takes the audio (a call, music).
 */
public class ListenService extends Service implements AudioManager.OnAudioFocusChangeListener {
    static final String ACTION_START = "org.lalangua.app.LISTEN_START";
    static final String ACTION_CONTROL = "org.lalangua.app.LISTEN_CONTROL";

    interface Listener {
        void onState(JSONObject state);
    }

    static volatile Listener listener;
    private static volatile JSONObject lastState = new JSONObject();

    private final Handler main = new Handler(Looper.getMainLooper());
    private JSONArray items = new JSONArray();
    private int index = 0;
    private int seg = 0;
    private int token = 0; // a callback from before a skip is ignored
    private boolean playing = false;
    private boolean loop = false;
    private float rate = 1f;
    private String title = "";
    private PowerManager.WakeLock wake;
    private AudioFocusRequest focus;

    static File playlistFile(Context ctx) {
        return new File(ctx.getFilesDir(), "listen-playlist.json");
    }

    static void start(Context ctx, JSONArray items, float rate, boolean loop, String title) {
        Quiz.writeText(playlistFile(ctx), items.toString());
        Intent i = new Intent(ctx, ListenService.class).setAction(ACTION_START).putExtra("rate", rate).putExtra("loop", loop).putExtra("title", title);
        ContextCompat.startForegroundService(ctx, i);
    }

    static PendingIntent control(Context ctx, String action, int req) {
        Intent i = new Intent(ctx, ListenService.class).setAction(ACTION_CONTROL).putExtra("action", action);
        return PendingIntent.getService(ctx, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void sendControl(Context ctx, String action) {
        Intent i = new Intent(ctx, ListenService.class).setAction(ACTION_CONTROL).putExtra("action", action);
        try {
            ctx.startService(i);
        } catch (RuntimeException e) {
            LanguaApp.log(ctx, "Listening control " + action + " failed: " + e.getMessage());
        }
    }

    static JSONObject state() {
        return lastState;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (ACTION_START.equals(action)) {
            try {
                items = new JSONArray(Quiz.readText(playlistFile(this), "[]"));
            } catch (JSONException e) {
                items = new JSONArray();
            }
            rate = intent.getFloatExtra("rate", 1f);
            loop = intent.getBooleanExtra("loop", false);
            title = intent.getStringExtra("title");
            index = 0;
            seg = 0;
            token++;
            playing = items.length() > 0;
            goForeground();
            LanguaApp.log(this, "Listening: " + items.length() + " words");
            if (playing) {
                hold();
                play();
            } else stopSelf();
        } else if (ACTION_CONTROL.equals(action)) {
            if (items.length() == 0) {
                // started by a stale notification button after the service ended
                goForeground();
                stopSelf();
                return START_NOT_STICKY;
            }
            handle(intent.getStringExtra("action"));
        }
        return START_NOT_STICKY;
    }

    private void goForeground() {
        int type = Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0;
        ServiceCompat.startForeground(this, Notifier.LISTEN_ID, notification(), type);
    }

    private android.app.Notification notification() {
        JSONObject it = items.optJSONObject(Math.min(index, Math.max(0, items.length() - 1)));
        String t = it == null ? title : it.optString("title");
        String s = it == null ? "" : it.optString("sub");
        return Notifier.listening(this, t, s, playing, index, items.length());
    }

    private void refresh() {
        Notifier.notify(this, Notifier.LISTEN_ID, notification());
        emit(false);
    }

    private void handle(String a) {
        if (a == null) return;
        switch (a) {
            case "pause":
                playing = false;
                token++;
                Speech.get(this).stop();
                release();
                refresh();
                break;
            case "resume":
                if (!playing) {
                    playing = true;
                    hold();
                    play();
                }
                break;
            case "next":
                index = Math.min(index + 1, items.length());
                seg = 0;
                token++;
                Speech.get(this).stop();
                if (playing) play();
                else refresh();
                break;
            case "prev":
                index = Math.max(0, index - 1);
                seg = 0;
                token++;
                Speech.get(this).stop();
                if (playing) play();
                else refresh();
                break;
            case "stop":
                stopSelf();
                break;
            default:
                break;
        }
    }

    /** Says the current segment, waits its pause, then the next. */
    private void play() {
        if (!playing) return;
        if (index >= items.length()) {
            if (loop && items.length() > 0) {
                index = 0;
                seg = 0;
            } else {
                emit(true);
                stopSelf();
                return;
            }
        }
        JSONObject it = items.optJSONObject(index);
        JSONArray segs = it == null ? null : it.optJSONArray("segments");
        if (segs == null || seg >= segs.length()) {
            index++;
            seg = 0;
            refresh();
            play();
            return;
        }
        if (seg == 0) refresh();
        JSONObject s = segs.optJSONObject(seg);
        final int my = token;
        final long pause = s == null ? 500 : s.optLong("pause", 800);
        Speech.get(this).speak(s == null ? "" : s.optString("text"), s == null ? "es" : s.optString("lang", "es"), rate, true, () -> main.postDelayed(() -> {
            if (my != token || !playing) return;
            seg++;
            play();
        }, pause));
    }

    private void emit(boolean done) {
        JSONObject o = new JSONObject();
        try {
            JSONObject it = items.optJSONObject(Math.min(index, Math.max(0, items.length() - 1)));
            o.put("playing", playing && !done);
            o.put("index", index);
            o.put("total", items.length());
            o.put("title", it == null ? "" : it.optString("title"));
            o.put("sub", it == null ? "" : it.optString("sub"));
            o.put("done", done);
        } catch (JSONException ignored) {
            // can't happen
        }
        lastState = o;
        Listener l = listener;
        if (l != null) l.onState(o);
    }

    /** Keeps the CPU awake between words with the screen off, and asks for the audio. */
    private void hold() {
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null && (wake == null || !wake.isHeld())) {
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LaLangua:listen");
            wake.acquire(3 * 60 * 60 * 1000L);
        }
        AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (am != null && Build.VERSION.SDK_INT >= 26) {
            focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setOnAudioFocusChangeListener(this)
                .build();
            am.requestAudioFocus(focus);
        }
    }

    private void release() {
        if (wake != null && wake.isHeld()) wake.release();
        AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (am != null && focus != null && Build.VERSION.SDK_INT >= 26) am.abandonAudioFocusRequest(focus);
    }

    @Override
    public void onAudioFocusChange(int change) {
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) main.post(() -> handle("pause"));
    }

    @Override
    public void onDestroy() {
        playing = false;
        token++;
        Speech.get(this).stop();
        release();
        emit(true);
        LanguaApp.log(this, "Listening stopped");
        super.onDestroy();
    }
}
