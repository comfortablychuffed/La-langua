// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import java.util.Calendar;
import java.util.Random;
import java.util.TimeZone;

/**
 * When the next practice question comes: about every everyMin minutes (a little earlier or
 * later each time, so it never feels like a timer), only between startMin and endMin
 * (minutes after midnight) on the chosen days, and not while paused. Plain Java, so its tests
 * run on any JVM.
 */
final class QuizSchedule {
    final boolean on;
    final int everyMin;
    final int startMin;
    final int endMin;
    final boolean[] days; // Sunday first
    final long pausedUntil;

    QuizSchedule(boolean on, int everyMin, int startMin, int endMin, boolean[] days, long pausedUntil) {
        this.on = on;
        this.everyMin = Math.max(15, everyMin);
        this.startMin = clampMin(startMin);
        this.endMin = clampMin(endMin);
        this.days = days != null && days.length == 7 ? days : new boolean[] { true, true, true, true, true, true, true };
        this.pausedUntil = pausedUntil;
    }

    private static int clampMin(int m) {
        return Math.max(0, Math.min(24 * 60 - 1, m));
    }

    boolean anyDay() {
        for (boolean d : days) if (d) return true;
        return false;
    }

    /** True when a question may be shown at this time. */
    boolean allowed(long time, TimeZone tz) {
        if (!on || !anyDay() || time < pausedUntil) return false;
        Calendar c = Calendar.getInstance(tz);
        c.setTimeInMillis(time);
        if (!days[c.get(Calendar.DAY_OF_WEEK) - 1]) return false;
        int m = c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE);
        if (startMin <= endMin) return m >= startMin && m < endMin;
        return m >= startMin || m < endMin; // overnight window
    }

    /** The next time after now, or -1 when off. jitter: 0.15 = up to 15% earlier or later. */
    long next(long now, TimeZone tz, Random rnd, double jitter) {
        if (!on || !anyDay()) return -1;
        double spread = 1 + (rnd.nextDouble() * 2 - 1) * jitter;
        long t = Math.max(now, pausedUntil) + Math.round(everyMin * 60000L * spread);
        for (int i = 0; i < 400; i++) {
            if (allowed(t, tz)) return t;
            // the start of the window: today if still ahead, else the next day; plus a few minutes
            Calendar c = Calendar.getInstance(tz);
            c.setTimeInMillis(t);
            Calendar s = (Calendar) c.clone();
            s.set(Calendar.HOUR_OF_DAY, startMin / 60);
            s.set(Calendar.MINUTE, startMin % 60);
            s.set(Calendar.SECOND, 0);
            s.set(Calendar.MILLISECOND, 0);
            if (!s.after(c)) s.add(Calendar.DAY_OF_MONTH, 1);
            t = s.getTimeInMillis() + (long) (rnd.nextDouble() * Math.min(20, everyMin / 3.0) * 60000L);
        }
        return -1;
    }
}
