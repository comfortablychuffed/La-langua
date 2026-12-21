// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;

/**
 * Checks an answer typed into a notification: "“bill” in Spanish?" -> la cuenta. The same rules
 * as the app's own check (src/core/answer.js): case, spaces and the punctuation around it don't
 * matter; a missing accent still counts as right (with a note); a noun needs its article
 * (practicing the word practices its gender), so "cuenta" alone is "add the article". The
 * question carries the right answers (accept), the word without its article (bare) and the
 * language's articles. Plain Java, so its tests run on any JVM.
 */
final class Answer {
    static final class Result {
        final boolean ok;
        final boolean accent; // right, but for an accent
        final String article; // "" | "missing" | "wrong"
        final String expected;
        final String typed;

        Result(boolean ok, boolean accent, String article, String expected, String typed) {
            this.ok = ok;
            this.accent = accent;
            this.article = article;
            this.expected = expected;
            this.typed = typed;
        }
    }

    private Answer() {}

    /** Lower case, single spaces, without the punctuation around it. */
    static String norm(String s) {
        if (s == null) return "";
        String t = Normalizer.normalize(s, Normalizer.Form.NFC).toLowerCase(Locale.ROOT).replaceAll("[\\s\\u00a0]+", " ");
        t = t.replaceAll("^[\\s\"'“”‘’«»¿¡.,;:!?…()-]+", "").replaceAll("[\\s\"'“”‘’«»¿¡.,;:!?…()-]+$", "");
        return t.trim();
    }

    /** Without accents: "pagué" -> "pague". */
    static String fold(String s) {
        return Normalizer.normalize(s == null ? "" : s, Normalizer.Form.NFD).replaceAll("\\p{M}+", "").toLowerCase(Locale.ROOT);
    }

    static Result check(String typed, List<String> accept, List<String> bare, List<String> articles, boolean needArticle, String expected) {
        String t = norm(typed);
        if (t.isEmpty()) return new Result(false, false, "", expected, t);
        for (String a : accept) if (a.equals(t)) return new Result(true, false, "", expected, t);
        String f = fold(t);
        for (String a : accept) if (fold(a).equals(f)) return new Result(true, true, "", a, t);
        if (needArticle) {
            for (String b : bare) if (fold(b).equals(f)) return new Result(false, false, "missing", expected, t);
            int sp = f.indexOf(' ');
            if (sp > 0 && articles.contains(f.substring(0, sp))) {
                String rest = f.substring(sp + 1);
                for (String b : bare) if (fold(b).equals(rest)) return new Result(false, false, "wrong", expected, t);
            }
        }
        return new Result(false, false, "", expected, t);
    }

    /** The line under the answer: "Right!", "Add the article", "You wrote: ...". */
    static String verdict(Result r) {
        if (r.ok) return r.accent ? "Right — mind the accent: " + r.expected : "Right!";
        if ("missing".equals(r.article)) return "Add the article: " + r.expected;
        if ("wrong".equals(r.article)) return "Other article: " + r.expected;
        return r.typed.isEmpty() ? "Nothing typed" : "You wrote: " + r.typed;
    }
}
