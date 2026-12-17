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
 * schedule, exit reasons), on any JDK: npm run test:java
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

        if (failures > 0) {
            System.out.println(failures + " failed");
            System.exit(1);
        }
        System.out.println("all passed");
    }
}
