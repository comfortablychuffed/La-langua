// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * Which words on the screen a finger stroke picks: a loop around them (a circle), a line through
 * or under them (highlight, underline, scribble), or a tap on one. Coordinates are pixels of the
 * screen picture. Plain Java, so it is tested without a phone (npm run test:java).
 */
final class Lasso {
    /** A word the text reader found: its box, its line and paragraph (block), and its place in reading order. */
    static final class Word {
        final String text;
        final float l;
        final float t;
        final float r;
        final float b;
        final int block;
        final int line;
        final int index;

        Word(String text, float l, float t, float r, float b, int block, int line, int index) {
            this.text = text == null ? "" : text;
            this.l = l;
            this.t = t;
            this.r = r;
            this.b = b;
            this.block = block;
            this.line = line;
            this.index = index;
        }

        float h() {
            return b - t;
        }
    }

    /** What a stroke picked: the words in reading order, their text, the sentence they are in, the area they cover. */
    static final class Pick {
        final List<Word> words;
        final String text;
        final String context;
        /** tap, loop or line */
        final String kind;
        final float l;
        final float t;
        final float r;
        final float b;

        Pick(List<Word> words, String text, String context, String kind) {
            this.words = words;
            this.text = text;
            this.context = context;
            this.kind = kind;
            float l = Float.MAX_VALUE, t = Float.MAX_VALUE, r = -Float.MAX_VALUE, b = -Float.MAX_VALUE;
            for (Word w : words) {
                l = Math.min(l, w.l);
                t = Math.min(t, w.t);
                r = Math.max(r, w.r);
                b = Math.max(b, w.b);
            }
            this.l = words.isEmpty() ? 0 : l;
            this.t = words.isEmpty() ? 0 : t;
            this.r = words.isEmpty() ? 0 : r;
            this.b = words.isEmpty() ? 0 : b;
        }

        boolean isEmpty() {
            return words.isEmpty() || text.isEmpty();
        }
    }

    /** The longest sentence kept as "found in" with a word. */
    static final int MAX_CONTEXT = 240;

    private Lasso() {}

    /**
     * The words the stroke picks. xy holds the stroke's points (x0, y0, x1, y1, ...), n of them;
     * dp is pixels per density-independent pixel (a finger's slop scales with it).
     */
    static Pick pick(List<Word> all, float[] xy, int n, float dp) {
        if (n <= 0 || all == null || all.isEmpty()) return new Pick(Collections.emptyList(), "", "", "none");
        float minX = Float.MAX_VALUE, minY = Float.MAX_VALUE, maxX = -Float.MAX_VALUE, maxY = -Float.MAX_VALUE;
        float length = 0;
        for (int i = 0; i < n; i++) {
            float x = xy[2 * i], y = xy[2 * i + 1];
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
            if (i > 0) length += dist(xy[2 * i - 2], xy[2 * i - 1], x, y);
        }
        float w = maxX - minX, h = maxY - minY;
        String kind;
        List<Word> got;
        if (length < 14 * dp && Math.max(w, h) < 14 * dp) {
            kind = "tap";
            got = tapped(all, xy[2 * n - 2], xy[2 * n - 1], dp);
        } else if (isLoop(xy, n, w, h, dp)) {
            kind = "loop";
            got = inside(all, xy, n);
            if (got.isEmpty()) got = crossed(all, xy, n, dp);
        } else {
            kind = "line";
            got = crossed(all, xy, n, dp);
            if (got.isEmpty()) got = underlined(all, xy, n, dp);
        }
        Collections.sort(got, (a, b) -> Integer.compare(a.index, b.index));
        String text = join(got);
        return new Pick(got, text, text.isEmpty() ? "" : context(all, got, text), kind);
    }

    /** A stroke that comes back near where it started around an area (not a scribble that folds on itself). */
    static boolean isLoop(float[] xy, int n, float w, float h, float dp) {
        if (n < 6 || w < 12 * dp || h < 8 * dp) return false;
        float gap = dist(xy[0], xy[1], xy[2 * n - 2], xy[2 * n - 1]);
        if (gap > Math.max(0.4f * Math.max(w, h), 28 * dp)) return false;
        double area = 0;
        for (int i = 0; i < n; i++) {
            int j = (i + 1) % n;
            area += (double) xy[2 * i] * xy[2 * j + 1] - (double) xy[2 * j] * xy[2 * i + 1];
        }
        return Math.abs(area / 2) > 0.25 * w * h;
    }

    /** Words at least half inside the loop. */
    static List<Word> inside(List<Word> all, float[] xy, int n) {
        List<Word> out = new ArrayList<>();
        for (Word w : all) {
            int in = 0, total = 0;
            for (int gx = 0; gx < 4; gx++) {
                for (int gy = 0; gy < 3; gy++) {
                    float px = w.l + (w.r - w.l) * (0.125f + gx * 0.25f);
                    float py = w.t + (w.b - w.t) * (1 / 6f + gy / 3f);
                    total++;
                    if (contains(xy, n, px, py)) in++;
                }
            }
            if (in * 2 >= total) out.add(w);
        }
        return out;
    }

    /** Words the stroke passes over. */
    static List<Word> crossed(List<Word> all, float[] xy, int n, float dp) {
        List<Word> out = new ArrayList<>();
        float padX = 3 * dp, padY = 2 * dp;
        float[] p = dense(xy, n, 3 * dp);
        for (Word w : all) {
            for (int i = 0; i < p.length; i += 2) {
                if (p[i] >= w.l - padX && p[i] <= w.r + padX && p[i + 1] >= w.t - padY && p[i + 1] <= w.b + padY) {
                    out.add(w);
                    break;
                }
            }
        }
        return out;
    }

    /** Words the stroke runs under (an underline): for each point, the nearest line just above it. */
    static List<Word> underlined(List<Word> all, float[] xy, int n, float dp) {
        List<Word> out = new ArrayList<>();
        float[] p = dense(xy, n, 3 * dp);
        for (int i = 0; i < p.length; i += 2) {
            Word best = null;
            float bestGap = Float.MAX_VALUE;
            for (Word w : all) {
                if (p[i] < w.l - 2 * dp || p[i] > w.r + 2 * dp) continue;
                float gap = p[i + 1] - w.b;
                if (gap < -0.2f * w.h() || gap > Math.max(0.9f * w.h(), 10 * dp)) continue;
                if (gap < bestGap) {
                    bestGap = gap;
                    best = w;
                }
            }
            if (best != null && !out.contains(best)) out.add(best);
        }
        return out;
    }

    /** The word under a tap, or the nearest one within a finger's width. */
    static List<Word> tapped(List<Word> all, float x, float y, float dp) {
        Word best = null;
        float bestD = 24 * dp;
        for (Word w : all) {
            float dx = Math.max(Math.max(w.l - x, 0), x - w.r);
            float dy = Math.max(Math.max(w.t - y, 0), y - w.b);
            float d = (float) Math.sqrt(dx * dx + dy * dy);
            if (d < bestD || (d == 0 && bestD == 0 && best != null && area(w) < area(best))) {
                bestD = d;
                best = w;
            }
        }
        List<Word> out = new ArrayList<>();
        if (best != null) out.add(best);
        return out;
    }

    /** The picked words as text: a word broken at the end of a line ("pala-" "bra") is joined again. */
    static String join(List<Word> ws) {
        StringBuilder sb = new StringBuilder();
        Word prev = null;
        for (Word w : ws) {
            if (prev != null) appendGap(sb, prev, w);
            sb.append(w.text);
            prev = w;
        }
        return trimPunct(sb.toString());
    }

    private static void appendGap(StringBuilder sb, Word prev, Word w) {
        int len = sb.length();
        boolean newLine = prev.block != w.block || prev.line != w.line;
        if (newLine && len > 1 && sb.charAt(len - 1) == '-' && Character.isLetter(sb.charAt(len - 2))
                && !w.text.isEmpty() && Character.isLowerCase(w.text.codePointAt(0))) {
            sb.setLength(len - 1);
        } else {
            sb.append(' ');
        }
    }

    /** Quotes, brackets and sentence marks around the whole text go; the ones inside stay. */
    static String trimPunct(String s) {
        int a = 0, z = s.length();
        while (a < z && !Character.isLetterOrDigit(s.codePointAt(a))) a += Character.charCount(s.codePointAt(a));
        while (z > a && !Character.isLetterOrDigit(s.codePointBefore(z))) z -= Character.charCount(s.codePointBefore(z));
        return s.substring(a, z).replaceAll("\\s+", " ").trim();
    }

    /** The sentence the first picked word is in (from its paragraph), or "" if it adds nothing. */
    static String context(List<Word> all, List<Word> got, String picked) {
        if (got.isEmpty()) return "";
        Word first = got.get(0);
        StringBuilder sb = new StringBuilder();
        int start = -1;
        Word prev = null;
        for (Word w : all) {
            if (w.block != first.block) continue;
            if (prev != null) appendGap(sb, prev, w);
            if (w == first) start = sb.length();
            sb.append(w.text);
            prev = w;
        }
        if (start < 0) return "";
        String para = sb.toString();
        int s = start;
        while (s > 0 && !(isEnd(para.charAt(s - 1)) || (s > 1 && Character.isWhitespace(para.charAt(s - 1)) && isEnd(para.charAt(s - 2))))) s--;
        int e = start;
        while (e < para.length() && !isEnd(para.charAt(e))) e++;
        while (e < para.length() && isEnd(para.charAt(e))) e++;
        String sentence = para.substring(s, e).trim();
        if (sentence.length() > MAX_CONTEXT) {
            int at = Math.max(0, start - s - MAX_CONTEXT / 2);
            int to = Math.min(sentence.length(), at + MAX_CONTEXT);
            while (at > 0 && !Character.isWhitespace(sentence.charAt(at - 1))) at++;
            while (to < sentence.length() && to > at && !Character.isWhitespace(sentence.charAt(to - 1))) to--;
            sentence = (at > 0 ? "…" : "") + sentence.substring(at, to).trim() + (to < sentence.length() ? "…" : "");
        }
        if (trimPunct(sentence).toLowerCase(Locale.ROOT).equals(picked.toLowerCase(Locale.ROOT))) return "";
        return sentence;
    }

    private static boolean isEnd(char c) {
        return c == '.' || c == '!' || c == '?' || c == '…';
    }

    /** Even-odd test: is the point inside the polygon the stroke makes (closed from its end back to its start)? */
    static boolean contains(float[] xy, int n, float x, float y) {
        boolean in = false;
        for (int i = 0, j = n - 1; i < n; j = i++) {
            float xi = xy[2 * i], yi = xy[2 * i + 1], xj = xy[2 * j], yj = xy[2 * j + 1];
            if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) in = !in;
        }
        return in;
    }

    /** The stroke's points with more in between, no more than step apart. */
    static float[] dense(float[] xy, int n, float step) {
        List<Float> out = new ArrayList<>();
        out.add(xy[0]);
        out.add(xy[1]);
        for (int i = 1; i < n; i++) {
            float x0 = xy[2 * i - 2], y0 = xy[2 * i - 1], x1 = xy[2 * i], y1 = xy[2 * i + 1];
            int parts = Math.max(1, (int) Math.ceil(dist(x0, y0, x1, y1) / Math.max(step, 0.5f)));
            for (int k = 1; k <= parts; k++) {
                out.add(x0 + (x1 - x0) * k / parts);
                out.add(y0 + (y1 - y0) * k / parts);
            }
        }
        float[] a = new float[out.size()];
        for (int i = 0; i < a.length; i++) a[i] = out.get(i);
        return a;
    }

    private static float area(Word w) {
        return (w.r - w.l) * (w.b - w.t);
    }

    private static float dist(float x0, float y0, float x1, float y1) {
        float dx = x1 - x0, dy = y1 - y0;
        return (float) Math.sqrt(dx * dx + dy * dy);
    }
}
