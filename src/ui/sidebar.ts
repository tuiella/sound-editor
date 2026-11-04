// 왼쪽 패널: 이벤트 목록(묶음별)과 파일 목록. 줄을 끌어 타임라인이나 후보 표에 놓을 수 있다

import type { SoundEvent } from '../engine/types';
import { eventsUsing } from '../model/project';
import { S, busColor, render, select, view } from './state';
import { $, esc, fmtDur, icon, setText } from './util';

view('list', () => {
  const f = S.filter.trim().toLowerCase();
  const list = $('#list');
  for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs [data-tab]')) { const on = b.dataset.tab === S.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
  setText('#nEv', String(S.p.events.length)); setText('#nFi', String(Object.keys(S.p.files).length));
  list.innerHTML = S.tab === 'events' ? eventsHTML(f) : filesHTML(f);
});

function eventsHTML(f: string) {
  const m = S.p.music;
  const musicOn = m.layers.some((l) => l.file);
  const musicRow = !f || '어댑티브 음악'.includes(f) ? `<button class="row music-row${S.sel.kind === 'music' ? ' sel' : ''}" data-music draggable="false"><i class="led" aria-hidden="true"></i>${icon('music')}<span class="nm">어댑티브 음악</span><small>${musicOn ? `${m.layers.length}층 ${m.states.length}상태` : '비어 있음'}</small></button>` : '';
  const evs = S.p.events.filter((e) => !f || e.name.toLowerCase().includes(f) || e.folder.toLowerCase().includes(f) || e.note.toLowerCase().includes(f));
  if (!S.p.events.length) return `${musicRow}<p class="list-empty">이벤트 없음</p>`;
  if (!evs.length) return `${musicRow}<p class="list-empty">결과 없음</p>`;
  const groups = new Map<string, SoundEvent[]>();
  for (const e of evs) groups.set(e.folder, [...(groups.get(e.folder) ?? []), e]);
  const keys = [...groups.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
  const row = (e: SoundEvent, flat: boolean) => {
    const n = e.clips.filter((c) => c.on && S.p.files[c.file]).length;
    return `<button class="row${flat ? ' flat' : ''}${S.sel.kind === 'event' && S.sel.id === e.id ? ' sel' : ''}${n ? '' : ' empty'}" data-ev="${e.id}" draggable="true" title="${esc(e.note)}"><i class="led" aria-hidden="true"></i><i class="dot" style="--c:${busColor(e.bus)}" aria-hidden="true"></i><span class="nm">${esc(e.name)}</span><small>${n || '없음'}</small></button>`;
  };
  return musicRow + keys.map((k) => {
    const items = groups.get(k)!.sort((a, b) => a.name.localeCompare(b.name));
    if (!k && keys.length === 1) return items.map((e) => row(e, true)).join('');
    const name = k || '묶음 없음'; const closed = S.closed.has(k) && !f;
    return `<div class="tg${closed ? ' closed' : ''}"><button class="tg-h" data-grp="${esc(k)}" aria-expanded="${!closed}">${icon('chev')}${esc(name)}<small>${items.length}</small></button><div class="tg-b">${items.map((e) => row(e, false)).join('')}</div></div>`;
  }).join('');
}

function filesHTML(f: string) {
  const all = Object.values(S.p.files).sort((a, b) => a.name.localeCompare(b.name));
  if (!all.length) return '<p class="list-empty">파일 없음</p>';
  const fs = all.filter((x) => !f || x.name.toLowerCase().includes(f));
  if (!fs.length) return `<p class="list-empty">결과 없음</p>`;
  return fs.map((x) => {
    const used = eventsUsing(S.p, x.id).length + S.p.music.layers.filter((l) => l.file === x.id).length + S.p.music.stingers.filter((s) => s.file === x.id).length + (S.p.music.theme.files.includes(x.id) ? 1 : 0);
    return `<button class="frow${S.sel.kind === 'file' && S.sel.id === x.id ? ' sel' : ''}" data-file="${x.id}" draggable="true" title="${esc(x.name)}"><span class="nm">${esc(x.name)}</span><small>${fmtDur(x.dur)}</small><small class="${used ? '' : 'unused'}">${used ? `${used}곳` : '안 씀'}</small></button>`;
  }).join('');
}

export function initSidebar() {
  const list = $('#list');
  for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs [data-tab]')) b.addEventListener('click', () => { S.tab = b.dataset.tab as 'events' | 'files'; render('list'); });
  $<HTMLInputElement>('#filter').addEventListener('input', (e) => { S.filter = (e.target as HTMLInputElement).value; render('list'); });
  list.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const g = t.closest<HTMLElement>('.tg-h');
    if (g) { const k = g.dataset.grp!; if (S.closed.has(k)) S.closed.delete(k); else S.closed.add(k); render('list'); return; }
    const r = t.closest<HTMLElement>('[data-ev], [data-music], [data-file]');
    if (!r) return;
    if (r.dataset.ev) select('event', r.dataset.ev);
    else if (r.dataset.file) select('file', r.dataset.file);
    else select('music');
    focusSel();
  });
  list.addEventListener('dblclick', (e) => {
    const r = (e.target as HTMLElement).closest<HTMLElement>('[data-ev], [data-file]');
    if (r?.dataset.ev) document.dispatchEvent(new CustomEvent('se:play-event', { detail: r.dataset.ev }));
    if (r?.dataset.file) document.dispatchEvent(new CustomEvent('se:preview-file', { detail: r.dataset.file }));
  });
  list.addEventListener('dragstart', (e) => {
    const r = (e.target as HTMLElement).closest<HTMLElement>('[data-ev], [data-file]');
    if (!r || !e.dataTransfer) return;
    if (r.dataset.ev) e.dataTransfer.setData('application/x-se-event', r.dataset.ev);
    if (r.dataset.file) e.dataTransfer.setData('application/x-se-file', r.dataset.file);
    e.dataTransfer.effectAllowed = 'copy';
  });
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = [...list.querySelectorAll<HTMLElement>('[data-ev], [data-music], [data-file]')].filter((r) => r.offsetParent);
    const i = rows.indexOf(document.activeElement as HTMLElement); if (i < 0) return;
    const n = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    e.preventDefault();
    if (n.dataset.ev) select('event', n.dataset.ev); else if (n.dataset.file) select('file', n.dataset.file); else select('music');
    focusSel();
  });
}

export function focusSel() {
  const s = S.sel;
  const q = s.kind === 'event' ? `[data-ev="${s.id}"]` : s.kind === 'file' ? `[data-file="${s.id}"]` : s.kind === 'music' ? '[data-music]' : '';
  if (q) { const el = $(`#list ${q}`); el?.focus({ preventScroll: false }); el?.scrollIntoView({ block: 'nearest' }); }
}

// 소리가 나는 순간 그 이벤트 줄의 램프를 켠다
export function flashRow(evId: string, at: number) {
  const delay = Math.max(0, (at - S.ctx.currentTime) * 1000);
  setTimeout(() => {
    const el = document.querySelector(`#list [data-ev="${evId}"]`);
    if (!el) return;
    el.classList.add('hit'); window.setTimeout(() => el.classList.remove('hit'), 120);
  }, delay);
}
