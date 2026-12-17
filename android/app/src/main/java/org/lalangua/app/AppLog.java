// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;

/**
 * The app's log, in a file so it outlives the app being stopped: after Android ends the app,
 * the next start still shows what happened before. The screens (JavaScript) and the Android
 * side write to the same file, so one export tells the whole story.
 *
 * One line per entry: "<n>\t<time ms>\t<text>". Text holds no tab or line break. When the file
 * grows past maxBytes it is written again with only the newest lines. Plain Java, so its tests
 * run on any JVM.
 */
final class AppLog {
    static final class Line {
        final long n;
        final long time;
        final String text;

        Line(long n, long time, String text) {
            this.n = n;
            this.time = time;
            this.text = text;
        }
    }

    private final File file;
    private final int keep;
    private final long maxBytes;
    private final ArrayDeque<Line> lines = new ArrayDeque<>();
    private long last;

    AppLog(File file, int keep, long maxBytes) {
        this.file = file;
        this.keep = keep;
        this.maxBytes = maxBytes;
        load();
    }

    /** Adds a line and writes it before returning, so a crash right after can't lose it. */
    synchronized Line add(long time, String text) {
        Line l = new Line(++last, time, clean(text));
        lines.addLast(l);
        while (lines.size() > keep) lines.removeFirst();
        if (file.length() > maxBytes) rewrite();
        else append(l);
        return l;
    }

    synchronized List<Line> all() {
        return new ArrayList<>(lines);
    }

    synchronized void clear() {
        lines.clear();
        file.delete();
    }

    static String clean(String s) {
        if (s == null) return "";
        String t = s.replace('\t', ' ').replace('\r', ' ').replace('\n', ' ');
        return t.length() > 4000 ? t.substring(0, 4000) + "…" : t;
    }

    private void load() {
        if (!file.exists()) return;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
            String s;
            while ((s = r.readLine()) != null) {
                String[] p = s.split("\t", 3);
                if (p.length < 3) continue;
                long n;
                long t;
                try {
                    n = Long.parseLong(p[0]);
                    t = Long.parseLong(p[1]);
                } catch (NumberFormatException bad) {
                    continue; // a line cut short when the app was ended mid-write
                }
                if (n <= last) continue;
                last = n;
                lines.addLast(new Line(n, t, p[2]));
                if (lines.size() > keep) lines.removeFirst();
            }
        } catch (IOException e) {
            // unreadable: keep what was read
        }
    }

    private void append(Line l) {
        File dir = file.getParentFile();
        if (dir != null && !dir.exists()) dir.mkdirs();
        try (Writer w = new OutputStreamWriter(new FileOutputStream(file, true), StandardCharsets.UTF_8)) {
            w.write(l.n + "\t" + l.time + "\t" + l.text + "\n");
        } catch (IOException e) {
            // storage full: the line is still in memory
        }
    }

    private void rewrite() {
        File tmp = new File(file.getPath() + ".tmp");
        try (Writer w = new OutputStreamWriter(new FileOutputStream(tmp, false), StandardCharsets.UTF_8)) {
            for (Line l : lines) w.write(l.n + "\t" + l.time + "\t" + l.text + "\n");
        } catch (IOException e) {
            tmp.delete();
            return;
        }
        if (!tmp.renameTo(file)) {
            file.delete();
            tmp.renameTo(file);
        }
    }
}
