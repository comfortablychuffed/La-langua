// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Reading aloud with Android's text-to-speech: Spanish with a Mexican voice when the phone has
 * one (then other Latin American, then any Spanish), English for meanings. One engine for the
 * whole app; requests made before it's ready wait for it.
 */
final class Speech extends UtteranceProgressListener implements TextToSpeech.OnInitListener {
    private static Speech instance;
    private static final String[] SPANISH = { "es-MX", "es-US", "es-419", "es-CO", "es-AR", "es-ES", "es" };
    private static final String[] ENGLISH = { "en-US", "en-GB", "en" };

    private final Context ctx;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<Runnable> pending = new ArrayList<>();
    private final Map<String, Runnable> done = new ConcurrentHashMap<>();
    private TextToSpeech tts;
    private int status = Integer.MIN_VALUE; // not started yet
    private int counter = 0;
    private Locale es;
    private Locale en;

    static synchronized Speech get(Context ctx) {
        if (instance == null) instance = new Speech(ctx.getApplicationContext());
        return instance;
    }

    private Speech(Context ctx) {
        this.ctx = ctx;
        main.post(() -> tts = new TextToSpeech(ctx, this));
    }

    @Override
    public void onInit(int st) {
        status = st;
        if (st == TextToSpeech.SUCCESS) {
            tts.setOnUtteranceProgressListener(this);
            tts.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
            es = pick(SPANISH);
            en = pick(ENGLISH);
            LanguaApp.log(ctx, "Voice ready: Spanish " + (es == null ? "missing" : es.toLanguageTag()) + ", engine " + tts.getDefaultEngine());
        } else {
            LanguaApp.log(ctx, "Text-to-speech didn't start (" + st + ")");
        }
        List<Runnable> run = new ArrayList<>(pending);
        pending.clear();
        for (Runnable r : run) r.run();
    }

    private boolean ready() {
        return status == TextToSpeech.SUCCESS && tts != null;
    }

    /** Runs r on the main thread once the engine has started (or failed). */
    void whenReady(Runnable r) {
        main.post(() -> {
            if (status == Integer.MIN_VALUE) pending.add(r);
            else r.run();
        });
    }

    private Locale pick(String[] tags) {
        Locale best = null;
        for (String t : tags) {
            Locale l = Locale.forLanguageTag(t);
            int a;
            try {
                a = tts.isLanguageAvailable(l);
            } catch (RuntimeException e) {
                continue;
            }
            if (a >= TextToSpeech.LANG_COUNTRY_AVAILABLE) return l;
            if (a >= TextToSpeech.LANG_AVAILABLE && best == null) best = l;
        }
        return best;
    }

    /** Speaks text; onDone runs (on the main thread) when it's finished, stopped, or failed. */
    void speak(String text, String lang, float rate, boolean flush, Runnable onDone) {
        whenReady(() -> {
            if (!ready() || text == null || text.trim().isEmpty()) {
                if (onDone != null) onDone.run();
                return;
            }
            Locale l = "en".equals(lang) ? en : es;
            if (l != null) tts.setLanguage(l);
            tts.setSpeechRate(Math.max(0.3f, Math.min(2f, rate)));
            String id = "u" + (++counter);
            if (onDone != null) done.put(id, onDone);
            int r = tts.speak(text, flush ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, new Bundle(), id);
            if (r != TextToSpeech.SUCCESS) finish(id);
        });
    }

    void stop() {
        whenReady(() -> {
            if (ready()) tts.stop();
            // stopped utterances may not report back: release everyone waiting
            for (String id : new ArrayList<>(done.keySet())) finish(id);
        });
    }

    private void finish(String id) {
        Runnable r = done.remove(id);
        if (r != null) main.post(r);
    }

    @Override
    public void onStart(String id) {}

    @Override
    public void onDone(String id) {
        finish(id);
    }

    @Override
    @Deprecated
    public void onError(String id) {
        finish(id);
    }

    @Override
    public void onError(String id, int errorCode) {
        finish(id);
    }

    @Override
    public void onStop(String id, boolean interrupted) {
        finish(id);
    }

    /** {ok, voice, offline, engine} for the settings screen. */
    interface InfoCallback {
        void info(boolean ok, String voice, boolean offline, String engine);
    }

    void info(String lang, InfoCallback cb) {
        whenReady(() -> {
            if (!ready()) {
                cb.info(false, "", false, "");
                return;
            }
            Locale l = "en".equals(lang) ? en : es;
            if (l == null) {
                cb.info(false, "", false, tts.getDefaultEngine());
                return;
            }
            String name = l.getDisplayName(Locale.US);
            boolean offline = true;
            try {
                tts.setLanguage(l);
                Voice v = tts.getVoice();
                if (v != null) offline = !v.isNetworkConnectionRequired();
            } catch (RuntimeException ignored) {
                // some engines don't report voices
            }
            cb.info(true, name, offline, tts.getDefaultEngine());
        });
    }
}
