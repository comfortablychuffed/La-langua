// SPDX-License-Identifier: GPL-3.0-only
//
// Listening: pick a list and what to hear, press Play, put the phone away. The Android side
// keeps reading with the screen off, with Pause and Next in its notification.

import { esc, icon, onAct } from './dom.js';
import { buildPlaylist } from '../core/listen.js';
import { SMART } from '../core/library.js';
import { log, errorText } from '../core/log.js';

export function listenScreen(app, { listId } = {}) {
  const lib = app.lib;
  let player = { playing: false, index: 0, total: 0, title: '', sub: '' };
  app.page('Listen', (view, page) => {
    if (listId) lib.setSettings({ listen: { listId } });
    const draw = () => {
      const s = lib.settings().listen;
      const lists = [...['all', 'due', 'struggling', 'new'].map((id) => ({ id, name: SMART[id] })), ...lib.lists()];
      const active = player.total > 0;
      view.innerHTML = `
        <div class="card player">
          <div class="pill">${active ? `${Math.min(player.index + 1, player.total)} / ${player.total}` : 'Ready'}</div>
          <div class="now">${esc(active ? player.title || '' : 'Press play')}</div>
          <div class="muted">${esc(active ? player.sub || '' : 'Words, then their meaning, then an example. Works with the screen off.')}</div>
          <div class="controls">
            <button class="iconbtn" data-act="prev" aria-label="Back">${icon('prev')}</button>
            <button class="iconbtn play" data-act="${player.playing ? 'pause' : 'play'}" aria-label="${player.playing ? 'Pause' : 'Play'}">${icon(player.playing ? 'pause' : 'play')}</button>
            <button class="iconbtn" data-act="next" aria-label="Next">${icon('next')}</button>
          </div>
          ${active ? `<button class="btn ghost" data-act="stop" style="margin-top:10px">${icon('stop', 'sm')} Stop</button>` : ''}
        </div>
        <div class="card"><h3>Words from</h3><select class="input" data-key="listId">${lists.map((l) => `<option value="${esc(l.id)}" ${s.listId === l.id ? 'selected' : ''}>${esc(l.name)} (${lib.listWords(l.id).length})</option>`).join('')}</select>
          <h3>Order</h3><div class="chips">${[['due', 'Due first'], ['recent', 'Newest'], ['shuffle', 'Shuffled']].map(([v, t]) => `<button class="chip${s.order === v ? ' on' : ''}" data-act="order" data-v="${v}">${t}</button>`).join('')}</div>
          <h3>What you hear</h3>
          <label class="row" style="margin:8px 0"><span class="grow">The meaning in English</span><span class="switch"><input type="checkbox" data-key="english" ${s.english ? 'checked' : ''}><span></span></span></label>
          <label class="row" style="margin:8px 0"><span class="grow">An example sentence</span><span class="switch"><input type="checkbox" data-key="sentence" ${s.sentence ? 'checked' : ''}><span></span></span></label>
          <label class="row" style="margin:8px 0"><span class="grow">Say each word twice</span><span class="switch"><input type="checkbox" data-key="repeat2" ${s.repeat > 1 ? 'checked' : ''}><span></span></span></label>
          <label class="row" style="margin:8px 0"><span class="grow">Start over at the end</span><span class="switch"><input type="checkbox" data-key="loop" ${s.loop ? 'checked' : ''}><span></span></span></label>
          <h3>Pause to think: ${s.gap.toFixed(1)} s</h3><input type="range" min="0.5" max="5" step="0.5" value="${s.gap}" data-key="gap">
          <h3>Speed: ${s.rate.toFixed(2)}×</h3><input type="range" min="0.5" max="1.3" step="0.05" value="${s.rate}" data-key="rate">
        </div>`;
    };
    page.refresh = draw;
    draw();
    view.addEventListener('change', (e) => {
      const k = e.target.dataset.key;
      if (!k) return;
      const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      if (k === 'repeat2') lib.setSettings({ listen: { repeat: v ? 2 : 1 } });
      else if (k === 'gap' || k === 'rate') lib.setSettings({ listen: { [k]: Number(v) } });
      else lib.setSettings({ listen: { [k]: v } });
      draw();
    });
    const play = async () => {
      const s = lib.settings().listen;
      const items = buildPlaylist(lib, app.lang, { ...s, listId: s.listId });
      if (!items.length) return app.toast('No words in that list');
      try {
        await app.platform.listenStart(items, { rate: s.rate, loop: s.loop, title: lib.list(s.listId)?.name || 'Your words' });
        player = { playing: true, index: 0, total: items.length, title: items[0].title, sub: items[0].sub };
        draw();
      } catch (e) {
        log.warn('listen', errorText(e));
        app.toast('Couldn’t start listening');
      }
    };
    onAct(view, {
      play: () => (player.total && !player.done ? app.platform.listenControl('resume') : play()),
      pause: () => app.platform.listenControl('pause'),
      next: () => app.platform.listenControl('next'),
      prev: () => app.platform.listenControl('prev'),
      stop: () => {
        app.platform.listenControl('stop');
        player = { playing: false, index: 0, total: 0 };
        draw();
      },
      order: (el) => {
        lib.setSettings({ listen: { order: el.dataset.v } });
        draw();
      },
    });
    app.onListen = (st) => {
      player = { ...player, ...st };
      if (st.done) player.total = 0;
      if (document.body.contains(view)) draw();
    };
    app.platform
      .listenState()
      .then((st) => {
        if (st && st.total) {
          player = { ...player, ...st };
          draw();
        }
      })
      .catch(() => {});
  });
}
