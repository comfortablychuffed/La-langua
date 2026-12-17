// SPDX-License-Identifier: GPL-3.0-only
//
// The app's log. On the phone every line goes to the same file as the Android side's lines
// (Settings, Log), so one export shows the whole story when something goes wrong. Lines name
// the part of the app they come from: app, dict, quiz, listen, import, ui.

const recent = [];
let sink = null;

export function setLogSink(fn) {
  sink = fn;
  for (const l of recent.splice(0)) send(l);
}

function send(l) {
  try {
    sink(l);
  } catch {
    // the log can't log its own failure
  }
}

function write(level, area, text) {
  const line = { level, area, text: String(text), at: Date.now() };
  const out = `[${area}] ${line.text}`;
  if (level === 'error') console.error(out);
  else if (level === 'warn') console.warn(out);
  else console.log(out);
  if (sink) send(line);
  else {
    recent.push(line);
    if (recent.length > 200) recent.shift();
  }
}

export const log = {
  info: (area, text) => write('info', area, text),
  warn: (area, text) => write('warn', area, text),
  error: (area, text) => write('error', area, text),
};

/** Error -> one line with where it happened. */
export function errorText(e) {
  if (!e) return 'unknown error';
  if (typeof e === 'string') return e;
  const where = (e.stack || '').split('\n').slice(1, 3).map((s) => s.trim()).join(' | ');
  return `${e.name || 'Error'}: ${e.message || e}${where ? ` (${where})` : ''}`;
}
