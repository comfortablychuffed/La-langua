// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import java.util.Calendar;
import java.util.List;
import java.util.TimeZone;

/**
 * The order of the practice questions while the app is closed: which one is next, and what
 * happens to one after it's answered. A question can have a time before which it's too soon to
 * ask ("from"). A new card needs a few right answers on its first day, and comes back the next
 * morning (as in src/core/srs.js, which works it out again when the app opens). Plain Java, so
 * its tests run on any JVM.
 */
final class QuizQueue {
    /** A question asked again waits at least this long. */
    static final long SOON = 10 * 60000L;
    /** A practice day starts at 4 in the morning. */
    private static final int DAY_START_HOUR = 4;

    private QuizQueue() {}

    /**
     * The next question to ask: from pos on (and around), the first whose time has come. When
     * none has, the one whose time comes first, so there's still something to practice.
     * froms: the time each may be asked from (0: any time; Long.MAX_VALUE: never). -1: nothing.
     */
    static int next(long[] froms, int pos, long now) {
        int soonest = -1;
        for (int i = 0; i < froms.length; i++) {
            int at = (pos + i) % froms.length;
            if (froms[at] == Long.MAX_VALUE) continue;
            if (froms[at] <= now) return at;
            if (soonest < 0 || froms[at] < froms[soonest]) soonest = at;
        }
        return soonest;
    }

    /**
     * Puts the question at index at in front of the ones still waiting for their turn (which start
     * at pos), so they come next. Returns the new pos, just after it.
     */
    static <T> int take(List<T> q, int at, int pos) {
        int to = at < pos ? pos - 1 : pos;
        q.add(to, q.remove(at));
        return to + 1;
    }

    /** What becomes of a question after an answer. */
    static final class Again {
        /** Not before this time. */
        final long from;
        /** After this many other questions. */
        final int after;
        /** Right answers a new card still needs today. */
        final int need;
        /** When the card's first day ends (0: not a new card, or its first day is over). */
        final long needBy;
        /** The next morning's check is still to come. */
        final boolean morning;

        Again(long from, int after, int need, long needBy, boolean morning) {
            this.from = from;
            this.after = after;
            this.need = need;
            this.needBy = needBy;
            this.morning = morning;
        }
    }

    /**
     * Missed: back after three others. Right, on a new card's first day, but not often enough yet:
     * back after one other. Right often enough: back the next morning, if that's on. Otherwise
     * null: done until the app says so. need: right answers it needs today (0: not a new card);
     * needBy: when its first day ends (0: it starts with this answer).
     */
    static Again after(boolean ok, int need, long needBy, boolean morning, long now, TimeZone tz) {
        boolean fresh = need > 0;
        long end = !fresh ? 0 : needBy > 0 ? needBy : dayEnd(now, tz);
        boolean firstDay = fresh && now < end;
        if (!ok) return new Again(now + SOON, 3, firstDay ? need : 0, firstDay ? end : 0, firstDay && morning);
        if (!firstDay) return null;
        if (need > 1) return new Again(now + SOON, 1, need - 1, end, morning);
        return morning ? new Again(end, 0, 0, 0, false) : null;
    }

    /** The next 4 in the morning: when the practice day of this time ends. */
    static long dayEnd(long now, TimeZone tz) {
        Calendar c = Calendar.getInstance(tz);
        c.setTimeInMillis(now);
        if (c.get(Calendar.HOUR_OF_DAY) >= DAY_START_HOUR) c.add(Calendar.DAY_OF_MONTH, 1);
        c.set(Calendar.HOUR_OF_DAY, DAY_START_HOUR);
        c.set(Calendar.MINUTE, 0);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        return c.getTimeInMillis();
    }

    /** "w_1:meaning" asked again is "w_1:meaning#2", then "#3": told apart from the answered one. */
    static String againKey(String key) {
        String k = key == null ? "" : key;
        int h = k.lastIndexOf('#');
        if (h > 0) {
            try {
                return k.substring(0, h) + "#" + (Integer.parseInt(k.substring(h + 1)) + 1);
            } catch (NumberFormatException ignored) {
                // part of the word: number it like the rest
            }
        }
        return k + "#2";
    }
}
