// 브라우저 저장소(IndexedDB). 프로젝트 JSON과 소리 파일을 이 기기에 둔다. 어디에도 올리지 않는다

import type { Project } from '../engine/types';

export interface ProjectRow { id: string; name: string; updated: number; files: number; project: Project }

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((ok, no) => {
    const r = indexedDB.open('sound-editor', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('projects', { keyPath: 'id' });
      r.result.createObjectStore('blobs');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  return dbp;
}

function req<T>(r: IDBRequest<T>): Promise<T> { return new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); }
async function tx(store: string, mode: IDBTransactionMode) { return (await db()).transaction(store, mode).objectStore(store); }

export async function listProjects(): Promise<Omit<ProjectRow, 'project'>[]> {
  const rows = (await req((await tx('projects', 'readonly')).getAll())) as ProjectRow[];
  return rows.map(({ id, name, updated, files }) => ({ id, name, updated, files })).sort((a, b) => b.updated - a.updated);
}

export async function getProject(id: string): Promise<Project | null> {
  const row = (await req((await tx('projects', 'readonly')).get(id))) as ProjectRow | undefined;
  return row?.project ?? null;
}

export async function putProject(p: Project) {
  const row: ProjectRow = { id: p.id, name: p.name, updated: Date.now(), files: Object.keys(p.files).length, project: p };
  await req((await tx('projects', 'readwrite')).put(row));
}

export async function deleteProject(id: string) {
  await req((await tx('projects', 'readwrite')).delete(id));
  const s = await tx('blobs', 'readwrite');
  await req(s.delete(IDBKeyRange.bound(`${id}/`, `${id}/￿`)));
}

export async function putBlob(pid: string, fid: string, b: Blob) { await req((await tx('blobs', 'readwrite')).put(b, `${pid}/${fid}`)); }
export async function getBlob(pid: string, fid: string): Promise<Blob | null> { return ((await req((await tx('blobs', 'readwrite')).get(`${pid}/${fid}`))) as Blob | undefined) ?? null; }
export async function deleteBlob(pid: string, fid: string) { await req((await tx('blobs', 'readwrite')).delete(`${pid}/${fid}`)); }

const LAST = 'sound-editor.last';
export function lastProjectId() { try { return localStorage.getItem(LAST); } catch { return null; } }
export function setLastProject(id: string) { try { localStorage.setItem(LAST, id); } catch { /* 무시 */ } }
