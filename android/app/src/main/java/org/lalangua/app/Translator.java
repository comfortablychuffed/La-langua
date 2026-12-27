// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.RemoteException;
import dev.davidv.translator.ErrorType;
import dev.davidv.translator.ITranslationCallback;
import dev.davidv.translator.ITranslationService;
import dev.davidv.translator.TranslationError;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Natural translations of whole sentences, from Offline Translator (dev.davidv.translator), a
 * separate open-source app that translates on the phone. La Langua hands it the text through
 * Android and gets the translation back; it needs no internet permission for that and still has
 * none.
 *
 * The text goes only to the genuine app: any app could call itself dev.davidv.translator, so its
 * signing certificate is checked first. The connection opens when a translation is asked for and
 * closes a minute after the last one, so the other app doesn't stay in memory.
 */
final class Translator {
    static final String PKG = "dev.davidv.translator";
    /** Where to get it; opened in the browser, only when asked for. */
    static final String PAGE = "https://f-droid.org/packages/dev.davidv.translator/";
    private static final String ACTION = "dev.davidv.translator.ITranslationService";
    // SHA-256 of the certificate its releases are signed with: in its README, in its F-Droid
    // entry (AllowedAPKSigningKeys), and on the 0.9.0 release itself
    private static final String CERT = "2b3806e745d809018a51be58d0635ffc74cc9733439407ab1ed0424a4db3e1fb";
    private static final int MAX_TEXT = 2000;
    private static final int MAX_RESULT = 8000;
    /** The first translation loads the language, which takes a few seconds on an older phone. */
    private static final long TIMEOUT = 25000;
    private static final long KEEP_OPEN = 60000;

    interface Done {
        /** text: the translation, or null with error: missing | fake | language | silent | failed. */
        void done(String text, String error);
    }

    private static final class Job {
        final String text;
        final String from;
        final String to;
        final Done done;
        Runnable timeout;
        boolean over;

        Job(String text, String from, String to, Done done) {
            this.text = text;
            this.from = from;
            this.to = to;
            this.done = done;
        }
    }

    private static Translator instance;

    static synchronized Translator get(Context ctx) {
        if (instance == null) instance = new Translator(ctx.getApplicationContext());
        return instance;
    }

    private final Context ctx;
    private final Handler main = new Handler(Looper.getMainLooper());
    // calls into the other app wait for it, so they stay off the main thread
    private final ExecutorService calls = Executors.newSingleThreadExecutor();
    private final List<Job> waiting = new ArrayList<>(); // until it's connected
    private final List<Job> asked = new ArrayList<>(); // until it answers
    private ITranslationService service;
    private boolean bound;
    private final Runnable close = this::unbind;

    private Translator(Context ctx) {
        this.ctx = ctx;
    }

    // ---- is it there, and is it the real one ---------------------------------------------------

    /** The version installed, or "" when it isn't. */
    static String version(Context ctx) {
        try {
            PackageInfo p = ctx.getPackageManager().getPackageInfo(PKG, 0);
            return p.versionName == null ? "?" : p.versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    /** Signed with the project's own certificate. */
    @SuppressWarnings("deprecation")
    static boolean genuine(Context ctx) {
        PackageManager pm = ctx.getPackageManager();
        byte[] want = new byte[CERT.length() / 2];
        for (int i = 0; i < want.length; i++) want[i] = (byte) Integer.parseInt(CERT.substring(i * 2, i * 2 + 2), 16);
        if (Build.VERSION.SDK_INT >= 28) return pm.hasSigningCertificate(PKG, want, PackageManager.CERT_INPUT_SHA256);
        try {
            Signature[] sigs = pm.getPackageInfo(PKG, PackageManager.GET_SIGNATURES).signatures;
            if (sigs == null || sigs.length != 1) return false;
            return Arrays.equals(want, MessageDigest.getInstance("SHA-256").digest(sigs[0].toByteArray()));
        } catch (PackageManager.NameNotFoundException | NoSuchAlgorithmException e) {
            return false;
        }
    }

    // ---- asking --------------------------------------------------------------------------------

    /** Translates text between two languages ("es", "en"). done is called once, on the main thread. */
    void translate(String text, String from, String to, Done done) {
        main.post(() -> {
            String t = text == null ? "" : text.trim();
            if (t.length() > MAX_TEXT) t = t.substring(0, MAX_TEXT);
            Job job = new Job(t, from, to, done);
            if (t.isEmpty()) {
                finish(job, null, "failed");
                return;
            }
            if (version(ctx).isEmpty()) {
                finish(job, null, "missing");
                return;
            }
            if (!genuine(ctx)) {
                LanguaApp.log(ctx, "Offline Translator isn't signed by its makers: not used");
                finish(job, null, "fake");
                return;
            }
            main.removeCallbacks(close);
            job.timeout = () -> {
                LanguaApp.log(ctx, "Offline Translator didn't answer in time");
                finish(job, null, "silent");
            };
            main.postDelayed(job.timeout, TIMEOUT);
            if (service != null) ask(job);
            else {
                waiting.add(job);
                if (!bound && !bind()) failAll("failed");
            }
        });
    }

    private boolean bind() {
        try {
            bound = ctx.bindService(new Intent(ACTION).setPackage(PKG), connection, Context.BIND_AUTO_CREATE);
            if (!bound) {
                ctx.unbindService(connection);
                LanguaApp.log(ctx, "Offline Translator has nothing to connect to (an old version?)");
            }
        } catch (RuntimeException e) {
            bound = false;
            LanguaApp.log(ctx, "Couldn't connect to Offline Translator: " + e);
        }
        return bound;
    }

    private void unbind() {
        service = null;
        if (!bound) return;
        bound = false;
        try {
            ctx.unbindService(connection);
        } catch (IllegalArgumentException ignored) {
            // already gone
        }
    }

    private void ask(Job job) {
        asked.add(job);
        final ITranslationService s = service;
        calls.execute(() -> {
            try {
                s.translate(job.text, job.from, job.to, new ITranslationCallback.Stub() {
                    @Override
                    public void onTranslationResult(String translatedText) {
                        String r = translatedText == null ? "" : translatedText.trim();
                        String cut = r.length() > MAX_RESULT ? r.substring(0, MAX_RESULT) : r;
                        main.post(() -> finish(job, cut.isEmpty() ? null : cut, cut.isEmpty() ? "failed" : ""));
                    }

                    @Override
                    public void onTranslationError(TranslationError error) {
                        String m = error == null || error.message == null ? "" : error.message;
                        // the language isn't downloaded in it yet ("Language pair es -> en not installed")
                        boolean language = error != null && (error.type == ErrorType.DETECTED_BUT_UNAVAILABLE || error.type == ErrorType.COULD_NOT_DETECT_LANGUAGE || m.contains("not installed"));
                        LanguaApp.log(ctx, "Offline Translator: " + (language ? "the language isn't downloaded" : "couldn't translate") + (m.isEmpty() ? "" : " (" + AppLog.clean(m) + ")"));
                        main.post(() -> finish(job, null, language ? "language" : "failed"));
                    }
                });
            } catch (RemoteException | RuntimeException e) {
                LanguaApp.log(ctx, "Offline Translator stopped: " + e);
                main.post(() -> finish(job, null, "failed"));
            }
        });
    }

    private void finish(Job job, String text, String error) {
        if (job.over) return;
        job.over = true;
        if (job.timeout != null) main.removeCallbacks(job.timeout);
        waiting.remove(job);
        asked.remove(job);
        if (waiting.isEmpty() && asked.isEmpty()) {
            main.removeCallbacks(close);
            main.postDelayed(close, KEEP_OPEN);
        }
        job.done.done(text, error);
    }

    private void failAll(String error) {
        List<Job> all = new ArrayList<>(waiting);
        all.addAll(asked);
        for (Job j : all) finish(j, null, error);
    }

    private final ServiceConnection connection = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName name, IBinder binder) {
            service = ITranslationService.Stub.asInterface(binder);
            List<Job> now = new ArrayList<>(waiting);
            waiting.clear();
            for (Job j : now) ask(j);
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            // it crashed or was stopped; Android connects again by itself when it's back
            service = null;
            for (Job j : new ArrayList<>(asked)) finish(j, null, "failed");
        }

        @Override
        public void onBindingDied(ComponentName name) {
            // it was updated or removed: connect afresh next time
            unbind();
            failAll("failed");
        }

        @Override
        public void onNullBinding(ComponentName name) {
            unbind();
            failAll("failed");
        }
    };
}
