// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.os.Build;
import android.view.View;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import androidx.annotation.RequiresApi;
import java.util.Map;
import java.util.WeakHashMap;

/**
 * Back for a window that isn't an activity (the frozen screen). Android 13 and later send Back
 * to a callback instead of as a key press for apps made for them; older versions send the key,
 * which the view handles itself.
 */
final class BackHook {
    private static final Map<View, Object> HOOKS = new WeakHashMap<>();

    private BackHook() {}

    static void attach(View v, Runnable onBack) {
        if (Build.VERSION.SDK_INT >= 33) Api33.attach(v, onBack);
    }

    static void detach(View v) {
        if (Build.VERSION.SDK_INT >= 33) Api33.detach(v);
    }

    @RequiresApi(33)
    private static final class Api33 {
        static void attach(View v, Runnable onBack) {
            try {
                OnBackInvokedDispatcher d = v.findOnBackInvokedDispatcher();
                if (d == null) return;
                OnBackInvokedCallback cb = onBack::run;
                d.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_OVERLAY, cb);
                HOOKS.put(v, cb);
            } catch (RuntimeException ignored) {
                // no Back callback: the ✕ button still cancels
            }
        }

        static void detach(View v) {
            Object cb = HOOKS.remove(v);
            if (!(cb instanceof OnBackInvokedCallback)) return;
            try {
                OnBackInvokedDispatcher d = v.findOnBackInvokedDispatcher();
                if (d != null) d.unregisterOnBackInvokedCallback((OnBackInvokedCallback) cb);
            } catch (RuntimeException ignored) {
                // the window is gone with it
            }
        }
    }
}
