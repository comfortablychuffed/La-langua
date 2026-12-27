// SPDX-License-Identifier: GPL-3.0-only
// Runs the Android side's plain-Java tests (log file, answer journal, question schedule and order, words
// for why the app ended, which words a stroke picks on the screen, answers typed into a
// notification, the log of typed text) on any JDK, without Android or Gradle: npm run test:java
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const src = 'android/app/src/main/java/org/lalangua/app';
const files = ['AppLog', 'Journal', 'QuizSchedule', 'ExitText', 'Lasso', 'Answer', 'TextLog', 'QuizQueue'].map((n) => join(src, `${n}.java`));
const out = mkdtempSync(join(tmpdir(), 'll-java-'));
try {
  execFileSync('javac', ['-encoding', 'UTF-8', '-Xlint:all', '-Werror', '-d', out, ...files, 'android/app/src/test/java/org/lalangua/app/CoreTest.java'], { stdio: 'inherit' });
  execFileSync('java', ['-Dstdout.encoding=UTF-8', '-cp', out, 'org.lalangua.app.CoreTest'], { stdio: 'inherit' });
} finally {
  rmSync(out, { recursive: true, force: true });
}
