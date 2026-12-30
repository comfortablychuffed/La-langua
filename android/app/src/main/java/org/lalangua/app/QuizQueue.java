// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TimeZone;

/**
 * Which practice question comes next while the app is closed, and what becomes of one after it's
 * answered. The rules, with the numbers from Settings (Notification practice): a word waits until
 * so many other words have been asked, whatever it would come back as (its other card, a text that
 * uses it); a missed word waits for fewer; and so many of the questions are texts. A question can
 * also have a time before which it's too soon to ask ("from"). A new card needs its right answers
 * on its first day, and comes back the next morning (as in src/core/srs.js, which works it out
 * again when the app opens). src/core/order.js has the same rules for the preview in Settings;
 * both are tested on test/fixtures/order.tsv. Plain Java, so its tests run on any JVM.
 */
final class QuizQueue {
    /** A question asked again waits at least this long. */
    static final long SOON = 10 * 60000L;
    /** A question that isn't to be asked now. */
    static final long NEVER = Long.MAX_VALUE;
    /** How many asked words are remembered; more than the longest gap in Settings. */
    static final int RECENT_MAX = 40;
    /** A practice day starts at 4 in the morning. */
    private static final int DAY_START_HOUR = 4;

    /** What's wanted next, if the gap allows it. */
    static final int ANY = 0;
    static final int CARD = 1;
    static final int TEXT = 2;

    private QuizQueue() {}

    /** How many other words have been asked since this one (recent: the last one asked first). */
    private static int ago(String word, List<String> recent) {
        int i = word.isEmpty() ? -1 : recent.indexOf(word);
        return i < 0 ? Integer.MAX_VALUE : i;
    }

    /**
     * The next question to ask, or -1 when there's none: the first in the queue whose time has
     * come and whose word has waited for its gap; with too few words for the gap, a smaller one.
     * froms: the time each may be asked from (0: any time; NEVER); words: the word it's about ("":
     * none); texts: it's a text-style message; soon: the words that wait for missGap only. When
     * nothing's time has come, the one whose time comes first, so there's still something to
     * practice.
     */
    static int pick(long[] froms, String[] words, boolean[] texts, long now, List<String> recent, Collection<String> soon, int gap, int missGap, int want) {
        Set<String> ready = new HashSet<>();
        int nameless = 0;
        for (int i = 0; i < froms.length; i++) {
            if (froms[i] > now) continue;
            if (words[i].isEmpty()) nameless++;
            else ready.add(words[i]);
        }
        if (ready.isEmpty() && nameless == 0) return soonest(froms);
        for (int g = Math.min(Math.max(0, gap), ready.size() + nameless - 1); g >= 0; g--) {
            int other = -1;
            for (int i = 0; i < froms.length; i++) {
                if (froms[i] > now) continue;
                int wait = soon.contains(words[i]) ? Math.min(g, missGap) : g;
                if (ago(words[i], recent) < wait) continue;
                if (want == ANY || texts[i] == (want == TEXT)) return i;
                if (other < 0) other = i;
            }
            if (other >= 0) return other;
        }
        return -1;
    }

    private static int soonest(long[] froms) {
        int s = -1;
        for (int i = 0; i < froms.length; i++) if (froms[i] != NEVER && (s < 0 || froms[i] < froms[s])) s = i;
        return s;
    }

    /** The words asked, with this one in front. */
    static List<String> noteAsked(List<String> recent, String word) {
        List<String> l = new ArrayList<>(recent);
        if (word.isEmpty()) return l;
        l.remove(word);
        l.add(0, word);
        while (l.size() > RECENT_MAX) l.remove(l.size() - 1);
        return l;
    }

    /** Whose turn it is. share: how many are texts, in percent; mix: the running balance. */
    static int wanted(int share, int mix) {
        if (share <= 0) return CARD;
        if (share >= 100) return TEXT;
        return mix + share >= 100 ? TEXT : CARD;
    }

    /** The balance after a question: each one adds the texts' share, a text takes 100 away. */
    static int nextMix(int share, int mix, boolean wasText) {
        return Math.max(-150, Math.min(150, mix + share - (wasText ? 100 : 0)));
    }

    /** What becomes of a question after an answer. */
    static final class Again {
        /** Not before this time. */
        final long from;
        /** Right answers a new card still needs today. */
        final int need;
        /** When the card's first day ends (0: not a new card, or its first day is over). */
        final long needBy;
        /** The next morning's check is still to come. */
        final boolean morning;
        /** It's wanted back soon: its word waits for the short gap. */
        final boolean soon;

        Again(long from, int need, long needBy, boolean morning, boolean soon) {
            this.from = from;
            this.need = need;
            this.needBy = needBy;
            this.morning = morning;
            this.soon = soon;
        }
    }

    /**
     * Missed, or right on a new card's first day but not often enough yet: back soon. Right often
     * enough: back the next morning, if that's on. Otherwise null: done until the app says so.
     * need: right answers it needs today (0: not a new card); needBy: when its first day ends (0:
     * it starts with this answer).
     */
    static Again after(boolean ok, int need, long needBy, boolean morning, long now, TimeZone tz) {
        boolean fresh = need > 0;
        long end = !fresh ? 0 : needBy > 0 ? needBy : dayEnd(now, tz);
        boolean firstDay = fresh && now < end;
        if (!ok) return new Again(now + SOON, firstDay ? need : 0, firstDay ? end : 0, firstDay && morning, true);
        if (!firstDay) return null;
        if (need > 1) return new Again(now + SOON, need - 1, end, morning, true);
        return morning ? new Again(end, 0, 0, false, false) : null;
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

    /** The word a question is about: its id, or for a conjugation outside your words, the verb. */
    static String wordOf(String word, String key) {
        if (word != null && !word.isEmpty()) return word;
        String k = key == null ? "" : key;
        int a = k.indexOf(':');
        int b = a < 0 ? -1 : k.indexOf(':', a + 1);
        return b < 0 ? k : k.substring(0, b);
    }
}
