// 프로젝트 만들기, 고치기, 파일 이름으로 이벤트 묶기

import { FORMAT, VERSION, type Bus, type Music, type Project, type SoundEvent } from '../engine/types';

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

export const BUS_COLORS = ['#a594f7', '#52a9df', '#5fc59a', '#e4604f', '#e0a84a', '#d77fc0', '#8fb3c9'];

export function newProject(name = '새 프로젝트'): Project {
  const music: Music = {
    bus: 'music', bpm: 120, beats: 4, quantize: 'bar', fade: 1, hold: 2,
    layers: [], states: [{ id: uid('s'), name: '평시', layers: [] }, { id: uid('s'), name: '전투', layers: [] }], stingers: [],
    theme: { files: [], states: [], target: -32, fade: 2, rest: 30, resume: true },
  };
  music.theme.states = [music.states[0].id];
  return {
    format: FORMAT, version: VERSION, id: uid('p'), name,
    buses: [bus('music', '음악', 0), bus('sfx', '효과음', 1), bus('ui', 'UI', 2)],
    events: [], music, files: {}, seq: [], limiter: true,
  };
}

function bus(id: string, name: string, i: number): Bus { return { id, name, color: BUS_COLORS[i % BUS_COLORS.length], gain: 0 }; }

export function newBus(p: Project): Bus {
  let n = p.buses.length + 1; while (p.buses.some((b) => b.name === `버스 ${n}`)) n++;
  return { id: uid('b'), name: `버스 ${n}`, color: BUS_COLORS[p.buses.length % BUS_COLORS.length], gain: 0 };
}

export function newEvent(p: Project, name: string, folder = '', bus?: string): SoundEvent {
  const b = bus && p.buses.some((x) => x.id === bus) ? bus : p.buses.find((x) => x.id === 'sfx')?.id ?? p.buses[0]?.id ?? 'sfx';
  return {
    id: uid('e'), name: uniqueName(p, name), folder, bus: b, clips: [], pick: 'random', target: -20,
    pitch: 5, vol: 1, gain: 0, cooldown: 0, limit: 0, loop: /loop|amb/i.test(name), note: '',
  };
}

export function uniqueName(p: Project, name: string, self?: string) {
  const taken = new Set(p.events.filter((e) => e.id !== self).map((e) => e.name));
  if (!taken.has(name)) return name;
  let i = 2; while (taken.has(`${name}_${i}`)) i++;
  return `${name}_${i}`;
}

// 파일 이름의 끝에 붙은 변형 표시(_a, -2, 03, (1))를 뗀 이름. 이 이름이 같은 파일은 한 이벤트의 후보가 된다
export function stemOf(fileName: string) {
  const s = fileName.replace(/\.[a-z0-9]{2,4}$/i, '');
  const t = s.replace(/(?:[\s_\-.]+(?:[a-h]|\d{1,3}|\(\d+\))|\d{1,3}|\s*\(\d+\))$/i, '');
  return t || s;
}

// 이번에 넣는 파일들이 모두 같은 머리(sfx_ 같은)로 시작하면 이벤트 이름에서 뗀다
export function dropCommonPrefix(stems: string[]) {
  const uniq = [...new Set(stems)];
  if (uniq.length < 2) return (s: string) => s;
  let pre = uniq[0];
  for (const s of uniq) while (pre && !s.startsWith(pre)) pre = pre.slice(0, -1);
  const cut = Math.max(pre.lastIndexOf('_'), pre.lastIndexOf('-')) + 1;
  if (cut <= 0) return (s: string) => s;
  const head = pre.slice(0, cut);
  return (s: string) => (s.startsWith(head) && s.length > head.length ? s.slice(head.length) : s);
}

export interface Incoming { fileId: string; name: string; dir: string; dur: number }

// 새로 들어온 파일을 이벤트로 묶는다. 같은 이름의 이벤트가 이미 있으면 후보로 더한다. 만든 이벤트와 고친 이벤트의 id를 돌려준다
export function groupIntoEvents(p: Project, list: Incoming[]): string[] {
  const strip = dropCommonPrefix(list.map((f) => stemOf(f.name)));
  const touched: string[] = [];
  const byKey = new Map<string, Incoming[]>();
  for (const f of list) {
    const key = `${f.dir}\u0000${strip(stemOf(f.name))}`;
    byKey.set(key, [...(byKey.get(key) ?? []), f]);
  }
  for (const [key, fs] of byKey) {
    const [dir, name] = key.split('\u0000');
    let e = p.events.find((x) => x.name === name);
    if (!e) {
      const long = fs.every((f) => f.dur > 30);
      e = newEvent(p, name, dir, long ? p.buses.find((b) => b.id === 'music')?.id : undefined);
      if (long) { e.target = -26; e.pitch = 0; e.vol = 0; }
      if (fs.length === 1) { e.pitch = long ? 0 : 3; e.vol = 0; }
      p.events.push(e);
    }
    for (const f of fs) if (!e.clips.some((c) => c.file === f.fileId)) e.clips.push({ file: f.fileId, on: true });
    touched.push(e.id);
  }
  return touched;
}

export function folderOf(path: string) {
  const parts = path.split('/').filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 2] : '';
}

// 불러온 JSON을 지금 형식으로 맞춘다. 빠진 값은 기본값으로 채운다
export function normalize(raw: unknown): Project {
  const r = raw as Partial<Project>;
  if (!r || r.format !== FORMAT) throw new Error('사운드 에디터 프로젝트 파일이 아니다');
  const base = newProject(r.name ?? '불러온 프로젝트');
  const p: Project = { ...base, ...r, music: { ...base.music, ...(r.music ?? {}) } } as Project;
  p.music.theme = { ...base.music.theme, states: [], ...(r.music?.theme ?? {}) };
  p.buses = (r.buses?.length ? r.buses : base.buses).map((b, i) => ({ ...b, color: b.color ?? BUS_COLORS[i % BUS_COLORS.length], gain: b.gain ?? 0 }));
  p.events = (r.events ?? []).map((e) => ({ ...newEvent(base, e.name ?? '이벤트'), ...e }));
  p.files = r.files ?? {};
  p.seq = r.seq ?? [];
  p.version = VERSION;
  return p;
}

export function eventsUsing(p: Project, fileId: string) {
  return p.events.filter((e) => e.clips.some((c) => c.file === fileId));
}

export function removeFile(p: Project, fileId: string) {
  delete p.files[fileId];
  for (const e of p.events) e.clips = e.clips.filter((c) => c.file !== fileId);
  for (const l of p.music.layers) if (l.file === fileId) l.file = null;
  for (const s of p.music.stingers) if (s.file === fileId) s.file = null;
  p.music.theme.files = p.music.theme.files.filter((f) => f !== fileId);
}

export function safeName(name: string) {
  return name.normalize('NFC').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'sound';
}
