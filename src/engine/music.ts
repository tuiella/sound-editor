// 어댑티브 음악. 층(같은 길이로 맞춘 스템)을 한 시계로 함께 돌리고, 상태마다 켜는 층을 바꾼다.
// 올라갈 때는 다음 경계(마디나 박)에 바로, 내려갈 때는 상태마다 정한 마디를 머문 뒤 한 단계씩 내려간다.
// 스팅어는 다음 박이나 마디에 한 번 치고, 정한 상태로 넘어간다.

import { dB, type SoundEngine } from './engine';
import { trim } from './loudness';
import type { Music, MusicState } from './types';

interface Running { src: AudioBufferSourceNode; g: GainNode; file: string }

export interface MusicChange { state: string | null; at: number; kind: 'start' | 'state' | 'stinger' | 'stop' | 'theme' | 'theme-out'; ref?: string }

// 다음에 틀 선율 곡. 빠진 곡이 15초 넘게 남았으면 그 자리부터 잇고, 아니면 방금 튼 곡이 아닌 곡을 고른다
export function pickTheme(files: string[], last: string, resume: { file: string; offset: number } | null, durOf: (f: string) => number, rnd = Math.random) {
  if (!files.length) return null;
  if (resume && files.includes(resume.file) && durOf(resume.file) - resume.offset > 15) return { file: resume.file, offset: resume.offset };
  const pool = files.length > 1 ? files.filter((f) => f !== last) : files;
  return { file: pool[Math.floor(rnd() * pool.length)], offset: 0 };
}

interface ThemeOn { src: AudioBufferSourceNode; g: GainNode; t: number; start: number; end: number; dur: number; out: boolean; file: string }

export class MusicPlayer {
  playing = false;
  state: string | null = null;
  want: string | null = null; // 한 단계씩 내려가 닿으려는 상태
  t0 = 0;
  pendingAt = 0; // 지금 상태가 실제로 들리기 시작하는 시각
  private holdUntil = 0;
  private layers = new Map<string, Running>();
  private duck: GainNode | null = null;
  private loopLen = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private tok = 0;
  private th = { on: null as ThemeOn | null, loading: false, restUntil: 0, resume: null as { file: string; offset: number } | null, last: '' };
  readonly listeners = new Set<(c: MusicChange) => void>();

  constructor(private eng: SoundEngine) {}

  get def(): Music { return this.eng.project.music; }
  get ctx() { return this.eng.ctx; }
  barDur() { return (this.def.beats * 60) / this.def.bpm; }
  beatDur() { return 60 / this.def.bpm; }

  private findState(idOrName: string | null): MusicState | undefined {
    if (!idOrName) return undefined;
    const s = this.def.states;
    return s.find((x) => x.id === idOrName) ?? s.find((x) => x.name === idOrName);
  }
  private index(id: string | null) { return id ? this.def.states.findIndex((s) => s.id === id) : -1; }

  // t 뒤의 첫 경계. 시작 시각 t0을 기준으로 잰다
  boundary(t: number, unit: 'bar' | 'beat') {
    const d = unit === 'bar' ? this.barDur() : this.beatDur();
    return this.t0 + Math.max(0, Math.ceil((t - this.t0 - 1e-4) / d)) * d;
  }

  async play(stateId?: string) {
    const st = this.findState(stateId ?? null) ?? this.def.states[0];
    if (!st) return;
    if (this.playing) { this.setState(st.id); return; }
    const tok = ++this.tok;
    const ls = this.def.layers.filter((l) => l.file && this.eng.project.files[l.file]);
    const bufs = await Promise.all(ls.map((l) => this.eng.buffer(l.file!).catch(() => null)));
    if (tok !== this.tok) return; // 불러오는 사이에 멈췄다
    const bar = this.barDur();
    const durs = bufs.filter((b): b is AudioBuffer => !!b).map((b) => b.duration);
    const shortest = durs.length ? Math.min(...durs) : 0;
    this.loopLen = shortest >= bar ? Math.floor(shortest / bar + 1e-3) * bar : shortest;
    this.duck = this.ctx.createGain();
    this.duck.connect(this.eng.bus(this.def.bus));
    this.t0 = this.ctx.currentTime + 0.12;
    ls.forEach((l, i) => {
      const b = bufs[i]; if (!b) return;
      const src = this.ctx.createBufferSource();
      src.buffer = b; src.loop = true; src.loopStart = 0; src.loopEnd = this.loopLen || b.duration;
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(g); g.connect(this.duck!);
      src.start(this.t0);
      this.layers.set(l.id, { src, g, file: l.file! });
    });
    this.playing = true;
    this.apply(st.id, this.t0); // 시작도 페이드 마디에 걸쳐 차오른다
    this.emit({ state: st.id, at: this.t0, kind: 'start' });
    this.timer = setInterval(() => this.tick(), 50);
  }

  // 상태 바꾸기. 올라가면 다음 경계에, 내려가면 한 단계씩(머무는 마디가 0이면 다음 마디에 바로)
  setState(idOrName: string) {
    const st = this.findState(idOrName); if (!st) return;
    if (!this.playing) { void this.play(st.id); return; }
    const now = this.ctx.currentTime;
    if (this.index(st.id) < this.index(this.state) && this.def.hold > 0) {
      this.want = st.id === this.state ? null : st.id;
      this.emit({ state: this.state, at: now, kind: 'state', ref: st.id });
      return;
    }
    this.want = null;
    if (st.id === this.state) return;
    const up = this.index(st.id) > this.index(this.state);
    this.apply(st.id, this.boundary(now + 0.02, up ? this.def.quantize : 'bar'));
  }

  // 상태 st를 at부터 켠다. 층은 fade 마디에 걸쳐 들어오고 빠진다
  private apply(id: string, at: number, ramp?: number, quiet = false) {
    const st = this.findState(id); if (!st) return;
    const r = ramp ?? Math.max(0.05, this.def.fade * this.barDur());
    const now = this.ctx.currentTime;
    for (const l of this.def.layers) {
      const run = this.layers.get(l.id); if (!run) continue;
      const v = st.layers.includes(l.id) ? dB(l.gain) : 0;
      const p = run.g.gain;
      const cur = p.value;
      hold(p, now); p.setValueAtTime(cur, now); p.setValueAtTime(cur, Math.max(now, at)); p.linearRampToValueAtTime(v, Math.max(now, at) + r);
    }
    this.state = id;
    this.pendingAt = at;
    this.holdUntil = at + this.def.hold * this.barDur();
    if (this.want === id) this.want = null;
    if (!quiet) this.emit({ state: id, at, kind: 'state' }); // 같은 상태를 다시 걸 때(층 음량을 바꿀 때)는 기록하지 않는다
  }

  // 층 음량이나 켜진 층이 바뀌면 지금 상태를 0.2초에 걸쳐 다시 건다
  refresh() {
    if (!this.playing || !this.state) return;
    const want = this.def.layers.filter((l) => l.file).map((l) => `${l.id}:${l.file}`).join('|');
    const have = [...this.layers].map(([id, r]) => `${id}:${r.file}`).join('|');
    if (want !== have) { const s = this.state; this.stop(0.3); setTimeout(() => void this.play(s), 320); return; }
    this.apply(this.state, this.ctx.currentTime, 0.2, true);
    // 선율: 지금 곡이 목록에서 빠졌으면 멈추고, 목표 음량이 바뀌었으면 0.3초에 걸쳐 맞춘다
    const on = this.th.on; const z = this.def.theme;
    if (on && !on.out) {
      const now = this.ctx.currentTime;
      if (!z.files.includes(on.file)) this.themeStop();
      else if (z.mute) this.themeOut(now, 0.3);
      else { const p = on.g.gain; hold(p, now); p.setValueAtTime(p.value, now); p.linearRampToValueAtTime(this.themeGain(on.file), now + 0.3); }
    }
  }

  // 선율을 t부터 ramp초에 걸쳐 뺀다. 끊긴 자리는 기억해 두었다가 다음에 잇는다
  private themeOut(t: number, ramp: number) {
    const on = this.th.on; if (!on || on.out) return;
    const p = on.g.gain; hold(p, t); p.setValueAtTime(p.value, Math.max(t, this.ctx.currentTime)); p.linearRampToValueAtTime(0, t + ramp);
    on.src.stop(t + ramp + 0.05); on.out = true; on.end = t + ramp;
    this.th.resume = { file: on.file, offset: Math.max(0, t - on.t) };
    this.emit({ state: this.state, at: t, kind: 'theme-out', ref: on.file });
  }

  // 손으로 선율 빼기: 다음 마디부터 페이드 마디에 걸쳐. 끊긴 자리는 기억한다. 음소거 표시(theme.mute)는 부르는 쪽이 건다
  themeFadeOut() {
    const on = this.th.on; if (!on || on.out) return;
    this.themeOut(this.boundary(this.ctx.currentTime + 0.1, 'bar'), Math.max(0.05, this.def.theme.fade * this.barDur()));
  }
  // 손으로 선율 넣기: 쉬는 중이어도 다음 마디부터 들어온다(나오는 상태일 때)
  themeFadeIn() { this.th.restUntil = 0; }

  // 화면의 선율 막대용(0~1)
  themeLevel() { const on = this.th.on; return on ? Math.min(1, on.g.gain.value / Math.max(1e-6, this.themeGain(on.file))) : 0; }

  private themeGain(file: string) { return dB(trim(this.def.theme.target, this.eng.project.files[file], true)); }
  private themeFiles() { return this.def.theme.files.filter((f) => this.eng.project.files[f]); }
  private themeWanted() { const z = this.def.theme; return this.playing && !!this.state && !z.mute && z.states.includes(this.state) && this.themeFiles().length > 0; }

  private themeTick(now: number) {
    const z = this.def.theme; const th = this.th;
    if (th.on && now >= th.on.end) {
      const natural = !th.on.out; th.on = null;
      if (natural) { th.resume = null; th.restUntil = now + z.rest; }
    }
    const want = this.themeWanted();
    if (want && !th.on && !th.loading && now >= th.restUntil) {
      const pick = pickTheme(this.themeFiles(), th.last, z.resume ? th.resume : null, (f) => this.eng.project.files[f]?.dur ?? 0);
      if (!pick) return;
      th.loading = true; const tok = this.tok;
      this.eng.buffer(pick.file).then((b) => {
        th.loading = false;
        if (tok !== this.tok || !this.themeWanted() || th.on) return;
        const t = this.boundary(this.ctx.currentTime + 0.1, 'bar'); const ramp = Math.max(0.05, z.fade * this.barDur());
        const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(this.themeGain(pick.file), t + ramp);
        g.connect(this.eng.bus(this.def.bus));
        const off = Math.max(0, Math.min(pick.offset, b.duration - 1));
        const src = this.ctx.createBufferSource(); src.buffer = b; src.connect(g); src.start(t, off);
        th.resume = null; th.last = pick.file;
        th.on = { src, g, t: t - off, start: t, end: t + b.duration - off, dur: b.duration, out: false, file: pick.file };
        this.emit({ state: this.state, at: t, kind: 'theme', ref: pick.file });
      }).catch(() => { th.loading = false; });
    } else if (!want && th.on && !th.on.out) {
      this.themeOut(this.playing ? this.boundary(now + 0.1, 'bar') : now, Math.max(0.05, z.fade * this.barDur()));
    }
  }

  private themeStop(fade = 0.4) {
    const on = this.th.on;
    if (on) { const now = this.ctx.currentTime; const p = on.g.gain; hold(p, now); p.setValueAtTime(p.value, now); p.linearRampToValueAtTime(0, now + fade); try { on.src.stop(now + fade + 0.05); } catch { /* 이미 멈춤 */ } }
    Object.assign(this.th, { on: null, loading: false, restUntil: 0, resume: null });
  }

  // 화면용: 지금 나오는 선율 곡과 자리, 또는 쉬는 남은 초
  themeStatus(now = this.ctx.currentTime): { file: string; pos: number; dur: number; out: boolean } | { rest: number } | null {
    const on = this.th.on;
    if (on) return { file: on.file, pos: Math.max(0, now - on.t), dur: on.dur, out: on.out };
    if (this.playing && this.th.restUntil > now) return { rest: this.th.restUntil - now };
    return null;
  }

  private tick() {
    if (!this.playing) return;
    const now = this.ctx.currentTime;
    this.themeTick(now);
    if (this.want && this.index(this.want) < this.index(this.state) && now + 0.2 >= this.holdUntil) {
      const down = this.def.states[this.index(this.state) - 1];
      if (down) this.apply(down.id, this.boundary(Math.max(now + 0.02, this.holdUntil), 'bar'));
    }
  }

  // 스팅어: 다음 박이나 마디에 한 번. 치는 동안 층을 줄이고, 정한 상태로 넘어간다
  async stinger(idOrName: string) {
    const s = this.def.stingers.find((x) => x.id === idOrName) ?? this.def.stingers.find((x) => x.name === idOrName);
    if (!s || !s.file || !this.eng.project.files[s.file]) return;
    const buf = await this.eng.buffer(s.file).catch(() => null);
    if (!buf) return;
    const now = this.ctx.currentTime;
    const at = this.playing ? this.boundary(now + 0.02, s.at) : now + 0.02;
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const g = this.ctx.createGain(); g.gain.value = dB(s.gain);
    src.connect(g); g.connect(this.eng.bus(this.def.bus)); src.start(at);
    if (this.playing && this.duck && s.duck > 0) {
      const p = this.duck.gain; const back = at + Math.min(buf.duration, 4 * this.barDur());
      hold(p, now); p.setValueAtTime(p.value, now); p.setValueAtTime(p.value, at); p.linearRampToValueAtTime(dB(-s.duck), at + 0.05);
      p.setValueAtTime(dB(-s.duck), back); p.linearRampToValueAtTime(1, back + this.barDur());
    }
    this.emit({ state: this.state, at, kind: 'stinger', ref: s.id });
    if (s.then && this.playing) {
      const t = this.findState(s.then);
      if (t && this.index(t.id) < this.index(this.state) && this.def.hold > 0) {
        this.want = t.id; this.holdUntil = Math.max(this.holdUntil, at + this.def.hold * this.barDur());
      } else if (t && t.id !== this.state) this.apply(t.id, at);
    }
  }

  stop(fade = 1.5) {
    this.tok++;
    this.themeStop(fade);
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    const now = this.ctx.currentTime;
    for (const r of this.layers.values()) {
      try { hold(r.g.gain, now); r.g.gain.setValueAtTime(r.g.gain.value, now); r.g.gain.linearRampToValueAtTime(0, now + fade); r.src.stop(now + fade + 0.05); } catch { /* 이미 멈춤 */ }
    }
    const d = this.duck; if (d) setTimeout(() => d.disconnect(), (fade + 0.2) * 1000);
    this.layers.clear(); this.duck = null;
    const was = this.playing;
    this.playing = false; this.state = null; this.want = null;
    if (was) this.emit({ state: null, at: now, kind: 'stop' });
  }

  // 층마다 지금 크기(0~1, 그 층의 목표 크기에 대한 비율). 화면의 층 막대용
  level(layerId: string) {
    const r = this.layers.get(layerId); const l = this.def.layers.find((x) => x.id === layerId);
    if (!r || !l) return 0;
    return Math.min(1, r.g.gain.value / Math.max(1e-6, dB(l.gain)));
  }

  // 지금 몇 마디 몇 박인지
  position(now = this.ctx.currentTime) {
    if (!this.playing) return null;
    const el = Math.max(0, now - this.t0); const bar = this.barDur();
    const inLoop = this.loopLen ? el % this.loopLen : el;
    return { bar: Math.floor(el / bar) + 1, beat: Math.floor((el % bar) / this.beatDur()) + 1, loopBar: Math.floor(inLoop / bar) + 1, loopBars: this.loopLen ? Math.round(this.loopLen / bar) : 0 };
  }

  private emit(c: MusicChange) { for (const f of this.listeners) f(c); }
}

function hold(p: AudioParam, t: number) {
  const q = p as AudioParam & { cancelAndHoldAtTime?: (t: number) => void };
  if (q.cancelAndHoldAtTime) q.cancelAndHoldAtTime(t); else p.cancelScheduledValues(t);
}
