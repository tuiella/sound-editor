// 소리 엔진. 편집기의 미리 듣기와 게임의 재생기가 같은 코드를 쓴다. 그래서 편집기에서 들은 소리가 게임에서도 그대로 난다.
// 그래프: 이벤트 소리 → 버스 → 마스터 → (리미터) → 출력

import { trim } from './loudness';
import type { FileMeta, Project, SoundEvent } from './types';

export type Loader = (file: FileMeta) => Promise<ArrayBuffer>;

export interface PlayOptions {
  when?: number; // AudioContext 시각. 없으면 지금
  pan?: number; // −1 왼쪽 ~ 1 오른쪽
  force?: boolean; // 쿨타임을 건너뛴다
  source?: string; // 누가 불렀는지(편집기의 기록용)
}

export interface PlayInfo {
  event: SoundEvent;
  file: FileMeta | null;
  when: number;
  rate: number; // 재생 속도(음높이)
  gain: number; // 이 소리에 건 dB(보정 + 기본 + 흔들기)
  skipped?: 'cooldown' | 'empty' | 'missing';
  wait?: number; // 쿨타임이 남은 초
  source?: string;
}

interface Voice { src: AudioBufferSourceNode; g: GainNode; event: string; t: number; ended: boolean }

export const dB = (v: number) => (v <= -90 ? 0 : 10 ** (v / 20));
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class SoundEngine {
  readonly ctx: BaseAudioContext;
  readonly master: GainNode;
  readonly post: GainNode; // 리미터 뒤. 미터는 여기서 잰다
  readonly buses = new Map<string, GainNode>();
  project: Project;
  maxVoices = 32;
  private limiter: DynamicsCompressorNode;
  private lim: boolean | null = null;
  private loader: Loader;
  private cache = new Map<string, Promise<AudioBuffer>>();
  private long: string[] = []; // 긴 파일은 넷만 들고 있는다
  private voices: Voice[] = [];
  private last = new Map<string, number>();
  private lastPick = new Map<string, string>();
  private turn = new Map<string, number>();
  readonly listeners = new Set<(p: PlayInfo) => void>();

  constructor(ctx: BaseAudioContext, project: Project, loader: Loader) {
    this.ctx = ctx;
    this.project = project;
    this.loader = loader;
    // 여러 소리가 한꺼번에 겹쳐 커질 때만 누르는 리미터
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -12; this.limiter.knee.value = 6; this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.002; this.limiter.release.value = 0.25;
    this.master = ctx.createGain();
    this.post = ctx.createGain();
    this.limiter.connect(this.post);
    this.post.connect(ctx.destination);
    this.setProject(project);
  }

  // 프로젝트가 바뀌면 버스를 맞추고 음량을 다시 건다
  setProject(p: Project) {
    this.project = p;
    const ids = new Set(p.buses.map((b) => b.id));
    for (const [id, g] of this.buses) if (!ids.has(id)) { g.disconnect(); this.buses.delete(id); }
    for (const b of p.buses) {
      if (!this.buses.has(b.id)) { const g = this.ctx.createGain(); g.connect(this.master); this.buses.set(b.id, g); }
    }
    if (this.lim !== p.limiter) {
      this.master.disconnect();
      this.master.connect(p.limiter ? this.limiter : this.post);
      this.lim = p.limiter;
    }
    this.applyGains();
  }

  applyGains() {
    const t = this.ctx.currentTime;
    for (const b of this.project.buses) this.buses.get(b.id)?.gain.setTargetAtTime(dB(b.gain), t, 0.015);
  }

  setMaster(v: number) { this.master.gain.setTargetAtTime(dB(v), this.ctx.currentTime, 0.015); }

  bus(id: string): AudioNode { return this.buses.get(id) ?? this.master; }

  find(idOrName: string): SoundEvent | undefined {
    const evs = this.project.events;
    return evs.find((e) => e.id === idOrName) ?? evs.find((e) => e.name === idOrName);
  }

  buffer(fileId: string): Promise<AudioBuffer> {
    const hit = this.cache.get(fileId);
    if (hit) return hit;
    const meta = this.project.files[fileId];
    if (!meta) return Promise.reject(new Error(`없는 파일: ${fileId}`));
    const pr = this.loader(meta).then((ab) => this.ctx.decodeAudioData(ab));
    this.cache.set(fileId, pr);
    if (meta.dur > 20) {
      this.long.push(fileId);
      while (this.long.length > 4) this.cache.delete(this.long.shift()!);
    }
    pr.catch(() => this.cache.delete(fileId));
    return pr;
  }

  forget(fileId: string) { this.cache.delete(fileId); }

  // 이벤트에 쓰는 파일을 미리 풀어 둔다. 첫 재생이 늦지 않게
  async preload(ids?: string[]) {
    const evs = ids ? ids.map((i) => this.find(i)).filter((e): e is SoundEvent => !!e) : this.project.events;
    await Promise.all(evs.flatMap((e) => e.clips.filter((c) => c.on).map((c) => this.buffer(c.file).catch(() => null))));
  }

  private pickFile(e: SoundEvent): string | null {
    const list = e.clips.filter((c) => c.on && this.project.files[c.file]).map((c) => c.file);
    if (!list.length) return null;
    if (list.length === 1) return list[0];
    if (e.pick === 'order') {
      const i = (this.turn.get(e.id) ?? -1) + 1;
      this.turn.set(e.id, i);
      return list[i % list.length];
    }
    const prev = this.lastPick.get(e.id);
    const pool = list.filter((x) => x !== prev);
    const f = pool[Math.floor(Math.random() * pool.length)];
    this.lastPick.set(e.id, f);
    return f;
  }

  // 이벤트 하나를 게임에서처럼 한 번 낸다
  async play(idOrName: string, o: PlayOptions = {}): Promise<PlayInfo | null> {
    const e = this.find(idOrName);
    if (!e) return null;
    const at = o.when ?? this.ctx.currentTime;
    const base = { event: e, when: at, rate: 1, gain: 0, source: o.source };
    const last = this.last.get(e.id);
    if (!o.force && e.cooldown > 0 && last !== undefined && at - last < e.cooldown) {
      return this.emit({ ...base, file: null, skipped: 'cooldown', wait: e.cooldown - (at - last) });
    }
    const fid = this.pickFile(e);
    if (!fid) return this.emit({ ...base, file: null, skipped: 'empty' });
    const meta = this.project.files[fid];
    this.last.set(e.id, at);
    let buf: AudioBuffer;
    try { buf = await this.buffer(fid); } catch { return this.emit({ ...base, file: meta, skipped: 'missing' }); }
    const rate = e.pitch ? 1 + rand(-e.pitch, e.pitch) / 100 : 1;
    const gain = trim(e.target, meta, e.loop) + e.gain + (e.vol ? rand(-e.vol, e.vol) : 0);
    const when = Math.max(at, this.ctx.currentTime);
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.playbackRate.value = rate; src.loop = e.loop;
    const g = this.ctx.createGain(); g.gain.value = dB(gain);
    const pn = this.ctx.createStereoPanner(); pn.pan.value = Math.max(-1, Math.min(1, o.pan ?? 0));
    src.connect(g); g.connect(pn); pn.connect(this.bus(e.bus));
    src.start(when);
    const v: Voice = { src, g, event: e.id, t: when, ended: false };
    src.onended = () => { v.ended = true; };
    this.voices = this.voices.filter((x) => !x.ended);
    // 이 이벤트의 동시 재생 한도, 그다음 전체 한도. 넘으면 가장 오래된 것을 천천히 줄인다
    if (e.limit > 0) {
      const mine = this.voices.filter((x) => x.event === e.id);
      for (const old of mine.slice(0, Math.max(0, mine.length - e.limit + 1))) this.fadeVoice(old, 0.05);
    }
    if (this.voices.length >= this.maxVoices) this.fadeVoice(this.voices[0], 0.15);
    this.voices.push(v);
    return this.emit({ ...base, file: meta, when, rate, gain });
  }

  private emit(p: PlayInfo): PlayInfo {
    for (const f of this.listeners) f(p);
    return p;
  }

  private fadeVoice(v: Voice, fade: number) {
    if (v.ended) return;
    v.ended = true;
    const t = this.ctx.currentTime;
    try { v.g.gain.setTargetAtTime(0, t, fade / 3); v.src.stop(t + fade * 4); } catch { /* 이미 멈춤 */ }
    this.voices = this.voices.filter((x) => x !== v);
  }

  // 이벤트 하나(반복 소리)나 모든 소리를 멈춘다
  stop(idOrName?: string, fade = 0.05) {
    const e = idOrName ? this.find(idOrName) : null;
    for (const v of [...this.voices]) if (!e || v.event === e.id) this.fadeVoice(v, fade);
  }

  voiceCount() { this.voices = this.voices.filter((v) => !v.ended); return this.voices.length; }

  resetCooldowns() { this.last.clear(); }
}
