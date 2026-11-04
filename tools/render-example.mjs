// 예제 프로젝트의 어댑티브 음악을 만든다. 오션웍스 합성 음악(D 단조 100BPM, 층 넷)을 오프라인으로 녹음해
// 8마디 반복 스템 넷과 결말 스팅어 둘을 WAV로 쓴다. OGG 변환과 project.json은 tools/build-example.py가 한다.
//   node tools/render-example.mjs <출력 폴더>

import { OfflineAudioContext } from 'node-web-audio-api';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loudness } from '../src/engine/loudness.ts';

const OUT = process.argv[2] ?? 'tools/out';
mkdirSync(OUT, { recursive: true });
const SR = 48000;
const BPM = 100; const SP = 60 / BPM / 4; const BAR = 16 * SP;
const LOOP_BARS = 8; const WARM = 8;
const URG = 0.3; // 경계 층이 따르는 침략의 급한 정도. 스템은 가운데 값으로 굳힌다

// 같은 결과가 나오게 난수를 고정한다
let seed = 20261104;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rand = (a, b) => a + rnd() * (b - a);
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);
const PROG = [
  { pad: [50, 57, 64, 65, 69], bass: 38 },
  { pad: [46, 53, 57, 62, 65], bass: 34 },
  { pad: [43, 50, 58, 65, 69], bass: 31 },
  { pad: [45, 52, 62, 64, 69], bass: 33 },
];
const PING = [74, 77, 79, 81, 84];
const X = { pad: 0.06, drone: 0.03, air: 0.03, ping: 0.12, pulse: 0.22, sub: 0.2, tick: 0.18, kick: 0.35, clank: 0.12, kick3: 0.3, stab: 0.16, arp: 0.07, snare: 0.5, crash: 0.1 };

function synth(ctx, gains) {
  const out = ctx.destination;
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1; }
  const rev = ctx.createConvolver();
  { const n = Math.round(ctx.sampleRate * 3.5); const ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let y = 0; for (let i = 0; i < n; i++) { y += 0.25 * ((rnd() * 2 - 1) - y); d[i] = y * Math.exp(-i / (ctx.sampleRate * 0.6)); } }
    rev.buffer = ir; }
  rev.connect(out);
  const dly = ctx.createDelay(1); dly.delayTime.value = SP * 3;
  const fb = ctx.createGain(); fb.gain.value = 0.38;
  const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 2400;
  const dOut = ctx.createGain(); dOut.gain.value = 0.5;
  dly.connect(dlp); dlp.connect(fb); fb.connect(dly); dlp.connect(dOut); dOut.connect(out); dOut.connect(rev);
  const L = [0.55, 0.12, 0.25, 0.3].map((send, k) => {
    const g = ctx.createGain(); g.gain.value = gains[k]; g.connect(out);
    const s = ctx.createGain(); s.gain.value = send; g.connect(s); s.connect(rev);
    const e = ctx.createGain(); e.gain.value = gains[k]; e.connect(dly);
    return { g, e };
  });
  const decay = (g, t, peak, a, d) => { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.setTargetAtTime(0, t + a, d / 4); };
  const osc = (type, f, t, end, dest, det = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(dest); o.start(t); o.stop(end); return o; };
  const amp = (dest) => { const g = ctx.createGain(); g.connect(dest); return g; };
  const filt = (type, f, q, dest) => { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; x.connect(dest); return x; };
  const hiss = (t, dur, dest) => { const n = ctx.createBufferSource(); n.buffer = noise; n.loop = dur > 0.5; n.connect(dest); n.start(t, rnd() * 0.5); n.stop(t + dur); };
  const G = (k) => L[k].g; const ECHO = (k) => L[k].e;
  const f = {
    pad(t, notes, dur, o = {}) {
      const atk = o.attack ?? 1.4; const [f0, f1, f2] = o.sweep ?? [450, 1000, 600];
      const g = amp(o.dest ?? G(0));
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(X.pad, t + atk); g.gain.setValueAtTime(X.pad, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 2.5);
      const fl = filt('lowpass', f0, 0.5, g);
      fl.frequency.setValueAtTime(f0, t); fl.frequency.linearRampToValueAtTime(f1, t + dur * 0.6); fl.frequency.linearRampToValueAtTime(f2, t + dur + 2.5);
      notes.forEach((m, i) => { for (const side of [-1, 1]) { const p = ctx.createStereoPanner(); p.pan.value = side * (0.2 + 0.5 * i / (notes.length - 1)); p.connect(fl); osc('sawtooth', midiHz(m), t, t + dur + 2.6, p, side * 7 + rand(-3, 3)); } });
    },
    ping(t, m, dest) { const g = amp(dest ?? G(0)); g.connect(ECHO(0)); decay(g, t, X.ping, 0.004, 1.8); const o = osc('sine', midiHz(m), t, t + 2.4, g); o.frequency.setValueAtTime(midiHz(m), t); o.frequency.exponentialRampToValueAtTime(midiHz(m) * 0.994, t + 1.8); },
    pulse(t, m, acc, open) {
      const g = amp(G(1)); decay(g, t, X.pulse * acc, 0.004, 0.26);
      const fl = filt('lowpass', 260, 2, g); fl.frequency.setValueAtTime(260 + 900 * open, t); fl.frequency.exponentialRampToValueAtTime(110, t + 0.22);
      osc('sawtooth', midiHz(m), t, t + 0.4, fl);
      const s = amp(G(1)); decay(s, t, X.sub * acc, 0.004, 0.3); osc('sine', midiHz(m), t, t + 0.4, s);
    },
    tick(t, v) { const g = amp(G(2)); decay(g, t, v, 0.001, 0.035); hiss(t, 0.06, filt('highpass', 7000, 0.7, g)); },
    kick(t, v, k, dest) { const g = amp(dest ?? G(k)); decay(g, t, v, 0.002, 0.4); const o = osc('sine', 120, t, t + 0.5, g); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); },
    clank(t) { const g = amp(G(2)); decay(g, t, X.clank, 0.001, 0.5); const fl = filt('bandpass', 2200, 3, g); osc('square', 547, t, t + 0.7, fl); osc('square', 811, t, t + 0.7, fl); },
    stab(t, m, o = {}) {
      const len = o.len ?? 1.1; const g = amp(o.dest ?? G(3)); decay(g, t, X.stab * (o.gain ?? 1), 0.005, len);
      const fl = filt('lowpass', 300, 1, g); fl.frequency.setValueAtTime(o.bright ?? 2200, t); fl.frequency.exponentialRampToValueAtTime(260, t + len * 0.55);
      for (const [n, d] of [[m + 12, -8], [m + 12, 8], [m + 19, 0], ...(o.add ?? []).map((x) => [m + x, 0])]) osc('sawtooth', midiHz(n), t, t + len + 0.3, fl, d);
    },
    crash(t, dest) { const g = amp(dest ?? G(3)); decay(g, t, X.crash, 0.002, 2.4); hiss(t, 2.6, filt('highpass', 4500, 0.5, g)); },
    arp(t, m) { const g = amp(G(3)); g.connect(ECHO(3)); decay(g, t, X.arp, 0.002, 0.12); osc('square', midiHz(m), t, t + 0.2, filt('lowpass', 1600, 0.7, g)); },
    snare(t) { const g = amp(G(3)); decay(g, t, X.snare, 0.001, 0.17); hiss(t, 0.25, filt('bandpass', 1800, 0.8, g)); const b = amp(G(3)); decay(b, t, X.snare * 0.55, 0.001, 0.08); osc('sine', 190, t, t + 0.15, b); },
    bed(t, end, loopLen) {
      // 지속음은 반복 길이에 정수 번 들어가게 살짝 맞춘다. 반복 이음매에서 딸깍이지 않게
      const fd = Math.round(midiHz(38) * loopLen) / loopLen;
      const g = amp(G(0)); g.gain.value = X.drone; osc('sine', fd, t, end, g);
      const a = amp(G(0)); a.gain.value = X.air; const n = ctx.createBufferSource(); n.buffer = noise; n.loop = true; n.connect(filt('bandpass', 380, 0.4, a)); n.start(t); n.stop(end);
    },
    G, ECHO,
  };
  return f;
}

function steps(f, bars) {
  for (let i = 0; i < bars * 16; i++) {
    const t = i * SP; const bar = Math.floor(i / 16); const s = i % 16; const ch = PROG[Math.floor(bar / 2) % PROG.length];
    if (s === 0 && bar % 2 === 0) f.pad(t, ch.pad, 2 * BAR);
    if ((s === 0 || s === 8) && rnd() < 0.16) f.ping(t, PING[Math.floor(rnd() * PING.length)]);
    if (s % 2 === 0) f.pulse(t, ch.bass, s % 4 === 0 ? 1 : 0.55, URG);
    if (s % 2 === 0) f.tick(t, (s % 4 === 0 ? 1 : 0.55) * X.tick * (1 + 0.6 * URG));
    if (s === 0) f.kick(t, X.kick, 2);
    if (s === 12 && bar % 2 === 1) f.clank(t);
    if (s === 0 || s === 8) f.kick(t, X.kick3, 3);
    if (s === 4 || s === 12) f.snare(t);
    if (s === 0) f.stab(t, ch.bass);
    const up = [...ch.pad].sort((a, b) => a - b).slice(-4); const pat = [0, 1, 2, 3, 2, 1, 0, 1];
    f.arp(t, up[pat[s % 8]] + 12);
  }
}

// 층 하나를 녹음해 8마디 반복으로 잘라 낸다. 앞 8마디는 잔향이 차오르게 버리고, 이음매는 50ms 겹쳐 넘긴다
async function renderLayer(k) {
  seed = 20261104 + k * 7919;
  const loopLen = LOOP_BARS * BAR; const total = (WARM + LOOP_BARS) * BAR + 0.2;
  const ctx = new OfflineAudioContext(2, Math.round(SR * total), SR);
  const f = synth(ctx, [0, 1, 2, 3].map((i) => (i === k ? 1 : 0)));
  f.bed(0, total, loopLen);
  steps(f, WARM + LOOP_BARS + 1);
  const buf = await ctx.startRendering();
  const a = Math.round(WARM * BAR * SR); const n = Math.round(loopLen * SR); const x = Math.round(0.05 * SR);
  const chans = [0, 1].map((c) => {
    const d = buf.getChannelData(c); const o = new Float32Array(n);
    for (let i = 0; i < n; i++) o[i] = d[a + i];
    for (let i = 0; i < x; i++) { const w = i / x; o[i] = o[i] * Math.sin((w * Math.PI) / 2) + d[a + n + i] * Math.cos((w * Math.PI) / 2); }
    return o;
  });
  return chans;
}

// 결말 스팅어: 승리는 D 장조 3화음, 패배는 B♭에서 Asus4로 내려가 풀리지 않는다
async function renderStinger(win) {
  seed = win ? 777 : 778;
  const len = 2 * BAR; const total = len + 3.2;
  const ctx = new OfflineAudioContext(2, Math.round(SR * total), SR);
  const f = synth(ctx, [1, 1, 1, 1]);
  const h = 0.02;
  if (win) {
    f.pad(h, [50, 57, 62, 66, 69], len, { attack: 0.3, sweep: [900, 1700, 800] });
    f.stab(h, 38, { add: [16], len: 2.2, gain: 1.3 }); f.kick(h, X.kick3 * 1.4, 3); f.crash(h);
    f.ping(h + 2 * SP, 74); f.ping(h + 6 * SP, 81);
  } else {
    f.pad(h, [46, 53, 58, 62, 65], len / 2, { attack: 0.3, sweep: [800, 600, 400] });
    f.pad(h + len / 2, [45, 52, 57, 62, 64], len / 2, { attack: 0.6, sweep: [500, 300, 220] });
    f.stab(h, 34, { len: 2.4, gain: 1.2, bright: 1200 }); f.kick(h, X.kick3 * 1.4, 3);
  }
  const buf = await ctx.startRendering();
  const n = buf.length; const fade = Math.round(0.4 * SR);
  return [0, 1].map((c) => { const d = Float32Array.from(buf.getChannelData(c)); for (let i = 0; i < fade; i++) d[n - 1 - i] *= i / fade; return d; });
}

const pcm = (chans) => ({ sampleRate: SR, length: chans[0].length, numberOfChannels: chans.length, getChannelData: (c) => chans[c] });
const scale = (chans, db) => chans.map((d) => d.map((v) => v * 10 ** (db / 20)));

function writeWav(path, chans) {
  const n = chans[0].length; const ch = chans.length; const data = Buffer.alloc(n * ch * 2);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(chans[c][i] * 32767))), (i * ch + c) * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22);
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * ch * 2, 28); h.writeUInt16LE(ch * 2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([h, data]));
}

// 단계 음량 목표(평시, 주의, 경계, 교전의 평균 LUFS). 아래 단계까지 쌓인 몫을 빼고 남는 만큼을 층 k가 채운다
const TARGET = [-32, -30, -28, -26];
const NAMES = ['music_pad', 'music_pulse', 'music_tick', 'music_battle'];
const layers = [];
for (let k = 0; k < 4; k++) layers.push(await renderLayer(k));
const solo = layers.map((c) => loudness(pcm(c)).avg);
let acc = 0;
const report = {};
layers.forEach((c, k) => {
  const want = Math.max(10 ** (TARGET[k] / 10) - acc, 10 ** ((TARGET[k] - 10) / 10)); acc += want;
  const g = 10 * Math.log10(want) - solo[k];
  const s = scale(c, g);
  writeWav(join(OUT, `${NAMES[k]}.wav`), s);
  report[NAMES[k]] = { solo: +solo[k].toFixed(1), gain: +g.toFixed(1), after: loudness(pcm(s)).avg };
});
for (const [name, win] of [['stinger_win', true], ['stinger_lose', false]]) {
  const c = await renderStinger(win); const m = loudness(pcm(c)).mom; const s = scale(c, -22 - m);
  writeWav(join(OUT, `${name}.wav`), s);
  const l = loudness(pcm(s));
  report[name] = { mom: +m.toFixed(1), after: l.mom, dur: s[0].length / SR, avg: l.avg };
}
// 파일마다 길이와 체감 음량. build-example.py가 project.json에 넣는다
const meta = {};
for (const k of NAMES.map((n, i) => [n, i])) { const c = scale(layers[k[1]], report[k[0]].gain); const l = loudness(pcm(c)); meta[k[0]] = { dur: c[0].length / SR, mom: l.mom, avg: l.avg }; }
for (const name of ['stinger_win', 'stinger_lose']) meta[name] = { dur: report[name].dur, mom: report[name].after, avg: report[name].avg };
writeFileSync(join(OUT, 'meta.json'), JSON.stringify(meta, null, 1));
console.log(JSON.stringify({ loopSeconds: LOOP_BARS * BAR, report }, null, 1));
