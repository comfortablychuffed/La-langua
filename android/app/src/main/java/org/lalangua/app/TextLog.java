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
import java.util.ArrayList;
import java.util.List;

/**
 * What was typed into notifications, kept until the app reads it: replies to text-style messages
 * ("¿Ya pagaste la cuenta?" -> "Sí, ya la pagué"), and typed answers (to spot mix-ups). Like the
 * answer journal (Journal.java), with text: one line per entry, tab-separated, tabs and line
 * breaks inside escaped. Plain Java, so its tests run on any JVM.
 */
final class TextLog {
    static final class Entry {
        final long seq;
        final long time;
        final String style; // question | comment | type
        final Boolean ok; // typed answers: right or not; replies: null
        final String word;
        final String target;
        final String key;
        final String prompt;
        final String msg;
        final String text;

        Entry(long seq, long time, String style, Boolean ok, String word, String target, String key, String prompt, String msg, String text) {
            this.seq = seq;
            this.time = time;
            this.style = style;
            this.ok = ok;
            this.word = word;
            this.target = target;
            this.key = key;
            this.prompt = prompt;
            this.msg = msg;
            this.text = text;
        }
    }

    private static final int MAX_TEXT = 2000;
    private final File file;

    TextLog(File file) {
        this.file = file;
    }

    static String esc(String s) {
        if (s == null) return "";
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\\') b.append("\\\\");
            else if (c == '\t') b.append("\\t");
            else if (c == '\n') b.append("\\n");
            else if (c == '\r') b.append("\\r");
            else b.append(c);
        }
        return b.toString();
    }

    static String unesc(String s) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\\' && i + 1 < s.length()) {
                char n = s.charAt(++i);
                b.append(n == 't' ? '\t' : n == 'n' ? '\n' : n == 'r' ? '\r' : n);
            } else b.append(c);
        }
        return b.toString();
    }

    private static String cut(String s) {
        return s == null ? "" : s.length() > MAX_TEXT ? s.substring(0, MAX_TEXT) : s;
    }

    private static String line(Entry e) {
        return e.seq + "\t" + e.time + "\t" + esc(e.style) + "\t" + (e.ok == null ? "-" : e.ok ? "1" : "0") + "\t" + esc(e.word) + "\t" + esc(e.target) + "\t" + esc(e.key) + "\t" + esc(e.prompt) + "\t" + esc(e.msg) + "\t" + esc(e.text) + "\n";
    }

    synchronized Entry add(long time, String style, Boolean ok, String word, String target, String key, String prompt, String msg, String text) {
        List<Entry> all = read();
        long seq = all.isEmpty() ? lastSeqHint() + 1 : all.get(all.size() - 1).seq + 1;
        Entry e = new Entry(seq, time, style, ok, word, target, key, prompt, cut(msg), cut(text));
        File dir = file.getParentFile();
        if (dir != null && !dir.exists()) dir.mkdirs();
        try (Writer w = new OutputStreamWriter(new FileOutputStream(file, true), StandardCharsets.UTF_8)) {
            w.write(line(e));
        } catch (IOException ex) {
            return null;
        }
        saveSeqHint(seq);
        return e;
    }

    synchronized List<Entry> read() {
        List<Entry> out = new ArrayList<>();
        if (!file.exists()) return out;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
            String s;
            while ((s = r.readLine()) != null) {
                String[] p = s.split("\t", -1);
                if (p.length < 10) continue;
                try {
                    Boolean ok = "-".equals(p[3]) ? null : "1".equals(p[3]);
                    out.add(new Entry(Long.parseLong(p[0]), Long.parseLong(p[1]), unesc(p[2]), ok, unesc(p[4]), unesc(p[5]), unesc(p[6]), unesc(p[7]), unesc(p[8]), unesc(p[9])));
                } catch (NumberFormatException bad) {
                    // a line cut short: skip it
                }
            }
        } catch (IOException e) {
            // unreadable: what was read
        }
        return out;
    }

    /** Removes the entries up to seq (the app has them now). */
    synchronized void ack(long upTo) {
        List<Entry> keep = new ArrayList<>();
        for (Entry e : read()) if (e.seq > upTo) keep.add(e);
        File tmp = new File(file.getPath() + ".tmp");
        try (Writer w = new OutputStreamWriter(new FileOutputStream(tmp, false), StandardCharsets.UTF_8)) {
            for (Entry e : keep) w.write(line(e));
        } catch (IOException ex) {
            tmp.delete();
            return;
        }
        if (!tmp.renameTo(file)) {
            file.delete();
            tmp.renameTo(file);
        }
    }

    // the numbers keep growing after the log is emptied, so an entry is never applied twice
    private File seqFile() {
        return new File(file.getPath() + ".seq");
    }

    private long lastSeqHint() {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(seqFile()), StandardCharsets.UTF_8))) {
            return Long.parseLong(r.readLine().trim());
        } catch (IOException | RuntimeException e) {
            return 0;
        }
    }

    private void saveSeqHint(long seq) {
        try (Writer w = new OutputStreamWriter(new FileOutputStream(seqFile(), false), StandardCharsets.UTF_8)) {
            w.write(Long.toString(seq));
        } catch (IOException e) {
            // next start counts from the file
        }
    }
}
