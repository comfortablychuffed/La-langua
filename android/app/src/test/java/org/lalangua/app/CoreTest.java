// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import java.io.File;
import java.nio.file.Files;
import java.util.Calendar;
import java.util.List;
import java.util.Random;
import java.util.TimeZone;

/**
 * Tests for the plain-Java parts of the Android side (log file, answer journal, question
 * schedule, exit reasons, which words a stroke picks), on any JDK: npm run test:java
 */
public final class CoreTest {
    private static int failures = 0;

    private static void check(boolean ok, String what) {
        if (ok) System.out.println("ok   " + what);
        else {
            failures++;
            System.out.println("FAIL " + what);
        }
    }

    /** Points around an ellipse, like a finger circling: n points, open at the end. */
    private static float[] ellipse(float cx, float cy, float rx, float ry, int n) {
        float[] xy = new float[2 * n];
        for (int i = 0; i < n; i++) {
            double a = 2 * Math.PI * i / n;
            xy[2 * i] = (float) (cx + rx * Math.cos(a));
            xy[2 * i + 1] = (float) (cy + ry * Math.sin(a));
        }
        return xy;
    }

    private static List<String> words(String s) {
        return s.isEmpty() ? java.util.Collections.<String>emptyList() : java.util.Arrays.asList(s.split(","));
    }

    public static void main(String[] args) throws Exception {
        File dir = Files.createTempDirectory("ll-test").toFile();

        // ---- the log keeps its lines across restarts and trims itself
        File logFile = new File(dir, "log.tsv");
        AppLog log = new AppLog(logFile, 50, 2000);
        for (int i = 0; i < 80; i++) log.add(1000 + i, "line " + i + "\twith tab\nand break");
        check(log.all().size() == 50, "log keeps the newest lines");
        AppLog again = new AppLog(logFile, 50, 2000);
        List<AppLog.Line> lines = again.all();
        check(!lines.isEmpty() && lines.get(lines.size() - 1).text.startsWith("line 79"), "log reloads from its file");
        check(!lines.get(0).text.contains("\t"), "log lines have no tabs");
        again.add(5, "after reload");
        check(again.all().get(again.all().size() - 1).n > lines.get(lines.size() - 1).n, "log numbers keep growing");

        // ---- the journal of answers
        File jf = new File(dir, "journal.tsv");
        Journal j = new Journal(jf);
        j.add(100, true, "meaning", "w_1:meaning", "w_1:meaning");
        j.add(200, false, "conj", "", "conj:tener:pret.1s");
        j.add(300, null, "say", "w_2:say", "w_2:say");
        List<Journal.Entry> es = j.read();
        check(es.size() == 3 && es.get(0).ok && !es.get(1).ok && es.get(2).ok == null, "journal reads back answers");
        j.ack(es.get(1).seq);
        check(j.read().size() == 1 && j.read().get(0).seq == 3, "journal ack removes the read answers");
        j.ack(3);
        Journal.Entry next = j.add(400, true, "meaning", "w_3:meaning", "w_3:meaning");
        check(next.seq == 4, "journal numbers keep growing after it's emptied");

        // ---- the schedule
        TimeZone tz = TimeZone.getTimeZone("America/Denver");
        boolean[] all = { true, true, true, true, true, true, true };
        QuizSchedule s = new QuizSchedule(true, 120, 8 * 60, 21 * 60, all, 0);
        Calendar c = Calendar.getInstance(tz);
        c.set(2026, Calendar.DECEMBER, 17, 9, 0, 0);
        long t = s.next(c.getTimeInMillis(), tz, new Random(1), 0.0);
        Calendar r = Calendar.getInstance(tz);
        r.setTimeInMillis(t);
        check(r.get(Calendar.HOUR_OF_DAY) == 11 && r.get(Calendar.MINUTE) == 0, "two hours later inside the window");
        c.set(2026, Calendar.DECEMBER, 17, 20, 30, 0);
        r.setTimeInMillis(s.next(c.getTimeInMillis(), tz, new Random(1), 0.0));
        check(r.get(Calendar.DAY_OF_MONTH) == 18 && r.get(Calendar.HOUR_OF_DAY) == 8, "after hours: next morning");
        boolean[] weekdays = { false, true, true, true, true, true, false };
        QuizSchedule wk = new QuizSchedule(true, 60, 8 * 60, 21 * 60, weekdays, 0);
        c.set(2026, Calendar.DECEMBER, 18, 20, 30, 0); // a Friday evening
        r.setTimeInMillis(wk.next(c.getTimeInMillis(), tz, new Random(2), 0.0));
        check(r.get(Calendar.DAY_OF_WEEK) == Calendar.MONDAY, "weekdays only: Friday evening -> Monday");
        QuizSchedule paused = new QuizSchedule(true, 60, 8 * 60, 21 * 60, all, c.getTimeInMillis() + 3 * 3600000L);
        check(paused.next(c.getTimeInMillis(), tz, new Random(3), 0.0) >= c.getTimeInMillis() + 3 * 3600000L, "pause is respected");
        check(new QuizSchedule(false, 60, 0, 1439, all, 0).next(0, tz, new Random(), 0.1) == -1, "off: no time");
        QuizSchedule night = new QuizSchedule(true, 60, 22 * 60, 6 * 60, all, 0);
        c.set(2026, Calendar.DECEMBER, 17, 23, 0, 0);
        check(night.allowed(c.getTimeInMillis(), tz), "overnight window includes 11 PM");
        long jittered = s.next(1_000_000_000_000L, tz, new Random(7), 0.15);
        check(jittered > 0, "jitter still gives a time");

        // ---- exit reasons
        check(ExitText.stopped(10, 0), "force stop counts as stopped");
        check(!ExitText.stopped(3, 0), "low memory doesn't");
        check(!ExitText.stopped(2, 9), "a plain kill doesn't (alarms stay)");
        check(ExitText.reason(10).contains("Force stop"), "plain words for force stop");

        // ---- Circle to look up: which words a stroke picks
        // two lines of one paragraph, as the screen reader finds them
        List<Lasso.Word> ws = new java.util.ArrayList<>();
        String[] l0 = { "Pintamos", "el", "techo", "del", "salón" };
        float[] x0 = { 0, 110, 150, 260, 320 }, x1 = { 100, 140, 250, 310, 420 };
        for (int i = 0; i < l0.length; i++) ws.add(new Lasso.Word(l0[i], x0[i], 0, x1[i], 40, 0, 0, i));
        ws.add(new Lasso.Word("de", 0, 60, 40, 100, 0, 1, 5));
        ws.add(new Lasso.Word("blanco.", 50, 60, 170, 100, 0, 1, 6));
        ws.add(new Lasso.Word("¿Y", 0, 200, 40, 240, 1, 2, 7));
        ws.add(new Lasso.Word("tú?", 50, 200, 110, 240, 1, 2, 8));
        Lasso.Pick p = Lasso.pick(ws, ellipse(200, 20, 62, 32, 28), 28, 1f);
        check("techo".equals(p.text) && "loop".equals(p.kind), "a circle around a word picks it: " + p.text);
        check("Pintamos el techo del salón de blanco.".equals(p.context), "with its sentence as context: " + p.context);
        p = Lasso.pick(ws, ellipse(180, 20, 82, 34, 32), 32, 1f);
        check("el techo".equals(p.text), "a circle around two words picks both: " + p.text);
        p = Lasso.pick(ws, new float[] { 152, 50, 200, 51, 250, 50, 306, 52 }, 4, 1f);
        check("techo del".equals(p.text) && "line".equals(p.kind), "an underline picks the words above it: " + p.text);
        p = Lasso.pick(ws, new float[] { 322, 20, 360, 21, 400, 19, 418, 20 }, 4, 1f);
        check("salón".equals(p.text), "a line through a word picks it: " + p.text);
        p = Lasso.pick(ws, new float[] { 200, 22 }, 1, 1f);
        check("techo".equals(p.text) && "tap".equals(p.kind), "a tap picks the word under it: " + p.text);
        p = Lasso.pick(ws, new float[] { 600, 600 }, 1, 1f);
        check(p.isEmpty(), "a tap far from words picks nothing");
        p = Lasso.pick(ws, ellipse(55, 220, 75, 34, 30), 30, 1f);
        check("Y tú".equals(p.text), "marks around the picked text go: " + p.text);
        p = Lasso.pick(ws, new float[] { 260, 20, 420, 20, 300, 80, 10, 80 }, 4, 1f);
        check("del salón de blanco".equals(p.text), "a stroke over two lines picks across them: " + p.text);
        List<Lasso.Word> hy = new java.util.ArrayList<>();
        hy.add(new Lasso.Word("una", 0, 0, 60, 40, 0, 0, 0));
        hy.add(new Lasso.Word("pala-", 70, 0, 160, 40, 0, 0, 1));
        hy.add(new Lasso.Word("bra", 0, 50, 60, 90, 0, 1, 2));
        hy.add(new Lasso.Word("nueva.", 70, 50, 170, 90, 0, 1, 3));
        p = Lasso.pick(hy, new float[] { 80, 20, 150, 20, 150, 45, 30, 45, 30, 70 }, 5, 1f);
        check("palabra".equals(p.text), "a word broken at the end of a line is joined: " + p.text);
        check(Lasso.trimPunct("«hola,»").equals("hola") && Lasso.trimPunct("¡Ya!").equals("Ya"), "quotes and marks trimmed");
        check(Lasso.isLoop(ellipse(0, 0, 100, 50, 24), 24, 200, 100, 1f), "an ellipse is a loop");
        check(!Lasso.isLoop(new float[] { 0, 0, 100, 10, 0, 20, 100, 30, 0, 40, 100, 50, 0, 60 }, 7, 100, 60, 1f), "a zigzag isn't");

        // ---- answers typed into a notification: accents forgiven, nouns need their article
        java.util.List<String> accept = java.util.Arrays.asList("la cuenta", "una cuenta");
        java.util.List<String> bare = java.util.Arrays.asList("cuenta");
        java.util.List<String> arts = java.util.Arrays.asList("el", "la", "los", "las", "un", "una", "unos", "unas");
        check(Answer.check(" La cuenta. ", accept, bare, arts, true, "la cuenta").ok, "right, whatever the case and punctuation");
        Answer.Result acc = Answer.check("el camion", java.util.Arrays.asList("el camión", "un camión"), java.util.Arrays.asList("camión"), arts, true, "el camión");
        check(acc.ok && acc.accent && acc.expected.equals("el camión"), "a missing accent is right, with a note");
        check("missing".equals(Answer.check("cuenta", accept, bare, arts, true, "la cuenta").article), "no article: add it");
        check("wrong".equals(Answer.check("el cuenta", accept, bare, arts, true, "la cuenta").article), "the other article");
        check(!Answer.check("la puerta", accept, bare, arts, true, "la cuenta").ok, "another word is wrong");
        check(Answer.verdict(Answer.check("cuenta", accept, bare, arts, true, "la cuenta")).equals("Add the article: la cuenta"), "what the notification says");
        check(Answer.check("¡pagué!", java.util.Arrays.asList("pagué"), java.util.Collections.emptyList(), arts, false, "pagué").ok, "a verb");

        // ---- the text log keeps replies, tabs and line breaks and all, until the app has them
        TextLog tl = new TextLog(new File(dir, "texts.tsv"));
        tl.add(1000, "question", null, "w_1", "pagar", "msg:w_1:0", "p_1", "¿Ya pagaste\tla cuenta?", "Sí,\nya la pagué \\o/");
        tl.add(2000, "type", Boolean.FALSE, "w_2", "", "w_2:say", "", "“bill” in Spanish?", "cuenta");
        List<TextLog.Entry> te = tl.read();
        check(te.size() == 2 && te.get(0).text.equals("Sí,\nya la pagué \\o/") && te.get(0).msg.equals("¿Ya pagaste\tla cuenta?") && te.get(0).ok == null, "a reply comes back as typed");
        check(Boolean.FALSE.equals(te.get(1).ok) && te.get(1).style.equals("type"), "a typed answer, wrong");
        tl.ack(te.get(0).seq);
        check(tl.read().size() == 1, "ack removes what the app has");
        tl.ack(te.get(1).seq);
        check(tl.add(3000, "comment", null, "w", "x", "k", "", "m", "t").seq == te.get(1).seq + 1, "numbers keep growing after it's emptied");

        // ---- the order of questions while the app is closed
        TimeZone den = TimeZone.getTimeZone("America/Denver");
        Calendar eve = Calendar.getInstance(den);
        eve.clear();
        eve.set(2026, Calendar.DECEMBER, 28, 20, 0);
        long now8 = eve.getTimeInMillis();
        long hour = 3600000L;
        long four = now8 + 8 * hour;
        check(QuizQueue.dayEnd(now8, den) == four, "a practice day ends at 4 in the morning");
        check(QuizQueue.dayEnd(now8 + 5 * hour, den) == four && QuizQueue.dayEnd(four, den) == four + 24 * hour, "at 1 in the morning it's still the evening before");
        java.util.List<String> none = java.util.Collections.emptyList();
        String[] abc = { "a", "b", "c" };
        boolean[] cards = new boolean[3];
        check(QuizQueue.pick(new long[] { four, 0, 0 }, abc, cards, now8, none, none, 0, 0, QuizQueue.ANY) == 1, "a word for tomorrow morning is skipped tonight");
        check(QuizQueue.pick(new long[] { four, 0, 0 }, abc, cards, four, none, none, 0, 0, QuizQueue.ANY) == 0, "and asked first once it's morning");
        check(QuizQueue.pick(new long[] { four, four - hour, QuizQueue.NEVER }, abc, cards, now8, none, none, 12, 4, QuizQueue.ANY) == 1, "nothing ready: the one that's soonest");
        check(QuizQueue.pick(new long[] {}, new String[] {}, new boolean[] {}, now8, none, none, 12, 4, QuizQueue.ANY) == -1
            && QuizQueue.pick(new long[] { QuizQueue.NEVER }, new String[] { "a" }, new boolean[1], now8, none, none, 12, 4, QuizQueue.ANY) == -1, "nothing to ask");
        // twenty words, each with two cards: 13 different ones before a word comes back
        java.util.List<String> line = new java.util.ArrayList<>();
        for (int w = 0; w < 20; w++) {
            line.add("w" + w);
            line.add("w" + w);
        }
        java.util.List<String> recent = new java.util.ArrayList<>();
        java.util.List<String> order = new java.util.ArrayList<>();
        java.util.Set<String> missedWords = new java.util.HashSet<>();
        for (int i = 0; i < 40; i++) {
            String[] ws2 = line.toArray(new String[0]);
            int at = QuizQueue.pick(new long[ws2.length], ws2, new boolean[ws2.length], now8, recent, missedWords, 12, 4, QuizQueue.ANY);
            String w = line.remove(at);
            line.add(w);
            missedWords.remove(w);
            recent = QuizQueue.noteAsked(recent, w);
            order.add(w);
            if (i == 20) missedWords.add(w); // missed: it may come back after four others
        }
        int close = 99;
        for (int i = 0; i < order.size(); i++) for (int k = i + 1; k < order.size(); k++) if (order.get(i).equals(order.get(k))) {
            if (i != 20) close = Math.min(close, k - i);
            break;
        }
        check(close >= 13, "twelve other words before a word comes back: closest " + close);
        check(recent.size() == 20, "each word is remembered once");
        check("w_1".equals(QuizQueue.wordOf("w_1", "x")) && "conj:tener".equals(QuizQueue.wordOf("", "conj:tener:pret.1s#2")), "the word a question is about");
        // the same cases as the preview in Settings (src/core/order.js)
        int cases = 0;
        int wrong = 0;
        for (String l : Files.readAllLines(new File("test/fixtures/order.tsv").toPath(), java.nio.charset.StandardCharsets.UTF_8)) {
            String[] f = l.split("\t", -1);
            boolean same = true;
            if (f[0].equals("pick")) {
                String[] its = f[7].isEmpty() ? new String[0] : f[7].split("\\|");
                long[] froms = new long[its.length];
                String[] wds = new String[its.length];
                boolean[] txt = new boolean[its.length];
                for (int i = 0; i < its.length; i++) {
                    String[] it = its[i].split("~", -1);
                    froms[i] = it[0].equals("never") ? QuizQueue.NEVER : Long.parseLong(it[0]);
                    wds[i] = it[1];
                    txt[i] = it[2].equals("1");
                }
                int want = f[4].equals("text") ? QuizQueue.TEXT : f[4].equals("card") ? QuizQueue.CARD : QuizQueue.ANY;
                same = QuizQueue.pick(froms, wds, txt, Long.parseLong(f[1]), words(f[5]), words(f[6]), Integer.parseInt(f[2]), Integer.parseInt(f[3]), want) == Integer.parseInt(f[8]);
            } else if (f[0].equals("mix")) {
                int share = Integer.parseInt(f[1]);
                int mix = Integer.parseInt(f[2]);
                same = QuizQueue.wanted(share, mix) == (f[3].equals("text") ? QuizQueue.TEXT : QuizQueue.CARD) && QuizQueue.nextMix(share, mix, false) == Integer.parseInt(f[4]) && QuizQueue.nextMix(share, mix, true) == Integer.parseInt(f[5]);
            } else if (f[0].equals("again")) {
                QuizQueue.Again g = QuizQueue.after(f[1].equals("1"), Integer.parseInt(f[2]), Long.parseLong(f[3]), f[4].equals("1"), Long.parseLong(f[5]), den);
                String got = g == null ? "none" : g.from + "," + g.need + "," + g.needBy + "," + (g.morning ? 1 : 0) + "," + (g.soon ? 1 : 0);
                same = got.equals(f[6]);
            } else continue;
            cases++;
            if (!same) {
                wrong++;
                if (wrong < 4) System.out.println("     different: " + l);
            }
        }
        check(cases > 500 && wrong == 0, "the phone and the preview agree on " + cases + " recorded cases, " + wrong + " different");
        QuizQueue.Again ag = QuizQueue.after(true, 3, 0, true, now8, den);
        check(ag != null && ag.need == 2 && ag.needBy == four && ag.from == now8 + QuizQueue.SOON && ag.soon, "a new card, right once: two more today");
        ag = QuizQueue.after(false, 2, four, true, now8, den);
        check(ag.need == 2 && ag.soon && ag.morning, "missed: back soon, still two to go");
        ag = QuizQueue.after(true, 1, four, true, now8, den);
        check(ag.from == four && ag.need == 0 && !ag.soon && !ag.morning, "right often enough: back the next morning");
        check(QuizQueue.after(true, ag.need, ag.needBy, ag.morning, four + hour, den) == null, "and that's it until the app says so");
        check(QuizQueue.after(true, 2, four, true, four + hour, den) == null, "its first day over: once is enough");
        check(QuizQueue.after(true, 0, 0, false, now8, den) == null && QuizQueue.after(false, 0, 0, false, now8, den).need == 0, "any other card: only a miss comes back");
        check("w_1:say#2".equals(QuizQueue.againKey("w_1:say")) && "w_1:say#3".equals(QuizQueue.againKey("w_1:say#2")) && "conj:x:pret.1s#2".equals(QuizQueue.againKey("conj:x:pret.1s")), "a question asked again has its own key");

        if (failures > 0) {
            System.out.println(failures + " failed");
            System.exit(1);
        }
        System.out.println("all passed");
    }
}
