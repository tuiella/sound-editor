// 엔진을 오프라인 오디오 컨텍스트(node-web-audio-api)에서 돌린다
import { OfflineAudioContext } from 'node-web-audio-api';
import { describe, expect, it } from 'vitest';
import { SoundEngine, type PlayInfo } from '../src/engine/engine';
import { MusicPlayer, pickTheme } from '../src/engine/music';
import { newProject } from '../src/model/project';
import type { Project } from '../src/engine/types';

// 0.2초짜리 사인파 WAV
function wav(freq = 440, sec = 0.2, sr = 48000) {
  const n = Math.round(sec * sr); const b = new ArrayBuffer(44 + n * 2); const v = new DataView(b);
  const s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * freq * i) / sr) * 12000), true);
  return b;
}

function project(): Project {
  const p = newProject();
  for (const id of ['a', 'b', 'c']) p.files[id] = { id, name: `${id}.wav`, path: `audio/${id}.wav`, dur: 0.2, mom: -20, avg: -22, size: 1 };
  p.events.push({ id: 'e1', name: 'hit', folder: '', bus: 'sfx', clips: ['a', 'b', 'c'].map((file) => ({ file, on: true })), pick: 'random', target: -24, pitch: 10, vol: 2, gain: 0, cooldown: 0.5, limit: 0, loop: false, note: '' });
  return p;
}

function engine(p: Project) {
  const ctx = new OfflineAudioContext(2, 48000 * 4, 48000) as unknown as BaseAudioContext;
  return new SoundEngine(ctx, p, async () => wav());
}

describe('소리 엔진', () => {
  it('이름이나 id로 이벤트를 찾고, 보정과 흔들기를 범위 안에서 건다', async () => {
    const eng = engine(project());
    const r = (await eng.play('hit'))!;
    expect(r.skipped).toBeUndefined();
    expect(r.rate).toBeGreaterThanOrEqual(0.9); expect(r.rate).toBeLessThanOrEqual(1.1);
    expect(r.gain).toBeGreaterThanOrEqual(-4 - 2); expect(r.gain).toBeLessThanOrEqual(-4 + 2);
    expect(await eng.play('없는 이벤트')).toBeNull();
  });
  it('쿨타임 안의 재생은 건너뛰고, force면 낸다', async () => {
    const eng = engine(project());
    await eng.play('e1', { when: 0 });
    expect((await eng.play('e1', { when: 0.3 }))!.skipped).toBe('cooldown');
    expect((await eng.play('e1', { when: 0.3, force: true }))!.skipped).toBeUndefined();
    expect((await eng.play('e1', { when: 0.9 }))!.skipped).toBeUndefined();
  });
  it('무작위는 같은 파일을 연달아 내지 않고, 차례로는 돌아가며 낸다', async () => {
    const p = project(); p.events[0].cooldown = 0;
    const eng = engine(p);
    let prev = '';
    for (let i = 0; i < 20; i++) { const r = (await eng.play('hit', { when: i }))!; expect(r.file!.id).not.toBe(prev); prev = r.file!.id; }
    p.events[0].pick = 'order';
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) seen.push((await eng.play('hit', { when: 30 + i }))!.file!.id);
    expect(seen).toEqual(['a', 'b', 'c', 'a', 'b', 'c']);
  });
  it('후보가 꺼져 있으면 비었다고 알린다', async () => {
    const p = project(); for (const c of p.events[0].clips) c.on = false;
    const eng = engine(p); const got: PlayInfo[] = [];
    eng.listeners.add((x) => got.push(x));
    await eng.play('hit');
    expect(got[0].skipped).toBe('empty');
  });
});

describe('선율 고르기', () => {
  const dur = (f: string) => ({ a: 60, b: 118, c: 59 }[f] ?? 0);
  it('15초 넘게 남은 끊긴 곡은 그 자리부터 잇는다', () => {
    expect(pickTheme(['a', 'b', 'c'], 'b', { file: 'b', offset: 40 }, dur)).toEqual({ file: 'b', offset: 40 });
  });
  it('조금 남았으면 다른 곡을 처음부터', () => {
    const r = pickTheme(['a', 'b', 'c'], 'b', { file: 'b', offset: 110 }, dur, () => 0)!;
    expect(r.offset).toBe(0); expect(r.file).not.toBe('b');
  });
  it('방금 튼 곡은 다시 고르지 않는다. 한 곡뿐이면 그 곡', () => {
    for (let i = 0; i < 20; i++) expect(pickTheme(['a', 'c'], 'a', null, dur)!.file).toBe('c');
    expect(pickTheme(['a'], 'a', null, dur)!.file).toBe('a');
    expect(pickTheme([], '', null, dur)).toBeNull();
  });
});

describe('어댑티브 음악', () => {
  it('다음 마디와 다음 박의 경계를 시작 시각에서 잰다', () => {
    const p = project(); p.music.bpm = 120; p.music.beats = 4;
    const m = new MusicPlayer(engine(p));
    m.t0 = 1;
    expect(m.boundary(1.5, 'bar')).toBeCloseTo(3);
    expect(m.boundary(1.5, 'beat')).toBeCloseTo(1.5);
    expect(m.boundary(1.6, 'beat')).toBeCloseTo(2);
    expect(m.boundary(3, 'bar')).toBeCloseTo(3);
  });
});
