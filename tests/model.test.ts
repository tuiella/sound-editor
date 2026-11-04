import { describe, expect, it } from 'vitest';
import { exportBundle, importBundle, readme } from '../src/model/bundle';
import { History } from '../src/model/history';
import { dropCommonPrefix, groupIntoEvents, newProject, normalize, removeFile, stemOf } from '../src/model/project';
import { trim } from '../src/engine/loudness';

describe('파일 이름으로 이벤트 묶기', () => {
  it('끝의 변형 표시를 뗀다', () => {
    expect(stemOf('sfx_hit_a.wav')).toBe('sfx_hit');
    expect(stemOf('Explosion-03.ogg')).toBe('Explosion');
    expect(stemOf('door (2).mp3')).toBe('door');
    expect(stemOf('ControlRoom1.wav')).toBe('ControlRoom');
    expect(stemOf('kill_l_a.wav')).toBe('kill_l');
    expect(stemOf('Hitb.wav')).toBe('Hitb'); // 구분자 없는 글자는 이름의 일부
    expect(stemOf('a.wav')).toBe('a');
  });
  it('모두 같은 머리면 뗀다', () => {
    const f = dropCommonPrefix(['sfx_hit', 'sfx_kill', 'sfx_alarm']);
    expect(f('sfx_hit')).toBe('hit');
    expect(dropCommonPrefix(['hit'])('hit')).toBe('hit');
    expect(dropCommonPrefix(['hit', 'hat'])('hit')).toBe('hit');
  });
  it('같은 이름은 한 이벤트의 후보가 되고, 이미 있는 이벤트에는 더한다', () => {
    const p = newProject();
    const t1 = groupIntoEvents(p, [
      { fileId: 'a', name: 'sfx_hit_a.wav', dir: 'sfx', dur: 0.5 },
      { fileId: 'b', name: 'sfx_hit_b.wav', dir: 'sfx', dur: 0.5 },
      { fileId: 'c', name: 'sfx_kill_a.wav', dir: 'sfx', dur: 1 },
    ]);
    expect(p.events.map((e) => e.name).sort()).toEqual(['hit', 'kill']);
    expect(p.events.find((e) => e.name === 'hit')!.clips.map((c) => c.file)).toEqual(['a', 'b']);
    expect(new Set(t1).size).toBe(2);
    groupIntoEvents(p, [{ fileId: 'd', name: 'hit_c.wav', dir: 'sfx', dur: 0.5 }]);
    expect(p.events).toHaveLength(2);
    expect(p.events.find((e) => e.name === 'hit')!.clips).toHaveLength(3);
  });
  it('긴 파일은 음악 버스로 가고 흔들지 않는다', () => {
    const p = newProject();
    groupIntoEvents(p, [{ fileId: 'm', name: 'theme.ogg', dir: '', dur: 95 }]);
    expect(p.events[0].bus).toBe('music');
    expect(p.events[0].pitch).toBe(0);
  });
  it('파일을 지우면 후보와 음악에서도 빠진다', () => {
    const p = newProject();
    p.files.x = { id: 'x', name: 'x.wav', path: 'audio/x.wav', dur: 1, mom: -20, avg: -25, size: 10 };
    groupIntoEvents(p, [{ fileId: 'x', name: 'x.wav', dir: '', dur: 1 }]);
    p.music.layers.push({ id: 'l', name: 'l', file: 'x', gain: 0 });
    removeFile(p, 'x');
    expect(p.events[0].clips).toHaveLength(0);
    expect(p.music.layers[0].file).toBeNull();
  });
});

describe('체감 음량 보정', () => {
  it('목표와의 차이를 −40~+12 dB로 자른다', () => {
    expect(trim(-24, { mom: -18, avg: -26 }, false)).toBe(-6);
    expect(trim(-24, { mom: -18, avg: -26 }, true)).toBe(2);
    expect(trim(-10, { mom: -40, avg: -45 }, false)).toBe(12);
    expect(trim(null, { mom: -18, avg: -26 }, false)).toBe(0);
  });
});

describe('되돌리기', () => {
  it('같은 열쇠의 연속 변경은 한 걸음이다', () => {
    const h = new History();
    h.record('a', 'k'); h.record('b', 'k'); h.record('c', 'k');
    expect(h.undo('d')).toBe('a');
    expect(h.undo('a')).toBeNull();
    expect(h.redo('a')).toBe('d');
  });
  it('새 변경은 다시 하기를 지운다', () => {
    const h = new History();
    h.record('a'); h.record('b');
    expect(h.undo('c')).toBe('b');
    h.record('x');
    expect(h.canRedo).toBe(false);
  });
});

describe('내보내기 묶음', () => {
  it('묶고 다시 열면 같은 프로젝트와 파일이 나온다', async () => {
    const p = newProject('시험');
    p.files.a = { id: 'a', name: 'a.wav', path: 'audio/a.wav', dur: 1, mom: -20, avg: -25, size: 3 };
    groupIntoEvents(p, [{ fileId: 'a', name: 'a.wav', dir: '', dur: 1 }]);
    const zip = await exportBundle(p, async () => new Uint8Array([1, 2, 3]), '// runtime');
    const back = importBundle(zip);
    expect(back.project.name).toBe('시험');
    expect(back.project.events[0].clips[0].file).toBe('a');
    expect([...back.files.get('audio/a.wav')!]).toEqual([1, 2, 3]);
    expect(back.files.has('sound-runtime.js')).toBe(true);
  });
  it('README에 이벤트 이름과 부르는 법이 있다', () => {
    const p = newProject();
    groupIntoEvents(p, [{ fileId: 'a', name: 'jump_a.wav', dir: 'player', dur: 0.3 }]);
    const r = readme(p);
    expect(r).toContain("sound.play('jump')");
    expect(r).toContain('| jump | player |');
  });
  it('다른 형식은 거절한다', () => {
    expect(() => normalize({ hello: 1 })).toThrow();
  });
});
