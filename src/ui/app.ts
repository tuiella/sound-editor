// 앱 본체: 시작, 툴바, 프로젝트 메뉴, 단축키, 끌어다 놓기, 내보내기, 재생 기록

import { dB, type PlayInfo } from '../engine/engine';
import type { MusicChange } from '../engine/music';
import { exportBundle } from '../model/bundle';
import type { Project } from '../engine/types';
import { newEvent, newProject, normalize, safeName, uid } from '../model/project';
import { deleteProject, getBlob, getProject, lastProjectId, listProjects, putProject } from '../model/store';
import { adopt, collectDrop, freeName, openProjectFile, readOne, takeFiles, type InFile } from './importer';
import { initInspector, redrawWaves } from './inspector';
import { initLayout } from './layout';
import { initMixer, meterLoop } from './mixer';
import { flashRow, focusSel, initSidebar } from './sidebar';
import { S, log, mutate, redo, render, replaceProject, saveNow, select, status, undo, view } from './state';
import { T, deleteSelectedItem, initTimeline, playSeq, recordItem, stopSeq } from './timeline';
import { $, SPRITE, download, esc, fmtSize, icon, isTyping, setText, toast } from './util';
import { putBlob } from '../model/store';

const BASE = import.meta.env.BASE_URL;

// ---- 툴바와 상태 줄 ----
let shownPid = '';
view('chrome', () => {
  if (shownPid !== S.p.id) { shownPid = S.p.id; closeRename(); }
  setText('#projName', S.p.name);
  document.title = `${S.p.name} | 사운드 에디터`;
  $<HTMLButtonElement>('#undo').disabled = !S.hist.canUndo;
  $<HTMLButtonElement>('#redo').disabled = !S.hist.canRedo;
  const files = Object.values(S.p.files);
  setText('#sbFiles', `파일 ${files.length}개, ${fmtSize(files.reduce((a, f) => a + f.size, 0))}`);
  setText('#sbRate', `${(S.ctx.sampleRate / 1000).toFixed(1)} kHz`);
  chips();
});

function chips() {
  const m = S.p.music; const ready = m.layers.some((l) => l.file);
  $('#chips').innerHTML = ready ? m.states.map((s, i) => `<button data-chip="${s.id}" draggable="true" class="${S.music.state === s.id ? (S.music.pendingAt > S.ctx.currentTime + 0.01 ? 'pending' : 'on') : S.music.want === s.id ? 'pending' : ''}" >${esc(s.name)}<span class="k">${i < 9 ? i + 1 : ''}</span></button>`).join('')
    : '<button data-chip="">음악 없음</button>';
}

// ---- 소리 내기 ----
function playEvent(id: string) {
  void S.eng.play(id, { source: 'user' });
}
async function previewFile(file: string, eventId?: string) {
  const f = S.p.files[file]; if (!f) return;
  const e = eventId ? S.p.events.find((x) => x.id === eventId) : undefined;
  let b: AudioBuffer; try { b = await S.eng.buffer(file); } catch { toast('파일을 읽지 못했다'); return; }
  const { trim } = await import('../engine/loudness');
  const g = e ? trim(e.target, f, e.loop) + e.gain : 0;
  const src = S.ctx.createBufferSource(); src.buffer = b;
  const gn = S.ctx.createGain(); gn.gain.value = dB(g);
  src.connect(gn); gn.connect(e ? S.eng.bus(e.bus) : S.eng.master); src.start();
  if (f.dur > 30) previews.push(src);
  log(`듣기 ${f.name}${e ? ` ${g >= 0 ? '+' : ''}${g.toFixed(0)} dB` : ''}`);
}
const previews: AudioBufferSourceNode[] = [];
function stopEverything() {
  stopSeq(); S.music.stop(0.4); S.eng.stop(undefined, 0.05);
  for (const p of previews.splice(0)) { try { p.stop(); } catch { /* 이미 멈춤 */ } }
  status('');
}

function playSelection() {
  const s = S.sel;
  if (s.kind === 'event') playEvent(s.id);
  else if (s.kind === 'music') { if (S.music.playing) S.music.stop(1); else void S.music.play(S.music.state ?? S.p.music.states[0]?.id); setTimeout(() => render('insp', 'chrome'), 60); }
  else if (s.kind === 'file') void previewFile(s.id);
}

// ---- 프로젝트 메뉴 ----
let pop: HTMLElement | null = null;
function closePop() { pop?.remove(); pop = null; }
function openPop(anchor: HTMLElement, html: string, onClick: (el: HTMLElement) => void) {
  closePop();
  pop = document.createElement('div'); pop.className = 'pop'; pop.setAttribute('role', 'menu'); pop.innerHTML = html;
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left))}px`;
  pop.style.top = `${r.bottom + 6}px`;
  pop.addEventListener('click', (e) => { const el = (e.target as HTMLElement).closest<HTMLElement>('[data-mi]'); if (el) { closePop(); onClick(el); } });
  pop.querySelector<HTMLElement>('[data-mi]')?.focus();
}

async function projectMenu() {
  const rows = await listProjects();
  const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`; };
  openPop($('#projBtn'), `
    <button class="mi" data-mi="new">${icon('plus')}새 프로젝트</button>
    <button class="mi" data-mi="example">${icon('box')}예제 프로젝트 열기<small>오션웍스</small></button>
    <button class="mi" data-mi="open">${icon('up')}묶음 열기<small>.zip</small></button>
    <hr><h4>이 기기의 프로젝트</h4>
    <div class="projs">${rows.map((r) => `<button class="mi${r.id === S.p.id ? ' cur' : ''}" data-mi="go" data-id="${r.id}">${esc(r.name)}<small>파일 ${r.files}, ${ago(r.updated)}</small></button>`).join('')}</div>
    <hr>
    <button class="mi" data-mi="rename">${icon('pen')}이름 바꾸기</button>
    <button class="mi danger" data-mi="delete">${icon('trash')}이 프로젝트 지우기</button>`, (el) => {
    const act = el.dataset.mi;
    if (act === 'new') void openNew();
    if (act === 'example') void openExample();
    if (act === 'open') $<HTMLInputElement>('#pickZip').click();
    if (act === 'go' && el.dataset.id && el.dataset.id !== S.p.id) void openSaved(el.dataset.id);
    if (act === 'rename') renameProject();
    if (act === 'delete') void removeProject();
  });
}

async function openNew() {
  await saveNow();
  const p = newProject(await freeName('새 프로젝트')); await putProject(p);
  S.sel = { kind: null, id: '' }; T.from = 0; replaceProject(p, false);
  renameProject();
}
async function openSaved(id: string) {
  await saveNow();
  const p = await getProject(id); if (!p) { toast('그 프로젝트를 찾지 못했다'); return; }
  S.sel = { kind: null, id: '' }; T.from = 0; replaceProject(normalize(p), false);
}
// 프로젝트 이름 칸. 하나만 띄우고, 다른 프로젝트로 넘어가면 닫는다
function closeRename() { $('.projname')?.remove(); $('#projBtn').hidden = false; }
function renameProject() {
  closeRename();
  const btn = $('#projBtn'); const name = S.p.name; const pid = S.p.id;
  btn.hidden = true;
  const inp = document.createElement('input'); inp.type = 'text'; inp.className = 'projname'; inp.value = name; inp.setAttribute('aria-label', '프로젝트 이름');
  btn.after(inp); inp.focus(); inp.select();
  const done = () => {
    if (!inp.isConnected) return;
    const v = inp.value.trim(); closeRename();
    if (v && v !== name && S.p.id === pid) mutate((p) => { p.name = v; }, { views: ['chrome'] });
  };
  inp.addEventListener('keydown', (k) => { if (k.key === 'Enter') done(); if (k.key === 'Escape') { inp.value = name; done(); } k.stopPropagation(); });
  inp.addEventListener('blur', done);
}
async function removeProject() {
  if (!confirm(`${S.p.name}을 지울까? 되돌릴 수 없다.`)) return;
  const id = S.p.id; await deleteProject(id);
  const rows = await listProjects();
  if (rows[0]) await openSaved(rows[0].id); else { const p = newProject(); await putProject(p); replaceProject(p, false); }
  toast('프로젝트를 지웠다');
}

async function openExample() {
  status('예제 프로젝트를 받는 중');
  try {
    const base = `${BASE}examples/oceanworks/`;
    const p = normalize(await (await fetch(`${base}project.json`)).json());
    await saveNow();
    await adopt(p, async (path) => { const r = await fetch(base + path); return r.ok ? r.arrayBuffer() : null; });
    S.tab = 'events'; select('music');
    toast('예제 프로젝트를 열었다');
  } catch (e) { toast(`예제를 열지 못했다: ${(e as Error).message}`); }
  status('');
}

async function exportZip() {
  await saveNow();
  status('묶음을 만드는 중');
  try {
    const rt = await fetch(`${BASE}runtime/sound-runtime.js`).then((r) => (r.ok ? r.text() : null)).catch(() => null);
    const zip = await exportBundle(S.p, async (fid) => { const b = await getBlob(S.p.id, fid); return b ? new Uint8Array(await b.arrayBuffer()) : null; }, rt);
    download(`${safeName(S.p.name)}-sound.zip`, zip, 'application/zip');
    toast(`내보냄 ${fmtSize(zip.byteLength)}`);
    log(`내보내기 ${fmtSize(zip.byteLength)}`, 'step');
  } catch (e) { toast(`내보내지 못했다: ${(e as Error).message}`); }
  status('');
}

function keysPop() {
  const k = [['Space', '선택 재생'], ['Shift+Space', '테스트 장면 재생'], ['Esc', '모두 정지'], ['1~9', '음악 상태'], ['↑ ↓', '목록 이동'], ['더블클릭', '이벤트 재생, 페이더 0 dB, 버스 이름'], ['Delete', '삭제'], ['Ctrl+Z', '되돌리기'], ['Ctrl+Shift+Z', '다시 하기']];
  openPop($('#keysBtn'), `<h4>단축키</h4><div class="keys">${k.map(([a, b]) => `<kbd>${a}</kbd><span>${b}</span>`).join('')}</div><button class="mi" data-mi="x">닫기</button>`, () => {});
  if (pop) { const r = $('#keysBtn').getBoundingClientRect(); pop.style.left = `${Math.max(8, r.right - pop.offsetWidth)}px`; }
}

// ---- 시작 ----
export async function boot() {
  document.body.insertAdjacentHTML('afterbegin', SPRITE);
  initSidebar(); initInspector(); initTimeline(); initMixer(); initLayout();

  // 재생 기록, 목록 램프, 기록 모드
  S.eng.listeners.add((pi: PlayInfo) => {
    const e = pi.event;
    if (pi.skipped === 'cooldown') log(`${e.name}: 쿨타임 ${e.cooldown}초라 생략, ${pi.wait?.toFixed(1)}초 남음`, 'skip', pi.when);
    else if (pi.skipped === 'empty') log(`${e.name}: 쓰는 후보가 없다`, 'err', pi.when);
    else if (pi.skipped === 'missing') log(`${e.name}: ${pi.file?.name} 파일을 읽지 못했다`, 'err', pi.when);
    else {
      const pct = (pi.rate - 1) * 100;
      log(`${e.name}  ${pi.file?.name ?? ''}${Math.abs(pct) >= 0.05 ? `  음높이 ${pct > 0 ? '+' : ''}${pct.toFixed(1)}%` : ''}  ${pi.gain >= 0 ? '+' : ''}${pi.gain.toFixed(1)} dB`, '', pi.when);
      flashRow(e.id, pi.when);
    }
    if (pi.source === 'user') recordItem('event', e.id);
  });
  S.music.listeners.add((c: MusicChange) => {
    const name = (id: string | null | undefined) => S.p.music.states.find((s) => s.id === id)?.name ?? '';
    if (c.kind === 'start') log(`음악 시작: ${name(c.state)}`, 'music', c.at);
    else if (c.kind === 'state' && c.ref) log(`음악: ${name(c.ref)}까지 한 단계씩 내려간다(상태마다 ${S.p.music.hold}마디)`, 'music', c.at);
    else if (c.kind === 'state') log(`음악 → ${name(c.state)}`, 'music', c.at);
    else if (c.kind === 'stinger') log(`스팅어: ${S.p.music.stingers.find((s) => s.id === c.ref)?.name ?? ''}`, 'music', c.at);
    else if (c.kind === 'theme') log(`선율: ${S.p.files[c.ref ?? '']?.name ?? ''}`, 'music', c.at);
    else if (c.kind === 'theme-out') log(`선율 빠짐: ${S.p.files[c.ref ?? '']?.name ?? ''}`, 'music', c.at);
    else log('음악 멈춤', 'music', c.at);
    chips(); setTimeout(chips, Math.max(0, (c.at - S.ctx.currentTime) * 1000) + 30);
    if (S.sel.kind === 'music') { for (const tr of document.querySelectorAll<HTMLElement>('#insp [data-state]')) tr.classList.toggle('on', tr.dataset.state === S.music.state); }
  });

  // 툴바
  $('#projBtn').addEventListener('click', () => void projectMenu());
  $('#keysBtn').addEventListener('click', keysPop);
  $('#undo').addEventListener('click', undo);
  $('#redo').addEventListener('click', redo);
  $('#export').addEventListener('click', () => void exportZip());
  $('#stopAll').addEventListener('click', stopEverything);
  $('#logClear').addEventListener('click', () => { $('#log').innerHTML = ''; });
  $('#chips').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-chip]'); if (!b) return;
    if (!b.dataset.chip) { select('music'); return; }
    S.music.setState(b.dataset.chip); recordItem('state', b.dataset.chip); setTimeout(chips, 30);
  });
  $('#chips').addEventListener('dragstart', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-chip]'); if (b?.dataset.chip) e.dataTransfer?.setData('application/x-se-state', b.dataset.chip); });
  $('#addEvent').addEventListener('click', () => {
    let id = '';
    mutate((p) => { const folder = S.sel.kind === 'event' ? p.events.find((x) => x.id === S.sel.id)?.folder ?? '' : ''; const e = newEventFor(p, folder); id = e.id; p.events.push(e); });
    S.tab = 'events'; select('event', id);
    setTimeout(() => { const t = $<HTMLInputElement>('#insp .title-in'); t?.focus(); t?.select(); }, 0);
  });
  $('#addFiles').addEventListener('click', () => $<HTMLInputElement>('#pickFiles').click());

  // 파일 고르기 상자
  let into: { kind: 'event' | 'layers' | 'theme'; id?: string } | null = null;
  const fromInput = (inp: HTMLInputElement): InFile[] => [...(inp.files ?? [])].map((f) => ({ file: f, path: (f as File & { webkitRelativePath: string }).webkitRelativePath || f.name }));
  $<HTMLInputElement>('#pickFiles').addEventListener('change', async (e) => {
    const inp = e.target as HTMLInputElement; const list = fromInput(inp); inp.value = '';
    const target = into; into = null;
    if (target?.kind === 'layers') await addLayers(list);
    else if (target?.kind === 'theme') { const ids = await importRaw(list); if (ids.length) mutate((p) => { for (const f of ids) if (!p.music.theme.files.includes(f)) p.music.theme.files.push(f); }); }
    else await takeFiles(list, { into: target?.id });
  });
  $<HTMLInputElement>('#pickDir').addEventListener('change', async (e) => { const inp = e.target as HTMLInputElement; const list = fromInput(inp); inp.value = ''; await takeFiles(list); });
  $<HTMLInputElement>('#pickZip').addEventListener('change', async (e) => { const inp = e.target as HTMLInputElement; const f = inp.files?.[0]; inp.value = ''; if (f) await openProjectFile(f); });

  // 다른 화면이 보내는 요청
  document.addEventListener('se:play-event', (e) => playEvent((e as CustomEvent<string>).detail));
  document.addEventListener('se:play5', (e) => {
    const id = (e as CustomEvent<string>).detail; const t = S.ctx.currentTime + 0.05;
    for (let i = 0; i < 5; i++) void S.eng.play(id, { when: t + i * 0.7, force: true, source: 'user5' });
  });
  document.addEventListener('se:preview-file', (e) => { const d = (e as CustomEvent<string | { file: string; event?: string }>).detail; if (typeof d === 'string') void previewFile(d); else void previewFile(d.file, d.event); });
  document.addEventListener('se:pick-into', (e) => { into = { kind: 'event', id: (e as CustomEvent<string>).detail }; $<HTMLInputElement>('#pickFiles').click(); });
  document.addEventListener('se:pick-layers', () => { into = { kind: 'layers' }; $<HTMLInputElement>('#pickFiles').click(); });
  document.addEventListener('se:pick-theme', () => { into = { kind: 'theme' }; $<HTMLInputElement>('#pickFiles').click(); });
  document.addEventListener('se:example', () => void openExample());
  document.addEventListener('se:user-state', (e) => recordItem('state', (e as CustomEvent<string>).detail));
  document.addEventListener('se:user-stinger', (e) => recordItem('stinger', (e as CustomEvent<string>).detail));
  document.addEventListener('se:drop-into', async (e) => {
    const d = (e as CustomEvent<{ kind: string; fid?: string; files: Promise<InFile[]>; layer?: string; stinger?: string; event?: string }>).detail;
    if (d.kind === 'clips' && d.event) {
      if (d.fid) mutate((p) => { const ev = p.events.find((x) => x.id === d.event); if (ev && !ev.clips.some((c) => c.file === d.fid)) ev.clips.push({ file: d.fid!, on: true }); });
      else await takeFiles(await d.files, { into: d.event });
      return;
    }
    let fids: string[] = d.fid ? [d.fid] : [];
    if (!d.fid) fids = await importRaw(await d.files);
    if (!fids.length) return;
    if (d.kind === 'newlayer') { mutate((p) => { for (const f of fids) addLayer(p, f); }); return; }
    if (d.kind === 'theme') { mutate((p) => { for (const f of fids) if (!p.music.theme.files.includes(f)) p.music.theme.files.push(f); }); return; }
    if (d.kind === 'layer' && d.layer) mutate((p) => { const l = p.music.layers.find((x) => x.id === d.layer); if (l) l.file = fids[0]; });
    if (d.kind === 'stinger' && d.stinger) mutate((p) => { const s = p.music.stingers.find((x) => x.id === d.stinger); if (s) s.file = fids[0]; });
  });

  // 창 어디든 끌어다 놓기
  const cover = document.createElement('div'); cover.className = 'cover'; cover.hidden = true;
  cover.innerHTML = '<div><b>가져오기</b></div>';
  document.body.appendChild(cover);
  let depth = 0;
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
  window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; depth++; cover.hidden = false; });
  window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) cover.hidden = true; });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); cover.hidden = !!(e.target as HTMLElement).closest('[data-drop]'); } });
  window.addEventListener('drop', (e) => {
    depth = 0; cover.hidden = true;
    if (!hasFiles(e) || !e.dataTransfer) return;
    e.preventDefault();
    const p = collectDrop(e.dataTransfer);
    void p.then((list) => takeFiles(list));
  });

  // 단축키
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pop) { closePop(); return; }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && e.key.toLowerCase() === 'z') { if (isTyping(e.target)) return; e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { if (isTyping(e.target)) return; e.preventDefault(); redo(); return; }
    if (isTyping(e.target) || mod || e.altKey) return;
    if (e.code === 'Space') { e.preventDefault(); if (e.shiftKey) { if (T.run) stopSeq(); else playSeq(); } else playSelection(); return; }
    if (e.key === 'Escape') { stopEverything(); return; }
    if (/^[1-9]$/.test(e.key)) { const s = S.p.music.states[Number(e.key) - 1]; if (s && S.p.music.layers.some((l) => l.file)) { S.music.setState(s.id); recordItem('state', s.id); setTimeout(chips, 30); } return; }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (deleteSelectedItem()) { e.preventDefault(); return; }
      const row = (e.target as HTMLElement).closest<HTMLElement>('#list [data-ev]');
      if (row?.dataset.ev) {
        e.preventDefault(); const id = row.dataset.ev; const name = S.p.events.find((x) => x.id === id)?.name;
        mutate((p) => { p.events = p.events.filter((x) => x.id !== id); p.seq = p.seq.filter((s) => !(s.kind === 'event' && s.ref === id)); });
        S.sel = { kind: null, id: '' }; render(); toast(`${name} 삭제됨`);
      }
    }
  });
  document.addEventListener('pointerdown', (e) => { if (pop && !pop.contains(e.target as Node) && !(e.target as HTMLElement).closest('#projBtn, #keysBtn')) closePop(); });
  // 브라우저는 첫 입력 전에 소리를 막는다
  const unlock = () => { if (S.ctx.state !== 'running') void S.ctx.resume(); };
  window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
  let rs = 0; new ResizeObserver(() => { clearTimeout(rs); rs = window.setTimeout(redrawWaves, 120); }).observe($('#insp'));
  window.addEventListener('beforeunload', () => { void saveNow(); });

  // 마지막으로 연 프로젝트, 없으면 새 프로젝트
  let p = null;
  const last = lastProjectId();
  if (last) p = await getProject(last).catch(() => null);
  if (!p) { const rows = await listProjects().catch(() => []); if (rows[0]) p = await getProject(rows[0].id); }
  if (!p) { p = newProject(); await putProject(p).catch(() => null); }
  replaceProject(normalize(p), false);
  if (!S.sel.kind && S.p.events[0]) select('event', [...S.p.events].sort((a, b) => (a.folder + a.name).localeCompare(b.folder + b.name))[0].id);
  meterLoop();
  focusSel();
}

function newEventFor(p: Project, folder: string) {
  const ids = new Set(p.events.map((e) => e.name));
  let n = 1; while (ids.has(`새 이벤트 ${n}`)) n++;
  return newEvent(p, `새 이벤트 ${n}`, folder);
}

function addLayer(p: Project, fileId: string) {
  const f = p.files[fileId];
  const l = { id: uid('l'), name: (f?.name ?? '층').replace(/\.[a-z0-9]+$/i, ''), file: fileId, gain: 0 };
  p.music.layers.push(l);
  // 새 층은 가장 강한 상태에서만 켜 둔다. 아래 상태는 사용자가 칸을 켠다
  const top = p.music.states[p.music.states.length - 1]; if (top) top.layers.push(l.id);
}

// 이벤트로 묶지 않고 파일만 들인다(음악 층과 스팅어용)
async function importRaw(list: InFile[]): Promise<string[]> {
  const out: string[] = [];
  for (const f of list) {
    if (!/\.(wav|ogg|oga|mp3|flac|m4a|aac|opus|webm)$/i.test(f.file.name)) continue;
    const dup = Object.values(S.p.files).find((m) => m.name === f.file.name && m.size === f.file.size);
    if (dup) { out.push(dup.id); continue; }
    status(`파일 읽는 중: ${f.file.name}`);
    try { const meta = await readOne(f.file); await putBlob(S.p.id, meta.id, f.file); mutate((p) => { p.files[meta.id] = meta; }, { views: false }); out.push(meta.id); }
    catch (e) { log(`${f.file.name}: 읽지 못했다 (${(e as Error).message})`, 'err'); }
  }
  status('');
  return out;
}

async function addLayers(list: InFile[]) {
  const ids = await importRaw(list);
  if (ids.length) mutate((p) => { for (const f of ids) addLayer(p, f); });
}
