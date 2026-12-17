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
 * Answers given in notifications, kept until the app reads them: "Got it" / "Missed" for each
 * question, with the time. The app grades its cards from these when it opens, then clears
 * them (ack). One line per answer: "<seq>\t<time>\t<ok 1/0/->\t<kind>\t<card>\t<key>".
 * Plain Java, so its tests run on any JVM.
 */
final class Journal {
    static final class Entry {
        final long seq;
        final long time;
        final Boolean ok; // null: dismissed
        final String kind;
        final String card;
        final String key;

        Entry(long seq, long time, Boolean ok, String kind, String card, String key) {
            this.seq = seq;
            this.time = time;
            this.ok = ok;
            this.kind = kind;
            this.card = card;
            this.key = key;
        }
    }

    private final File file;

    Journal(File file) {
        this.file = file;
    }

    synchronized Entry add(long time, Boolean ok, String kind, String card, String key) {
        List<Entry> all = read();
        long seq = all.isEmpty() ? lastSeqHint() + 1 : all.get(all.size() - 1).seq + 1;
        Entry e = new Entry(seq, time, ok, AppLog.clean(kind), AppLog.clean(card), AppLog.clean(key));
        File dir = file.getParentFile();
        if (dir != null && !dir.exists()) dir.mkdirs();
        try (Writer w = new OutputStreamWriter(new FileOutputStream(file, true), StandardCharsets.UTF_8)) {
            w.write(e.seq + "\t" + e.time + "\t" + (ok == null ? "-" : ok ? "1" : "0") + "\t" + e.kind + "\t" + e.card + "\t" + e.key + "\n");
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
                String[] p = s.split("\t", 6);
                if (p.length < 6) continue;
                try {
                    Boolean ok = "-".equals(p[2]) ? null : "1".equals(p[2]);
                    out.add(new Entry(Long.parseLong(p[0]), Long.parseLong(p[1]), ok, p[3], p[4], p[5]));
                } catch (NumberFormatException bad) {
                    // a line cut short: skip it
                }
            }
        } catch (IOException e) {
            // unreadable: what was read
        }
        return out;
    }

    /** Removes the answers up to seq (the app has them now). */
    synchronized void ack(long upTo) {
        List<Entry> keep = new ArrayList<>();
        for (Entry e : read()) if (e.seq > upTo) keep.add(e);
        File tmp = new File(file.getPath() + ".tmp");
        try (Writer w = new OutputStreamWriter(new FileOutputStream(tmp, false), StandardCharsets.UTF_8)) {
            for (Entry e : keep) {
                w.write(e.seq + "\t" + e.time + "\t" + (e.ok == null ? "-" : e.ok ? "1" : "0") + "\t" + e.kind + "\t" + e.card + "\t" + e.key + "\n");
            }
        } catch (IOException ex) {
            tmp.delete();
            return;
        }
        if (!tmp.renameTo(file)) {
            file.delete();
            tmp.renameTo(file);
        }
    }

    // the numbers keep growing after the journal is emptied, so an answer is never applied twice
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
