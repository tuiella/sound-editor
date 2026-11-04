// 믹서: 전체와 버스마다 세로 페이더와 LED 미터. 버스 이름을 두 번 눌러 바꾸고, 더하고 지운다

import { newBus } from '../model/project';
import { S, mutate, render, view } from './state';
import { $, $$, esc, fitCanvas, fmtDb, icon, setText, toast } from './util';

interface Meter { an: AnalyserNode[]; lv: number[]; hold: number[]; ht: number[] }
const meters = new Map<string, Meter>();
const BUF = new Float32Array(1024);
const SCALE = [6, 0, -6, -12, -18, -24, -30, -40];
const FMIN = -40; const FMAX = 6;
let master = 0; // 전체 페이더(dB). 프로젝트가 아니라 이 편집기의 듣기 음량이다

const mk = (an: AnalyserNode[]): Meter => ({ an, lv: an.map(() => -90), hold: an.map(() => -90), ht: an.map(() => 0) });

function syncTaps() {
  const ids = new Set(S.p.buses.map((b) => b.id));
  for (const [id, m] of meters) if (id !== 'master' && !ids.has(id)) { for (const a of m.an) a.disconnect(); meters.delete(id); }
  for (const b of S.p.buses) {
    if (meters.has(b.id)) continue;
    const g = S.eng.buses.get(b.id); if (!g) continue;
    const an = S.ctx.createAnalyser(); an.fftSize = 1024; g.connect(an); meters.set(b.id, mk([an]));
  }
  if (!meters.has('master')) {
    const sp = S.ctx.createChannelSplitter(2); S.eng.post.connect(sp);
    const L = S.ctx.createAnalyser(); const R = S.ctx.createAnalyser(); L.fftSize = 1024; R.fftSize = 1024;
    sp.connect(L, 0); sp.connect(R, 1); meters.set('master', mk([L, R]));
  }
}

view('mixer', () => {
  syncTaps();
  const strip = (id: string, name: string, color: string, gain: number, isMaster: boolean) => `<div class="strip${isMaster ? ' master' : ''}" data-strip="${id}">
      <div class="st-name" data-rename="${isMaster ? '' : id}"><i class="dot" style="--c:${color}"></i><span>${esc(name)}</span></div>
      <div class="st-body">
        <div class="scale" aria-hidden="true">${SCALE.map((d) => `<span${d === 0 ? ' class="z"' : ''} style="--y:${(FMAX - d) / (FMAX - FMIN)}">${d > 0 ? `+${d}` : d}</span>`).join('')}</div>
        <input class="fader" type="range" min="${FMIN}" max="${FMAX}" step="0.5" value="${gain}" data-fader="${id}" aria-label="${esc(name)} 음량(dB)">
        <canvas data-meter="${id}" aria-hidden="true"></canvas>
      </div>
      <div class="st-foot"><output class="st-val">${fmtDb(gain)}</output>${isMaster ? '' : `<button class="ib danger" data-delbus="${id}" aria-label="${esc(name)} 버스 지우기">${icon('x')}</button>`}</div>
    </div>`;
  $('#strips').innerHTML = strip('master', '전체', '#c9ccd0', master, true)
    + S.p.buses.map((b) => strip(b.id, b.name, b.color, b.gain, false)).join('');
  $<HTMLInputElement>('#limiter').checked = S.p.limiter;
  meterEls = $$<HTMLCanvasElement>('canvas[data-meter]');
  idle = 0;
});

let meterEls: HTMLCanvasElement[] = [];
let idle = 0; let last = 0; let n = 0;
const color = (db: number) => (db > -6 ? '#e5533d' : db > -18 ? '#e2c044' : '#4cc26a');

function draw(cv: HTMLCanvasElement, m: Meter | undefined) {
  const f = fitCanvas(cv); if (!f || !m) return;
  const { ctx, W, H } = f; const k = m.lv.length; const bw = (W - (k - 1)) / k;
  const y = (db: number) => H * (1 - Math.max(0, Math.min(1, (db + 60) / 60)));
  for (let i = 0; i < k; i++) {
    const x = i * (bw + 1);
    ctx.fillStyle = '#111214'; ctx.fillRect(x, 0, bw, H);
    const top = y(m.lv[i]);
    for (let yy = H - 3; yy >= top - 2; yy -= 4) { ctx.fillStyle = color(-60 + (1 - yy / H) * 60); ctx.fillRect(x, yy, bw, 3); }
    if (m.hold[i] > -60) { ctx.fillStyle = m.hold[i] > -6 ? '#e5533d' : '#f4f6f7'; ctx.fillRect(x, Math.round(y(m.hold[i])), bw, 1.5); }
  }
}

export function meterLoop() {
  const tick = (ts: number) => {
    const dt = last ? Math.min(0.1, (ts - last) / 1000) : 0; last = ts;
    let loud = false;
    for (const m of meters.values()) m.an.forEach((an, i) => {
      an.getFloatTimeDomainData(BUF);
      let pk = 0; for (let j = 0; j < BUF.length; j++) { const a = Math.abs(BUF[j]); if (a > pk) pk = a; }
      const db = pk > 1e-5 ? 20 * Math.log10(pk) : -90;
      m.lv[i] = db >= m.lv[i] ? db : Math.max(db, m.lv[i] - 26 * dt);
      if (db >= m.hold[i]) { m.hold[i] = db; m.ht[i] = ts; } else if (ts - m.ht[i] > 1500) m.hold[i] = Math.max(m.lv[i], m.hold[i] - 30 * dt);
      if (m.lv[i] > -60 || m.hold[i] > -60) loud = true;
    });
    idle = loud ? 0 : idle + 1;
    if (idle < 3) for (const cv of meterEls) draw(cv, meters.get(cv.dataset.meter!));
    // 음악 층 막대
    for (const el of document.querySelectorAll<HTMLElement>('[data-lvl]')) el.style.width = `${Math.round(S.music.level(el.dataset.lvl!) * 100)}%`;
    const tl = document.querySelector<HTMLElement>('[data-thlvl]'); if (tl) tl.style.width = `${Math.round(S.music.themeLevel() * 100)}%`;
    if (++n % 12 === 0) {
      setText('#sbVoices', `보이스 ${S.eng.voiceCount()}/${S.eng.maxVoices}`);
      const pos = S.music.position();
      setText('#mzPos', pos ? `${pos.bar}마디 ${pos.beat}박${pos.loopBars ? `  (반복 ${pos.loopBar}/${pos.loopBars})` : ''}` : '');
      const th = document.getElementById('thPos');
      if (th) { const t = S.music.themeStatus(); setText(th, !t ? '' : 'rest' in t ? `쉼 ${Math.ceil(t.rest)}초` : `${S.p.files[t.file]?.name ?? ''} ${Math.floor(t.pos)}/${Math.round(t.dur)}초${t.out ? ', 빠지는 중' : ''}`); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export function initMixer() {
  const box = $('#strips');
  box.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement; const id = el.dataset.fader; if (!id) return;
    const v = Number(el.value);
    el.closest('.strip')!.querySelector('output')!.textContent = fmtDb(v);
    if (id === 'master') { master = v; S.eng.setMaster(v); return; }
    mutate((p) => { const b = p.buses.find((x) => x.id === id); if (b) b.gain = v; }, { key: `bus-${id}`, views: false });
  });
  box.addEventListener('dblclick', (e) => {
    const t = e.target as HTMLElement;
    const f = t.closest<HTMLInputElement>('.fader');
    if (f) { f.value = '0'; f.dispatchEvent(new Event('input', { bubbles: true })); return; }
    const r = t.closest<HTMLElement>('[data-rename]'); const id = r?.dataset.rename; if (!r || !id) return;
    const b = S.p.buses.find((x) => x.id === id); if (!b) return;
    r.innerHTML = `<input type="text" value="${esc(b.name)}" aria-label="버스 이름">`;
    const inp = r.querySelector('input')!; inp.focus(); inp.select();
    const done = () => { const v = inp.value.trim(); if (v && v !== b.name) mutate((p) => { const x = p.buses.find((y) => y.id === id); if (x) x.name = v; }); else render('mixer'); };
    inp.addEventListener('keydown', (k) => { if (k.key === 'Enter') inp.blur(); if (k.key === 'Escape') { inp.value = b.name; inp.blur(); } });
    inp.addEventListener('blur', done, { once: true });
  });
  box.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const del = t.closest<HTMLElement>('[data-delbus]')?.dataset.delbus; if (!del) return;
    if (S.p.buses.length < 2) { toast('버스는 하나 이상 있어야 한다'); return; }
    const b = S.p.buses.find((x) => x.id === del)!; const to = S.p.buses.find((x) => x.id !== del)!;
    const n = S.p.events.filter((x) => x.bus === del).length + (S.p.music.bus === del ? 1 : 0);
    if (n && !confirm(`${b.name}: 쓰는 ${n}곳은 ${to.name}로 옮긴다. 지울까?`)) return;
    mutate((p) => { p.buses = p.buses.filter((x) => x.id !== del); for (const ev of p.events) if (ev.bus === del) ev.bus = to.id; if (p.music.bus === del) p.music.bus = to.id; });
  });
  $('#addBus').addEventListener('click', () => mutate((p) => { p.buses.push(newBus(p)); }));
  $<HTMLInputElement>('#limiter').addEventListener('change', (e) => { const on = (e.target as HTMLInputElement).checked; mutate((p) => { p.limiter = on; }, { views: false }); });
}

