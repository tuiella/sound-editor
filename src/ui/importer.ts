// 소리 파일 들이기: 읽고, 풀어서 길이와 체감 음량을 재고, 이 기기에 저장하고, 이름으로 이벤트를 묶는다.
// zip(내보낸 묶음)이나 project.json이면 프로젝트로 연다.

import { loudness } from '../engine/loudness';
import type { FileMeta, Project } from '../engine/types';
import { importBundle } from '../model/bundle';
import { folderOf, groupIntoEvents, normalize, safeName, uid, type Incoming } from '../model/project';
import { listProjects, putBlob, putProject } from '../model/store';
import { S, log, mutate, replaceProject, select, status } from './state';
import { toast } from './util';

const AUDIO = /\.(wav|ogg|oga|mp3|flac|m4a|aac|opus|webm)$/i;
export interface InFile { file: File; path: string }

export async function takeFiles(list: InFile[], o: { into?: string; group?: boolean } = {}) {
  const projects = list.filter((f) => /\.(zip|json)$/i.test(f.file.name));
  if (projects.length) { await openProjectFile(projects[0].file); return; }
  const audio = list.filter((f) => AUDIO.test(f.file.name));
  if (!audio.length) { toast('소리 파일이 없다'); return; }
  const fresh: Incoming[] = [];
  let n = 0; let bad = 0;
  for (const f of audio) {
    status(`파일 읽는 중 ${++n}/${audio.length}: ${f.file.name}`);
    const dup = Object.values(S.p.files).find((m) => m.name === f.file.name && m.size === f.file.size);
    if (dup) { fresh.push({ fileId: dup.id, name: f.file.name, dir: folderOf(f.path), dur: dup.dur }); continue; }
    try {
      const meta = await readOne(f.file);
      await putBlob(S.p.id, meta.id, f.file);
      mutate((p) => { p.files[meta.id] = meta; }, { views: false });
      fresh.push({ fileId: meta.id, name: f.file.name, dir: folderOf(f.path), dur: meta.dur });
    } catch (e) { bad++; log(`${f.file.name}: 읽지 못했다 (${(e as Error).message})`, 'err'); }
  }
  status('');
  if (!fresh.length) { toast('넣은 파일을 읽지 못했다'); return; }
  let touched: string[] = [];
  mutate((p) => {
    if (o.into) {
      const e = p.events.find((x) => x.id === o.into);
      if (e) for (const f of fresh) if (!e.clips.some((c) => c.file === f.fileId)) e.clips.push({ file: f.fileId, on: true });
      touched = o.into ? [o.into] : [];
    } else if (o.group !== false) touched = groupIntoEvents(p, fresh);
  });
  const evs = new Set(touched).size;
  toast(o.into ? `후보 ${fresh.length}개 추가` : `파일 ${fresh.length}개, 이벤트 ${evs}개${bad ? `, 실패 ${bad}개` : ''}`);
  if (!o.into && touched.length) { S.tab = 'events'; select('event', touched[0]); }
}

export async function readOne(file: File | Blob, name = (file as File).name): Promise<FileMeta> {
  const bytes = await file.arrayBuffer();
  const buf = await S.ctx.decodeAudioData(bytes.slice(0));
  const l = loudness(buf);
  return { id: uid('f'), name, path: `audio/${uniquePath(S.p, name)}`, dur: Math.round(buf.duration * 1000) / 1000, mom: l.mom, avg: l.avg, size: file.size };
}

function uniquePath(p: Project, name: string) {
  const base = safeName(name); const taken = new Set(Object.values(p.files).map((f) => f.path));
  if (!taken.has(`audio/${base}`)) return base;
  const dot = base.lastIndexOf('.'); const stem = dot > 0 ? base.slice(0, dot) : base; const ext = dot > 0 ? base.slice(dot) : '';
  let i = 2; while (taken.has(`audio/${stem}_${i}${ext}`)) i++;
  return `${stem}_${i}${ext}`;
}

// 끌어다 놓은 파일과 폴더를 모은다. 폴더 항목은 놓는 순간에만 꺼낼 수 있어 이 함수는 drop 처리 안에서 바로 불러야 한다
export function collectDrop(dt: DataTransfer): Promise<InFile[]> {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return Promise.resolve([...dt.files].map((f) => ({ file: f, path: f.name })));
  return walk(entries);
}
async function walk(entries: FileSystemEntry[]): Promise<InFile[]> {
  const out: InFile[] = [];
  for (const e of entries) {
    if (e.isFile) {
      const file = await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no));
      out.push({ file, path: e.fullPath.replace(/^\//, '') });
    } else if (e.isDirectory) {
      const r = (e as FileSystemDirectoryEntry).createReader();
      const kids: FileSystemEntry[] = [];
      for (;;) { const batch = await new Promise<FileSystemEntry[]>((ok, no) => r.readEntries(ok, no)); if (!batch.length) break; kids.push(...batch); }
      out.push(...(await walk(kids)));
    }
  }
  return out;
}

// 내보낸 묶음(zip)이나 project.json을 새 프로젝트로 연다
export async function openProjectFile(file: File) {
  status('프로젝트를 여는 중');
  try {
    let project: Project; let files = new Map<string, Uint8Array>();
    if (/\.zip$/i.test(file.name)) ({ project, files } = importBundle(new Uint8Array(await file.arrayBuffer())));
    else project = normalize(JSON.parse(await file.text()));
    await adopt(project, async (path) => files.get(path) ?? null);
    toast(`${project.name} 열림${files.size ? '' : ' (소리 파일 없음)'}`);
  } catch (e) { toast(`열지 못했다: ${(e as Error).message}`); }
  status('');
}

// 이 기기에 같은 이름의 프로젝트가 있으면 뒤에 번호를 붙인다. 메뉴에서 구별되게
export async function freeName(name: string) {
  const taken = new Set((await listProjects().catch(() => [])).map((r) => r.name));
  if (!taken.has(name)) return name;
  let i = 2; while (taken.has(`${name} ${i}`)) i++;
  return `${name} ${i}`;
}

// 프로젝트를 새 id로 이 기기에 들인다(같은 묶음을 두 번 열어도 따로 산다)
export async function adopt(project: Project, bytesOf: (path: string) => Promise<Uint8Array | ArrayBuffer | null>) {
  project.id = uid('p');
  project.name = await freeName(project.name);
  let i = 0; const all = Object.values(project.files);
  for (const f of all) {
    status(`소리 파일 저장 중 ${++i}/${all.length}`);
    const b = await bytesOf(f.path);
    if (b) await putBlob(project.id, f.id, new Blob([b as BlobPart]));
  }
  await putProject(project);
  S.sel = { kind: null, id: '' };
  replaceProject(project, false);
}
