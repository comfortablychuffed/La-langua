// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.app.ActivityManager;
import android.app.Application;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import java.io.File;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Runs first on every start of the app (the screens, the popup, a notification button or the
 * listening service): opens the log, catches crashes into it, notes why Android ended the last
 * run, and sets up the notification channels.
 */
public class LanguaApp extends Application {
    static final String PREFS = "lalangua";
    private static final String P_EXIT_SEEN = "exitSeen";
    private static final String P_EXITS = "exits";
    private static AppLog appLog;
    private static final SimpleDateFormat CLOCK = new SimpleDateFormat("EEE d MMM HH:mm:ss", Locale.US);

    @Override
    public void onCreate() {
        super.onCreate();
        installCrashHandler();
        log(this, "App process started (" + version(this) + ", Android " + Build.VERSION.RELEASE + ", " + Build.MANUFACTURER + " " + Build.MODEL + ")");
        noteExitReasons();
        Notifier.channels(this);
    }

    static synchronized AppLog log(Context ctx) {
        if (appLog == null) appLog = new AppLog(new File(ctx.getApplicationContext().getFilesDir(), "log.tsv"), 3000, 1_500_000);
        return appLog;
    }

    static void log(Context ctx, String text) {
        log(ctx).add(System.currentTimeMillis(), text);
    }

    /** The app's version name (0.1.0). */
    static String version(Context ctx) {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String stack(Throwable e) {
        StringWriter sw = new StringWriter();
        e.printStackTrace(new PrintWriter(sw));
        String s = sw.toString();
        return s.length() > 3000 ? s.substring(0, 3000) : s;
    }

    private void installCrashHandler() {
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        final Context ctx = this;
        Thread.setDefaultUncaughtExceptionHandler((thread, e) -> {
            try {
                log(ctx, "CRASH in " + thread.getName() + ": " + stack(e));
            } catch (Throwable ignored) {
                // the crash itself matters more
            }
            if (previous != null) previous.uncaughtException(thread, e);
        });
    }

    /** Why Android ended the app's runs since the last start (Android 11 and later), into the log. */
    private void noteExitReasons() {
        if (Build.VERSION.SDK_INT < 30) return;
        try {
            ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
            if (am == null) return;
            SharedPreferences p = prefs(this);
            long seen = p.getLong(P_EXIT_SEEN, 0);
            List<ApplicationExitInfo> exits = am.getHistoricalProcessExitReasons(getPackageName(), 0, seen == 0 ? 0 : 10);
            long newest = seen;
            JSONArray kept = new JSONArray(p.getString(P_EXITS, "[]"));
            for (int i = exits.size() - 1; i >= 0; i--) { // oldest first
                ApplicationExitInfo e = exits.get(i);
                if (e.getTimestamp() <= seen) continue;
                newest = Math.max(newest, e.getTimestamp());
                String desc = e.getDescription();
                String text = ExitText.reason(e.getReason())
                    + (desc != null && !desc.isEmpty() ? " (" + desc + ")" : "")
                    + "; the app was " + ExitText.importance(e.getImportance());
                boolean stopped = ExitText.stopped(e.getReason(), e.getStatus());
                log(this, "Last run ended " + CLOCK.format(new Date(e.getTimestamp())) + ": " + text);
                JSONObject o = new JSONObject();
                o.put("at", e.getTimestamp());
                o.put("reason", e.getReason());
                o.put("text", text);
                o.put("stopped", stopped);
                kept.put(o);
            }
            // keep the last 12
            JSONArray trimmed = new JSONArray();
            for (int i = Math.max(0, kept.length() - 12); i < kept.length(); i++) trimmed.put(kept.get(i));
            p.edit().putLong(P_EXIT_SEEN, newest).putString(P_EXITS, trimmed.toString()).apply();
        } catch (RuntimeException | JSONException e) {
            log(this, "Couldn't read why the last run ended: " + e);
        }
    }

    /** The recorded ends of runs, newest first. */
    static JSONArray exits(Context ctx) {
        try {
            JSONArray a = new JSONArray(prefs(ctx).getString(P_EXITS, "[]"));
            JSONArray out = new JSONArray();
            for (int i = a.length() - 1; i >= 0; i--) out.put(a.get(i));
            return out;
        } catch (JSONException e) {
            return new JSONArray();
        }
    }
}
