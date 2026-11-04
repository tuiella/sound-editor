// 테스트 장면: 이벤트와 음악 상태를 시간 위에 놓고 함께 틀어 본다. 게임의 한 장면을 미리 들어 보는 곳
// 왼쪽 목록의 이벤트나 위의 음악 상태 칩을 끌어다 놓는다. 기록을 켜고 틀면 그동안 누른 소리가 찍힌다

import type { SeqItem } from '../engine/types';
import { uid } from '../model/project';
import { S, busColor, log, logBaseAt, mutate, render, view } from './state';
import { $, clock, esc, setText } from './util';

interface Run { t0: number; from: number; len: number; timers: number[]; raf: number }
export const T = { from: 0, run: null as Run | null, rec: false };
const LABEL_W = 76;

export function seqLen() { return Math.max(16, Math.ceil((Math.max(0, ...S.p.seq.map((s) => s.t)) + 4) / 2) * 2); }

function itemInfo(it: SeqItem): { name: string; color: string; lane: string } | null {
  if (it.kind === 'event') { const e = S.p.events.find((x) => x.id === it.ref); if (!e) return null; const lane = S.p.buses.some((b) => b.id === e.bus) ? e.bus : S.p.buses[0]?.id ?? ''; return { name: e.name, color: busColor(e.bus), lane: `bus:${lane}` }; }
  if (it.kind === 'state') { const s = S.p.music.states.find((x) => x.id === it.ref); return s ? { name: s.name, color: '#f0a03c', lane: 'music' } : null; }
  if (it.kind === 'stinger') { const s = S.p.music.stingers.find((x) => x.id === it.ref); return s ? { name: `스팅어 ${s.name}`, color: '#c3b8ff', lane: 'music' } : null; }
  return { name: '음악 멈춤', color: '#9aa0a6', lane: 'music' };
}

view('timeline', () => {
  const len = seqLen(); const tl = $('#tl');
  const pct = (t: number) => `${(t / len) * 100}%`;
  const major = len > 90 ? 15 : len > 40 ? 10 : len > 20 ? 5 : 2;
  let ticks = '';
  for (let s = 0; s <= len; s++) ticks += `<i class="tick${s % major === 0 ? ' big' : ''}" style="left:${pct(s)}">${s % major === 0 ? `<span>${s}s</span>` : ''}</i>`;
  const lanes = [{ id: 'music', name: '음악', color: '#f0a03c' }, ...S.p.buses.map((b) => ({ id: `bus:${b.id}`, name: b.name, color: b.color }))];
  const items = new Map<string, string[]>();
  const now = T.run ? S.ctx.currentTime - T.run.t0 : -1;
  const px = Math.max(200, tl.clientWidth - LABEL_W); // 한 줄의 폭. 글 길이로 항목 폭을 어림해 겹치면 아래 칸으로
  const ends = new Map<string, number[]>(); const rows = new Map<string, number>();
  for (const it of [...S.p.seq].sort((a, b) => a.t - b.t)) {
    const inf = itemInfo(it); if (!inf) continue;
    const w = ((Math.min(220, inf.name.length * 12 + 24) + 4) / px) * len;
    const e = ends.get(inf.lane) ?? []; let r = e.findIndex((x) => x <= it.t); if (r < 0) r = e.length < 3 ? e.length : e.indexOf(Math.min(...e));
    e[r] = it.t + w; ends.set(inf.lane, e); rows.set(inf.lane, Math.max(rows.get(inf.lane) ?? 1, r + 1));
    const html = `<div class="si${S.seqSel === it.id ? ' sel' : ''}${now >= it.t ? ' past' : ''}" data-si="${it.id}" tabindex="0" style="left:${pct(it.t)};--c:${inf.color};--row:${r}" title="${esc(inf.name)} ${it.t.toFixed(2)}초"><span>${esc(inf.name)}</span></div>`;
    items.set(inf.lane, [...(items.get(inf.lane) ?? []), html]);
  }
  const grid = lanes.map((l) => `<div class="tl-lane"><div class="lab"><i class="dot" style="--c:${l.color}"></i>${esc(l.name)}</div><div class="track" data-lane="${l.id}" style="--rows:${rows.get(l.id) ?? 1}">${(items.get(l.id) ?? []).join('')}<i class="tick" style="left:${pct(T.from)};background:rgb(255 255 255 / 0.18)"></i></div></div>`).join('');
  tl.innerHTML = `<div class="tl-grid" style="--len:${len}">
      <div class="tl-ruler"><div class="lab">초</div><div class="track" data-ruler>${ticks}</div></div>
      ${grid}
      <div class="playhead" id="playhead" hidden></div>
    </div>`;
  setText('#tlMeta', S.p.seq.length ? `${S.p.seq.length}개, ${len}초. 시작 ${T.from.toFixed(1)}초` : '');
  setText('#tcLen', `/ ${clock(len).slice(0, 5)}`);
  placeHead();
});

function trackGeom() {
  const tr = $('#tl .track[data-ruler]'); const r = tr.getBoundingClientRect();
  return { left: r.left, width: r.width, len: seqLen() };
}
const timeAt = (clientX: number) => { const g = trackGeom(); return Math.max(0, Math.min(g.len, ((clientX - g.left) / g.width) * g.len)); };
const snap = (t: number) => Math.round(t * 20) / 20;

function placeHead() {
  const h = $('#playhead'); if (!h) return;
  if (!T.run) { h.hidden = true; return; }
  const el = S.ctx.currentTime - T.run.t0;
  h.hidden = false;
  h.style.left = `calc(${LABEL_W}px + (100% - ${LABEL_W}px) * ${Math.max(0, Math.min(1, el / T.run.len))})`;
}

export function playSeq(from = T.from) {
  stopSeq(false);
  S.eng.resetCooldowns();
  const len = seqLen();
  const t0 = S.ctx.currentTime + 0.12 - from;
  logBaseAt(t0);
  const run: Run = { t0, from, len, timers: [], raf: 0 };
  T.run = run;
  for (const it of S.p.seq.filter((s) => s.t >= from - 1e-6)) {
    const at = t0 + it.t;
    run.timers.push(window.setTimeout(() => fire(it, at), Math.max(0, (at - S.ctx.currentTime - 0.15) * 1000)));
  }
  run.timers.push(window.setTimeout(() => { if (T.run === run) { S.music.stop(2); stopSeq(); } }, (t0 + len - S.ctx.currentTime) * 1000));
  log(`테스트 장면 시작${from ? ` (${from.toFixed(1)}초부터)` : ''}`, 'step', t0 + from);
  const tick = () => {
    if (T.run !== run) return;
    setText('#tc', clock(S.ctx.currentTime - t0));
    placeHead();
    for (const el of document.querySelectorAll<HTMLElement>('#tl .si')) {
      const it = S.p.seq.find((x) => x.id === el.dataset.si);
      if (it) el.classList.toggle('past', S.ctx.currentTime - t0 >= it.t);
    }
    run.raf = requestAnimationFrame(tick);
  };
  tick();
  $('#seqPlay').classList.add('on'); $('#seqPlay').setAttribute('aria-pressed', 'true');
}

function fire(it: SeqItem, at: number) {
  if (it.kind === 'event') void S.eng.play(it.ref, { when: at, source: 'seq' });
  else if (it.kind === 'state') { if (S.music.playing) S.music.setState(it.ref); else void S.music.play(it.ref); }
  else if (it.kind === 'stinger') void S.music.stinger(it.ref);
  else S.music.stop(1.5);
}

export function stopSeq(silence = true) {
  const r = T.run;
  if (r) { for (const x of r.timers) clearTimeout(x); cancelAnimationFrame(r.raf); }
  T.run = null;
  if (r && silence) { S.music.stop(0.6); S.eng.stop(undefined, 0.08); }
  $('#seqPlay')?.classList.remove('on'); $('#seqPlay')?.setAttribute('aria-pressed', 'false');
  placeHead();
}

// 기록: 장면이 도는 동안 사용자가 낸 소리, 바꾼 상태, 친 스팅어를 그 시각에 찍는다
export function recordItem(kind: SeqItem['kind'], ref: string) {
  if (!T.rec || !T.run) return;
  const t = snap(S.ctx.currentTime - T.run.t0);
  mutate((p) => { p.seq.push({ id: uid('q'), t, kind, ref }); }, { key: 'rec', views: ['timeline'] });
}

export function deleteSelectedItem() {
  if (!S.seqSel) return false;
  const id = S.seqSel; S.seqSel = '';
  mutate((p) => { p.seq = p.seq.filter((s) => s.id !== id); }, { views: ['timeline'] });
  return true;
}

export function initTimeline() {
  const tl = $('#tl');
  // 끌어다 놓기: 이벤트, 음악 상태, 스팅어
  tl.addEventListener('dragover', (e) => {
    const types = e.dataTransfer?.types ?? [];
    if (!types.some((t) => t.startsWith('application/x-se-') && t !== 'application/x-se-file')) return;
    e.preventDefault(); e.stopPropagation(); e.dataTransfer!.dropEffect = 'copy';
    const lane = (e.target as HTMLElement).closest('.track');
    for (const x of tl.querySelectorAll('.track.over')) if (x !== lane) x.classList.remove('over');
    lane?.classList.add('over');
  });
  tl.addEventListener('dragleave', (e) => { if (!tl.contains(e.relatedTarget as Node)) for (const x of tl.querySelectorAll('.track.over')) x.classList.remove('over'); });
  tl.addEventListener('drop', (e) => {
    const dt = e.dataTransfer; if (!dt) return;
    const ev = dt.getData('application/x-se-event'); const st = dt.getData('application/x-se-state'); const sg = dt.getData('application/x-se-stinger');
    if (!ev && !st && !sg) return;
    e.preventDefault(); e.stopPropagation();
    const t = snap(timeAt(e.clientX));
    const item: SeqItem = { id: uid('q'), t, kind: ev ? 'event' : st ? 'state' : 'stinger', ref: ev || st || sg };
    S.seqSel = item.id;
    mutate((p) => { p.seq.push(item); }, { views: ['timeline'] });
  });
  // 줄 끌어 옮기기, 고르기
  let drag: { id: string; x0: number; t0: number; el: HTMLElement; moved: boolean } | null = null;
  tl.addEventListener('pointerdown', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.si');
    const ruler = (e.target as HTMLElement).closest('[data-ruler]');
    if (ruler) { T.from = snap(timeAt(e.clientX)); if (T.run) playSeq(T.from); else render('timeline'); return; }
    if (!el) { if (S.seqSel) { S.seqSel = ''; render('timeline'); } return; }
    const it = S.p.seq.find((x) => x.id === el.dataset.si); if (!it) return;
    drag = { id: it.id, x0: e.clientX, t0: it.t, el, moved: false };
    el.setPointerCapture(e.pointerId);
    if (S.seqSel !== it.id) { S.seqSel = it.id; for (const x of tl.querySelectorAll('.si.sel')) x.classList.remove('sel'); el.classList.add('sel'); }
  });
  tl.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const g = trackGeom(); const dx = e.clientX - drag.x0;
    if (Math.abs(dx) > 3) drag.moved = true;
    if (!drag.moved) return;
    drag.el.classList.add('drag');
    const t = snap(Math.max(0, drag.t0 + (dx / g.width) * g.len));
    drag.el.style.left = `${(t / g.len) * 100}%`;
    drag.el.dataset.t = String(t);
  });
  tl.addEventListener('pointerup', () => {
    if (!drag) return;
    const d = drag; drag = null;
    d.el.classList.remove('drag');
    if (d.moved && d.el.dataset.t) { const t = Number(d.el.dataset.t); mutate((p) => { const it = p.seq.find((x) => x.id === d.id); if (it) it.t = t; }, { views: ['timeline'] }); }
  });
  tl.addEventListener('dblclick', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.si'); if (!el) return;
    const it = S.p.seq.find((x) => x.id === el.dataset.si); if (it) fire(it, S.ctx.currentTime);
  });
  $('#seqPlay').addEventListener('click', () => { if (T.run) stopSeq(); else playSeq(); });
  $('#seqClear').addEventListener('click', () => { if (!S.p.seq.length) return; mutate((p) => { p.seq = []; }, { views: ['timeline'] }); T.from = 0; });
  $('#rec').addEventListener('click', () => { T.rec = !T.rec; $('#rec').classList.toggle('on', T.rec); $('#rec').setAttribute('aria-pressed', String(T.rec)); if (T.rec && !T.run) playSeq(); });
}
