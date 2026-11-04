// 편집기의 상태 한 곳. 프로젝트를 바꾸는 일은 모두 mutate를 거친다(되돌리기 기록, 엔진 반영, 자동 저장, 다시 그리기)

import { SoundEngine } from '../engine/engine';
import { MusicPlayer } from '../engine/music';
import type { Project } from '../engine/types';
import { History } from '../model/history';
import { newProject } from '../model/project';
import { getBlob, putProject, setLastProject } from '../model/store';
import { $, setText } from './util';

export type Sel = { kind: 'event' | 'music' | 'file' | null; id: string };
export type ViewName = 'list' | 'insp' | 'timeline' | 'mixer' | 'chrome';

const ctx = new AudioContext();
const first = newProject();

export const S = {
  p: first as Project,
  ctx,
  eng: new SoundEngine(ctx, first, async (f) => {
    const b = await getBlob(S.p.id, f.id);
    if (!b) throw new Error(`파일이 없다: ${f.name}`);
    return b.arrayBuffer();
  }),
  music: null as unknown as MusicPlayer,
  hist: new History(),
  sel: { kind: null, id: '' } as Sel,
  tab: 'events' as 'events' | 'files',
  filter: '',
  closed: new Set<string>(),
  seqSel: '',
  busy: '',
};
S.music = new MusicPlayer(S.eng);

const views: Partial<Record<ViewName, () => void>> = {};
export function view(name: ViewName, fn: () => void) { views[name] = fn; }
export function render(...names: ViewName[]) {
  for (const n of names.length ? names : (Object.keys(views) as ViewName[])) views[n]?.();
}

// 프로젝트를 바꾼다. key가 같고 0.8초 안에 이어지면(막대를 끄는 동안) 되돌리기 한 걸음으로 친다
export function mutate(fn: (p: Project) => void, o: { key?: string; views?: ViewName[] | false } = {}) {
  const before = JSON.stringify(S.p);
  fn(S.p);
  if (JSON.stringify(S.p) === before) return;
  S.hist.record(before, o.key);
  changed();
  if (o.views !== false) render(...(o.views ?? []));
  else render('chrome');
}

export function changed() {
  S.eng.setProject(S.p);
  S.music.refresh();
  scheduleSave();
}

// 되돌리기 또는 다른 프로젝트를 열 때 통째로 바꾼다
export function replaceProject(p: Project, keepHistory = true) {
  const sameProject = p.id === S.p.id;
  if (!sameProject) { S.music.stop(0.2); S.eng.stop(undefined, 0.05); }
  S.p = p;
  if (!keepHistory || !sameProject) S.hist.clear();
  if (S.sel.kind === 'event' && !p.events.some((e) => e.id === S.sel.id)) S.sel = { kind: null, id: '' };
  if (S.sel.kind === 'file' && !p.files[S.sel.id]) S.sel = { kind: null, id: '' };
  S.eng.setProject(p);
  S.music.refresh();
  setLastProject(p.id);
  render();
}

export function undo() {
  const prev = S.hist.undo(JSON.stringify(S.p)); if (!prev) return;
  replaceProject(JSON.parse(prev)); scheduleSave();
}
export function redo() {
  const next = S.hist.redo(JSON.stringify(S.p)); if (!next) return;
  replaceProject(JSON.parse(next)); scheduleSave();
}

let saveT = 0;
export function scheduleSave() {
  $('#sbSave')?.classList.add('dirty'); setText('#sbSave', '저장 중');
  clearTimeout(saveT);
  saveT = window.setTimeout(saveNow, 500);
}
export async function saveNow() {
  clearTimeout(saveT);
  try { await putProject(S.p); setText('#sbSave', '저장됨'); $('#sbSave')?.classList.remove('dirty'); }
  catch (e) { setText('#sbSave', '저장 못 함'); log(`저장하지 못했다: ${(e as Error).message}`, 'err'); }
}

export function select(kind: Sel['kind'], id = '') {
  S.sel = { kind, id };
  render('list', 'insp');
}

export function status(text: string) { setText('#status', text || '준비'); }

// 재생 기록. at이 있으면 그 소리가 나는 순간에 적는다
let logBase = 0;
export function logBaseAt(t: number) { logBase = t; }
export function log(text: string, kind = '', at?: number) {
  const el = $('#log'); if (!el) return;
  const t = Math.max(0, (at ?? S.ctx.currentTime) - logBase);
  const row = document.createElement('div');
  row.innerHTML = `<span class="t">${t.toFixed(2)}</span><span class="${kind ? `k-${kind}` : ''}"></span>`;
  (row.lastChild as HTMLElement).textContent = text;
  const delay = at ? Math.max(0, (at - S.ctx.currentTime) * 1000) : 0;
  setTimeout(() => { el.appendChild(row); while (el.children.length > 600) el.firstChild!.remove(); el.scrollTop = el.scrollHeight; }, delay);
}

export const busOf = (id: string) => S.p.buses.find((b) => b.id === id);
export const busColor = (id: string) => busOf(id)?.color ?? '#8fb3c9';
