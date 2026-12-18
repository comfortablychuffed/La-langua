// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.UUID;

/**
 * "Circle to look up", the parts the rest of the app uses: its settings, whether Android has the
 * service on, and what was circled, waiting for the popup. The service itself (Android 11 and
 * later) is CaptureService.
 */
final class Capture {
    /** The running service, as the rest of the app sees it. */
    interface Running {
        /** Read the settings again. Main thread. */
        void apply();

        /** The popup opened or closed (the bubble hides while it's open). Main thread. */
        void popupChanged();
    }

    static final String PREFS = "capture";
    static final String K_BUBBLE = "bubble";
    static final String K_VOLUME = "volume";
    static final String K_KEY = "volumeKey";
    static final String K_SIDE = "bubbleSide";
    static final String K_Y = "bubbleY";
    static final String SERVICE = "org.lalangua.app.CaptureService";

    static volatile Running running;
    static volatile boolean popupOpen;

    /** Something circled, until the popup takes it. */
    static final class Pending {
        final String text;
        final String context;
        final String imagePath;

        Pending(String text, String context, String imagePath) {
            this.text = text == null ? "" : text;
            this.context = context == null ? "" : context;
            this.imagePath = imagePath == null ? "" : imagePath;
        }
    }

    private static final LinkedHashMap<String, Pending> PENDING = new LinkedHashMap<>();

    private Capture() {}

    static boolean supported() {
        return Build.VERSION.SDK_INT >= 30;
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Whether the service is switched on in Android's accessibility settings. */
    static boolean isEnabled(Context c) {
        String list;
        try {
            list = Settings.Secure.getString(c.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        } catch (RuntimeException e) {
            return false;
        }
        if (list == null || list.isEmpty()) return false;
        ComponentName me = new ComponentName(c.getPackageName(), SERVICE);
        for (String s : list.split(":")) {
            ComponentName cn = ComponentName.unflattenFromString(s.trim());
            if (me.equals(cn)) return true;
        }
        return false;
    }

    /** The settings changed in the app: the running service reads them again. */
    static void settingsChanged() {
        new Handler(Looper.getMainLooper()).post(() -> {
            Running r = running;
            if (r != null) r.apply();
        });
    }

    /** From the popup (main thread): it opened or closed. */
    static void popupShown(boolean shown) {
        popupOpen = shown;
        Running r = running;
        if (r != null) r.popupChanged();
    }

    /** Keeps what was circled for the popup; returns the key the popup asks for it with. */
    static String put(Pending p) {
        String token = UUID.randomUUID().toString();
        synchronized (PENDING) {
            PENDING.put(token, p);
            Iterator<String> it = PENDING.keySet().iterator();
            while (PENDING.size() > 4 && it.hasNext()) {
                it.next();
                it.remove();
            }
        }
        return token;
    }

    /** What was circled, once (null for an unknown key: only the service makes keys). */
    static Pending take(String token) {
        if (token == null) return null;
        synchronized (PENDING) {
            return PENDING.remove(token);
        }
    }
}
