// 인스펙터: 고른 이벤트, 어댑티브 음악, 파일을 다룬다. 프로젝트가 비었으면 처음 화면을 보인다

import { trim } from '../engine/loudness';
import type { Music, SoundEvent } from '../engine/types';
import { eventsUsing, newEvent, removeFile, uid, uniqueName } from '../model/project';
import { deleteBlob } from '../model/store';
import { collectDrop } from './importer';
import { isPreviewing } from './preview';
import { S, busColor, busOf, mutate, render, select, view } from './state';
import { $, $$, drawWave, esc, fmtDur, fmtSize, icon, initRanges, peaksOf, setP, signed, toast } from './util';

const emit = (name: string, detail?: unknown) => document.dispatchEvent(new CustomEvent(name, { detail }));

view('insp', () => {
  const box = $('#insp'); const top = box.scrollTop;
  const focus = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement.dataset.focusKey : undefined;
  const s = S.sel;
  const ev = s.kind === 'event' ? S.p.events.find((e) => e.id === s.id) : undefined;
  if (!S.p.events.length && !Object.keys(S.p.files).length && s.kind !== 'music') box.innerHTML = welcomeHTML();
  else if (ev) box.innerHTML = eventHTML(ev);
  else if (s.kind === 'music') box.innerHTML = musicHTML(S.p.music);
  else if (s.kind === 'file' && S.p.files[s.id]) box.innerHTML = fileHTML(s.id);
  else box.innerHTML = '<p class="nosel">선택 없음</p>';
  box.scrollTop = top;
  initRanges(box);
  if (focus) $<HTMLElement>(`[data-focus-key="${focus}"]`, box)?.focus();
  void drawWaves();
});

function welcomeHTML() {
  return `<div class="welcome">
    <div class="dropzone" id="welcomeDrop">
      ${icon('down')}
      <b>파일이나 폴더를 끌어다 놓기</b>
      <div class="acts"><button class="btn primary big" data-act="pickFiles">${icon('file')}파일 고르기</button><button class="btn big" data-act="pickDir">${icon('folder')}폴더 고르기</button></div>
    </div>
    <div class="alt"><button class="btn" data-act="example">${icon('box')}예제 프로젝트 열기</button></div>
  </div>`;
}

const busSelect = (cur: string, attr: string) => `<select ${attr}>${S.p.buses.map((b) => `<option value="${b.id}"${b.id === cur ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select>`;
function prop(label: string, body: string) {
  return `<div class="prop"><span class="pl">${label}</span><div class="pv">${body}</div></div>`;
}
const range = (key: string, min: number, max: number, step: number, v: number, out: string, attrs = '') =>
  `<input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-f="${key}" data-focus-key="${key}" aria-label="${key}"${attrs}><output>${out}</output>`;

function eventHTML(e: SoundEvent) {
  const b = busOf(e.bus);
  const clips = e.clips;
  const folders = [...new Set(S.p.events.map((x) => x.folder).filter(Boolean))].sort();
  const rows = clips.map((c) => {
    const f = S.p.files[c.file];
    if (!f) return `<tr class="off"><td class="c-use"></td><td class="c-play"></td><td class="c-name" style="color:var(--err)">없는 파일</td><td class="c-wave"></td><td class="c-num"></td><td class="c-num"></td><td class="c-num"></td><td class="c-x"><button class="ib danger" data-act="rmclip" data-file="${c.file}" aria-label="후보에서 빼기">${icon('x')}</button></td></tr>`;
    const t = Math.round(trim(e.target, f, e.loop));
    return `<tr class="${c.on ? '' : 'off'}" data-clip="${c.file}">
      <td class="c-use"><input type="checkbox" data-clip-on="${c.file}"${c.on ? ' checked' : ''} aria-label="${esc(f.name)} 쓰기"></td>
      <td class="c-play"><button class="ib play${isPreviewing(c.file) ? ' on' : ''}" data-act="prev" data-file="${c.file}" aria-label="${esc(f.name)} 듣기">${icon(isPreviewing(c.file) ? 'stop' : 'play')}</button></td>
      <td class="c-name" title="${esc(f.name)}">${esc(f.name)}</td>
      <td class="c-wave"><canvas data-wave="${c.file}" aria-hidden="true"></canvas></td>
      <td class="c-num">${fmtDur(f.dur)}</td>
      <td class="c-num">${(e.loop ? f.avg : f.mom).toFixed(1)}</td>
      <td class="c-num trim${t < -6 ? ' cut' : ''}">${e.target === null ? '' : `${signed(t)} dB`}</td>
      <td class="c-x"><button class="ib danger" data-act="rmclip" data-file="${c.file}" aria-label="${esc(f.name)} 후보에서 빼기" title="후보에서 빼기">${icon('x')}</button></td>
    </tr>`;
  }).join('');
  const table = clips.length ? `<div class="tbl-wrap" data-drop="clips"><table class="grid-t"><thead><tr><th class="c-use">사용</th><th class="c-play"></th><th>파일</th><th>파형</th><th class="c-num">길이</th><th class="c-num" title="${e.loop ? '평균' : '최대 순간'} 체감 음량(LUFS)">원래</th><th class="c-num" title="목표 음량에 맞추려고 더하거나 빼는 dB">보정</th><th class="c-x"></th></tr></thead><tbody>${rows}</tbody></table></div>` : '';
  return `<header class="ins-head">
      <span class="bus-tag" style="--c:${b?.color ?? '#888'}">${esc(b?.name ?? e.bus)}</span>
      <input class="title-in" type="text" value="${esc(e.name)}" data-f="name" data-focus-key="name" spellcheck="false" aria-label="이벤트 이름">
      <span class="grow"></span>
      <button class="btn" data-act="play" title="재생 (Space)">${icon('play', 'live')}재생</button>
      <button class="btn" data-act="play5">5회 연속</button>
      ${e.loop ? `<button class="btn" data-act="stopev">${icon('stop')}멈춤</button>` : ''}
      <button class="ib" data-act="dup" aria-label="복제" title="복제">${icon('copy')}</button>
      <button class="ib danger" data-act="del" aria-label="삭제" title="삭제">${icon('trash')}</button>
    </header>
    <textarea class="note" rows="1" data-f="note" data-focus-key="note" placeholder="메모" aria-label="메모">${esc(e.note)}</textarea>
    <div class="ins-grid">
      <div class="ins-main">
        <div class="sub-h"><h3>후보</h3></div>
        ${table}
        <div class="dropline" data-drop="clips"><button class="btn" data-act="addclip">${icon('plus')}파일 추가</button></div>
      </div>
      <aside class="props">
        <div class="sub-h"><h3>재생</h3></div>
        ${prop('버스', busSelect(e.bus, 'data-f="bus" aria-label="버스"'))}
        ${prop('묶음', `<input type="text" list="folders" value="${esc(e.folder)}" data-f="folder" data-focus-key="folder" aria-label="묶음"><datalist id="folders">${folders.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`)}
        ${prop('고르기', `<div class="seg"><button data-pick="random" class="${e.pick === 'random' ? 'on' : ''}">무작위</button><button data-pick="order" class="${e.pick === 'order' ? 'on' : ''}">차례로</button></div>`)}
        ${prop('반복', `<label><input type="checkbox" data-f="loop"${e.loop ? ' checked' : ''}>멈출 때까지</label>`)}
        <div class="sub-h"><h3>크기</h3></div>
        ${prop('음량 맞춤', `<label><input type="checkbox" data-f="norm"${e.target !== null ? ' checked' : ''}>목표</label>${range('target', -48, -6, 1, e.target ?? -20, e.target === null ? '끔' : `${e.target} LUFS`, e.target === null ? ' disabled' : '')}`)}
        ${prop('더하기', range('gain', -24, 12, 0.5, e.gain, `${signed(e.gain, 1)} dB`))}
        <div class="sub-h"><h3>변형</h3></div>
        ${prop('음높이 ±', range('pitch', 0, 24, 0.5, e.pitch, `${e.pitch}%`))}
        ${prop('음량 ±', range('vol', 0, 6, 0.5, e.vol, `${e.vol} dB`))}
        <div class="sub-h"><h3>겹침</h3></div>
        ${prop('쿨타임', `<input type="number" min="0" max="60" step="0.1" value="${e.cooldown}" data-f="cooldown" data-focus-key="cooldown" aria-label="쿨타임">초`)}
        ${prop('동시 재생', `<input type="number" min="0" max="32" step="1" value="${e.limit}" data-f="limit" data-focus-key="limit" aria-label="동시 재생 한도">${e.limit ? '개까지' : '제한 없음'}`)}
      </aside>
    </div>`;
}

function musicHTML(m: Music) {
  const files = Object.values(S.p.files).sort((a, b) => a.name.localeCompare(b.name));
  const fileSel = (cur: string | null, attr: string) => `<select ${attr}><option value="">파일 없음</option>${files.map((f) => `<option value="${f.id}"${f.id === cur ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`;
  const playing = S.music.playing;
  const layers = m.layers.map((l) => `<tr data-layer="${l.id}" data-drop="layer">
      <td><input type="text" value="${esc(l.name)}" data-lf="name" data-id="${l.id}" data-focus-key="l-${l.id}" aria-label="층 이름"></td>
      <td>${fileSel(l.file, `data-lf="file" data-id="${l.id}" aria-label="층 파일"`)}</td>
      <td class="c-num">${l.file && S.p.files[l.file] ? fmtDur(S.p.files[l.file].dur) : ''}</td>
      <td class="c-lvl"><span class="lvl"><i data-lvl="${l.id}"></i></span></td>
      <td class="c-lvl"><div class="pv"><input type="range" min="-24" max="6" step="0.5" value="${l.gain}" data-lf="gain" data-id="${l.id}" aria-label="${esc(l.name)} 음량"><output>${signed(l.gain, 1)} dB</output></div></td>
      <td class="c-x"><button class="ib danger" data-act="rmlayer" data-id="${l.id}" aria-label="층 지우기">${icon('x')}</button></td>
    </tr>`).join('');
  const states = m.states.map((s, i) => `<tr class="state-row${S.music.state === s.id ? ' on' : ''}" data-state="${s.id}">
      <td><div class="pv"><button class="ib play" data-act="setstate" data-id="${s.id}" aria-label="${esc(s.name)} 상태로">${icon('play')}</button><input type="text" value="${esc(s.name)}" data-sf="name" data-id="${s.id}" data-focus-key="s-${s.id}" aria-label="상태 이름"></div></td>
      ${m.layers.map((l) => `<td class="c-mx"><input type="checkbox" data-cell="${s.id}:${l.id}"${s.layers.includes(l.id) ? ' checked' : ''} aria-label="${esc(s.name)}에서 ${esc(l.name)} 켜기"></td>`).join('')}
      <td class="c-acts"><div><button class="ib up" data-act="sup" data-id="${s.id}" aria-label="위로" title="위로"${i ? '' : ' disabled'}>${icon('chev')}</button><button class="ib danger" data-act="rmstate" data-id="${s.id}" aria-label="상태 지우기"${m.states.length > 1 ? '' : ' disabled'}>${icon('x')}</button></div></td>
    </tr>`).join('');
  const stingers = m.stingers.map((s) => `<tr data-stg="${s.id}" data-drop="stinger">
      <td><div class="pv"><button class="ib play" data-act="stinger" data-id="${s.id}" aria-label="${esc(s.name)} 치기">${icon('play')}</button><input type="text" value="${esc(s.name)}" data-gf="name" data-id="${s.id}" data-focus-key="g-${s.id}" aria-label="스팅어 이름"></div></td>
      <td>${fileSel(s.file, `data-gf="file" data-id="${s.id}" aria-label="스팅어 파일"`)}</td>
      <td><select data-gf="at" data-id="${s.id}" aria-label="치는 때"><option value="beat"${s.at === 'beat' ? ' selected' : ''}>다음 박</option><option value="bar"${s.at === 'bar' ? ' selected' : ''}>다음 마디</option></select></td>
      <td><select data-gf="then" data-id="${s.id}" aria-label="뒤 상태"><option value="">그대로</option>${m.states.map((x) => `<option value="${x.id}"${s.then === x.id ? ' selected' : ''}>${esc(x.name)}로</option>`).join('')}</select></td>
      <td class="c-num"><input type="number" min="0" max="40" step="1" value="${s.duck}" data-gf="duck" data-id="${s.id}" aria-label="덕킹 dB"></td>
      <td class="c-x"><button class="ib danger" data-act="rmstg" data-id="${s.id}" aria-label="스팅어 지우기">${icon('x')}</button></td>
    </tr>`).join('');
  const z = m.theme;
  const themeRows = z.files.map((fid) => {
    const f = S.p.files[fid]; if (!f) return '';
    const t = Math.round(trim(z.target, f, true));
    return `<tr class="on" data-drop="theme">
      <td class="c-play"><button class="ib play${isPreviewing(fid) ? ' on' : ''}" data-act="prev" data-file="${fid}" data-theme aria-label="${esc(f.name)} 듣기">${icon(isPreviewing(fid) ? 'stop' : 'play')}</button></td>
      <td class="c-name" title="${esc(f.name)}">${esc(f.name)}</td>
      <td class="c-num">${fmtDur(f.dur)}</td>
      <td class="c-num">${f.avg.toFixed(1)}</td>
      <td class="c-num trim${t < -6 ? ' cut' : ''}">${z.target === null ? '' : `${signed(t)} dB`}</td>
      <td class="c-x"><button class="ib danger" data-act="rmtheme" data-file="${fid}" aria-label="${esc(f.name)} 빼기">${icon('x')}</button></td>
    </tr>`;
  }).join('');
  const themeAdd = files.filter((f) => !z.files.includes(f.id));
  const themeT = `<div class="sub-h"><h3>선율</h3>
      <button class="btn tgl${z.mute ? ' on' : ''}" data-act="thmute" aria-pressed="${!!z.mute}">음소거</button>
      <span class="lvl thlvl" aria-hidden="true"><i data-thlvl></i></span>
      <div class="pv th-vol"><input type="range" min="-44" max="-16" step="1" value="${z.target ?? -32}" data-th="target" data-focus-key="th-target" aria-label="선율 음량"><output>${z.target ?? -32} LUFS</output></div>
      <button class="btn tgl" data-act="thfadein"${z.mute ? '' : ' disabled'}>페이드 인</button>
      <button class="btn tgl" data-act="thfadeout"${z.mute ? ' disabled' : ''}>페이드 아웃</button>
      <span class="meta" id="thPos"></span></div>
    ${z.files.length ? `<div class="tbl-wrap" data-drop="theme"><table class="grid-t"><thead><tr><th class="c-play"></th><th>파일</th><th class="c-num">길이</th><th class="c-num">평균</th><th class="c-num">보정</th><th class="c-x"></th></tr></thead><tbody>${themeRows}</tbody></table></div>` : ''}
    <div class="dropline" data-drop="theme">${themeAdd.length ? `<select data-thadd aria-label="파일 추가"><option value="">파일 추가</option>${themeAdd.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select>` : ''}<button class="btn" data-act="addthemefile">${icon('plus')}새 파일</button></div>`;
  return `<header class="ins-head">
      <span class="bus-tag" style="--c:${busColor(m.bus)}">${esc(busOf(m.bus)?.name ?? '음악')}</span><h2>어댑티브 음악</h2>
      <span class="grow"></span>
      <button class="btn" data-act="mplay">${playing ? `${icon('stop')}멈춤` : `${icon('play', 'live')}재생`}</button>
    </header>
    <div class="ins-grid">
      <div class="ins-main">
        <div class="sub-h"><h3>층</h3><span class="grow"></span><button class="btn" data-act="addlayer">${icon('plus')}층</button></div>
        ${m.layers.length ? `<div class="tbl-wrap"><table class="grid-t"><thead><tr><th>이름</th><th>파일</th><th class="c-num">길이</th><th>레벨</th><th>음량</th><th class="c-x"></th></tr></thead><tbody>${layers}</tbody></table></div>` : ''}
        <div class="dropline" data-drop="newlayer"><button class="btn" data-act="addlayerfile">${icon('plus')}파일로 층 추가</button></div>
        <div class="sub-h"><h3>상태</h3><span class="grow"></span><button class="btn" data-act="addstate">${icon('plus')}상태</button></div>
        <div class="tbl-wrap"><table class="grid-t"><thead><tr><th>상태</th>${m.layers.map((l) => `<th class="c-mx" title="${esc(l.name)}">${esc(l.name)}</th>`).join('')}<th class="c-acts"></th></tr></thead><tbody>${states}</tbody></table></div>
        <div class="sub-h"><h3>스팅어</h3><span class="grow"></span><button class="btn" data-act="addstg">${icon('plus')}스팅어</button></div>
        ${m.stingers.length ? `<div class="tbl-wrap"><table class="grid-t"><thead><tr><th>이름</th><th>파일</th><th>치는 때</th><th>뒤 상태</th><th class="c-num">덕킹</th><th class="c-x"></th></tr></thead><tbody>${stingers}</tbody></table></div>` : ''}
        ${themeT}
      </div>
      <aside class="props">
        <div class="sub-h"><h3>박자</h3></div>
        ${prop('버스', busSelect(m.bus, 'data-m="bus" aria-label="음악 버스"'))}
        ${prop('템포', `<input type="number" min="30" max="300" step="1" value="${m.bpm}" data-m="bpm" data-focus-key="bpm" aria-label="BPM">BPM`)}
        ${prop('박자', `<input type="number" min="1" max="12" step="1" value="${m.beats}" data-m="beats" data-focus-key="beats" aria-label="한 마디 박 수">박`)}
        <div class="sub-h"><h3>전환</h3></div>
        ${prop('올라갈 때', `<div class="seg"><button data-q="bar" class="${m.quantize === 'bar' ? 'on' : ''}">다음 마디</button><button data-q="beat" class="${m.quantize === 'beat' ? 'on' : ''}">다음 박</button></div>`)}
        ${prop('페이드', `<input type="number" min="0" max="16" step="0.5" value="${m.fade}" data-m="fade" data-focus-key="fade" aria-label="페이드 마디">마디`)}
        ${prop('내려갈 때', `<input type="number" min="0" max="32" step="1" value="${m.hold}" data-m="hold" data-focus-key="hold" aria-label="머무는 마디">마디씩 머묾`)}
        <div class="sub-h"><h3>선율</h3></div>
        ${prop('상태', `<span class="pv stages">${m.states.map((st) => `<label><input type="checkbox" data-thstate="${st.id}"${z.states.includes(st.id) ? ' checked' : ''}>${esc(st.name)}</label>`).join('')}</span>`)}
        ${prop('페이드', `<input type="number" min="0" max="16" step="0.5" value="${z.fade}" data-th="fade" data-focus-key="th-fade" aria-label="선율 페이드 마디">마디`)}
        ${prop('쉼', `<input type="number" min="0" max="600" step="5" value="${z.rest}" data-th="rest" data-focus-key="th-rest" aria-label="곡 사이 쉬는 초">초`)}
        ${prop('이어 틀기', `<label><input type="checkbox" data-th="resume"${z.resume ? ' checked' : ''}>끊긴 자리부터</label>`)}
      </aside>
    </div>`;
}

function fileHTML(id: string) {
  const f = S.p.files[id];
  const evs = eventsUsing(S.p, id);
  const layers = S.p.music.layers.filter((l) => l.file === id);
  const stgs = S.p.music.stingers.filter((s) => s.file === id);
  const theme = S.p.music.theme.files.includes(id);
  const uses = [...evs.map((e) => `<button data-goto="${e.id}">${esc(e.name)}</button>`), ...layers.map((l) => `<button data-gomusic>음악 층: ${esc(l.name)}</button>`), ...stgs.map((s) => `<button data-gomusic>스팅어: ${esc(s.name)}</button>`), ...(theme ? ['<button data-gomusic>음악 선율</button>'] : [])];
  return `<header class="ins-head"><h2>${esc(f.name)}</h2><span class="meta">${esc(f.path)}</span><span class="grow"></span>
      <button class="btn" data-act="fprev" data-file="${id}">${isPreviewing(id) ? `${icon('stop')}멈춤` : `${icon('play', 'live')}듣기`}</button>
      <button class="btn" data-act="fnew">${icon('plus')}새 이벤트로</button>
      <button class="ib danger" data-act="fdel" aria-label="파일 지우기" title="삭제">${icon('trash')}</button>
    </header>
    <div style="padding:14px">
      <canvas class="big-wave" data-wave="${id}" aria-label="파형"></canvas>
      <dl class="facts">
        <div><dt>길이</dt><dd>${fmtDur(f.dur)}</dd></div>
        <div><dt>최대 순간 음량</dt><dd>${f.mom.toFixed(1)} LUFS</dd></div>
        <div><dt>평균 음량</dt><dd>${f.avg.toFixed(1)} LUFS</dd></div>
        <div><dt>크기</dt><dd>${fmtSize(f.size)}</dd></div>
      </dl>
      <div class="sub-h" style="margin-top:20px"><h3>쓰는 곳</h3></div>
      ${uses.length ? `<div class="uses">${uses.join('')}</div>` : '<p class="nosel" style="margin:0;text-align:left;padding:0">없음</p>'}
    </div>`;
}

let waveTok = 0;
async function drawWaves() {
  const tok = ++waveTok;
  for (const cv of $$<HTMLCanvasElement>('#insp canvas[data-wave]')) {
    const id = cv.dataset.wave!; const f = S.p.files[id]; if (!f) continue;
    if (f.dur > 30 && !cv.classList.contains('big-wave')) continue; // 긴 곡은 표에서 그리지 않는다
    let b: AudioBuffer;
    try { b = await S.eng.buffer(id); } catch { continue; }
    if (tok !== waveTok) return;
    const evBus = S.sel.kind === 'event' ? S.p.events.find((e) => e.id === S.sel.id)?.bus : undefined;
    drawWave(cv, peaksOf(id, b), evBus ? busColor(evBus) : '#8fb3c9');
  }
}
export function redrawWaves() { void drawWaves(); }

// ---- 조작 ----
const cur = () => S.p.events.find((e) => e.id === S.sel.id);
const evMut = (fn: (e: SoundEvent) => void, key?: string, views: false | undefined = undefined) => mutate((p) => { const e = p.events.find((x) => x.id === S.sel.id); if (e) fn(e); }, { key, views: views === false ? false : ['insp', 'list', 'timeline'] });

export function initInspector() {
  const box = $('#insp');
  box.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement;
    const go = t.closest<HTMLElement>('[data-goto]'); if (go) { select('event', go.dataset.goto); return; }
    if (t.closest('[data-gomusic]')) { select('music'); return; }
    const pk = t.closest<HTMLElement>('[data-pick]'); if (pk) { evMut((e) => { e.pick = pk.dataset.pick as 'random' | 'order'; }); return; }
    const q = t.closest<HTMLElement>('[data-q]'); if (q) { mutate((p) => { p.music.quantize = q.dataset.q as 'bar' | 'beat'; }, { views: ['insp'] }); return; }
    const b = t.closest<HTMLElement>('button[data-act]'); if (!b) return;
    const act = b.dataset.act!; const id = b.dataset.id ?? '';
    const e = cur();
    switch (act) {
      case 'pickFiles': $<HTMLInputElement>('#pickFiles').click(); break;
      case 'pickDir': $<HTMLInputElement>('#pickDir').click(); break;
      case 'example': emit('se:example'); break;
      case 'play': if (e) emit('se:play-event', e.id); break;
      case 'play5': if (e) emit('se:play5', e.id); break;
      case 'stopev': if (e) S.eng.stop(e.id, 0.3); break;
      case 'prev': emit('se:preview-file', { file: b.dataset.file, event: e?.id, theme: b.dataset.theme !== undefined }); break;
      case 'addclip': emit('se:pick-into', e?.id); break;
      case 'rmclip': evMut((x) => { x.clips = x.clips.filter((c) => c.file !== b.dataset.file); }); break;
      case 'dup': if (e) { const copy = { ...structuredClone(e), id: uid('e') }; mutate((p) => { copy.name = uniqueName(p, `${e.name}_복제`); p.events.push(copy); }); select('event', copy.id); } break;
      case 'del': if (e) { const name = e.name; mutate((p) => { p.events = p.events.filter((x) => x.id !== e.id); p.seq = p.seq.filter((s) => !(s.kind === 'event' && s.ref === e.id)); }); S.sel = { kind: null, id: '' }; render(); toast(`${name} 삭제됨`); } break;
      case 'mplay': if (S.music.playing) S.music.stop(1); else void S.music.play(S.music.state ?? S.p.music.states[0]?.id); setTimeout(() => render('insp'), 50); break;
      case 'setstate': S.music.setState(id); emit('se:user-state', id); setTimeout(() => render('insp'), 30); break;
      case 'stinger': void S.music.stinger(id); emit('se:user-stinger', id); break;
      case 'addlayer': mutate((p) => { p.music.layers.push({ id: uid('l'), name: `층 ${p.music.layers.length + 1}`, file: null, gain: 0 }); }); break;
      case 'addlayerfile': emit('se:pick-layers'); break;
      case 'rmlayer': mutate((p) => { p.music.layers = p.music.layers.filter((l) => l.id !== id); for (const s of p.music.states) s.layers = s.layers.filter((x) => x !== id); }); break;
      case 'addstate': mutate((p) => { p.music.states.push({ id: uid('s'), name: `상태 ${p.music.states.length + 1}`, layers: p.music.layers.map((l) => l.id) }); }); break;
      case 'rmstate': mutate((p) => { if (p.music.states.length < 2) return; p.music.states = p.music.states.filter((s) => s.id !== id); p.seq = p.seq.filter((s) => !(s.kind === 'state' && s.ref === id)); for (const g of p.music.stingers) if (g.then === id) g.then = null; }); break;
      case 'sup': mutate((p) => { const i = p.music.states.findIndex((s) => s.id === id); if (i > 0) { const [s] = p.music.states.splice(i, 1); p.music.states.splice(i - 1, 0, s); } }); break;
      case 'thfadein': mutate((p) => { p.music.theme.mute = false; }, { views: ['insp'] }); S.music.themeFadeIn(); break;
      case 'thfadeout': S.music.themeFadeOut(); mutate((p) => { p.music.theme.mute = true; }, { views: ['insp'] }); break;
      case 'thmute': mutate((p) => { p.music.theme.mute = !p.music.theme.mute; }, { views: ['insp'] }); break;
      case 'rmtheme': mutate((p) => { p.music.theme.files = p.music.theme.files.filter((f) => f !== b.dataset.file); }); break;
      case 'addthemefile': emit('se:pick-theme'); break;
      case 'addstg': mutate((p) => { p.music.stingers.push({ id: uid('g'), name: `스팅어 ${p.music.stingers.length + 1}`, file: null, at: 'beat', then: null, duck: 6, gain: 0 }); }); break;
      case 'rmstg': mutate((p) => { p.music.stingers = p.music.stingers.filter((s) => s.id !== id); p.seq = p.seq.filter((s) => !(s.kind === 'stinger' && s.ref === id)); }); break;
      case 'fprev': emit('se:preview-file', { file: S.sel.id }); break;
      case 'fnew': { const f = S.p.files[S.sel.id]; if (!f) break; let nid = ''; mutate((p) => { const ne = newEvent(p, f.name.replace(/\.[a-z0-9]+$/i, '')); ne.clips.push({ file: f.id, on: true }); ne.vol = 0; nid = ne.id; p.events.push(ne); }); S.tab = 'events'; select('event', nid); break; }
      case 'fdel': { const f = S.p.files[S.sel.id]; if (!f) break; const n = eventsUsing(S.p, f.id).length; if (n && !confirm(`${f.name}: 쓰는 이벤트 ${n}개에서도 빠진다. 지울까?`)) break; mutate((p) => removeFile(p, f.id)); void deleteBlob(S.p.id, f.id); S.eng.forget(f.id); S.sel = { kind: null, id: '' }; render(); break; }
    }
  });

  box.addEventListener('input', (ev) => {
    const el = ev.target as HTMLInputElement;
    if (el.type === 'range') setP(el);
    const f = el.dataset.f; const v = Number(el.value);
    const out = el.nextElementSibling as HTMLOutputElement | null;
    if (f === 'note') { evMut((e) => { e.note = el.value; }, 'note', false); return; }
    if (f === 'target') { evMut((e) => { e.target = v; }, 'target', false); if (out) out.textContent = `${v} LUFS`; return; }
    if (f === 'gain') { evMut((e) => { e.gain = v; }, 'gain', false); if (out) out.textContent = `${signed(v, 1)} dB`; return; }
    if (f === 'pitch') { evMut((e) => { e.pitch = v; }, 'pitch', false); if (out) out.textContent = `${v}%`; return; }
    if (f === 'vol') { evMut((e) => { e.vol = v; }, 'vol', false); if (out) out.textContent = `${v} dB`; return; }
    if (el.dataset.th === 'target') { mutate((p) => { p.music.theme.target = v; }, { key: 'th-target', views: false }); if (out) out.textContent = `${v} LUFS`; return; }
    if (el.dataset.lf === 'gain') { mutate((p) => { const l = p.music.layers.find((x) => x.id === el.dataset.id); if (l) l.gain = v; }, { key: `lg-${el.dataset.id}`, views: false }); if (out) out.textContent = `${signed(v, 1)} dB`; }
  });

  box.addEventListener('change', (ev) => {
    const el = ev.target as HTMLInputElement & HTMLSelectElement;
    const f = el.dataset.f;
    if (f === 'name') { const name = el.value.trim(); if (!name) { render('insp'); return; } evMut((e) => { e.name = uniqueName(S.p, name, e.id); }); return; }
    if (f === 'bus') { evMut((e) => { e.bus = el.value; }); return; }
    if (f === 'folder') { evMut((e) => { e.folder = el.value.trim(); }); return; }
    if (f === 'loop') { evMut((e) => { e.loop = el.checked; }); return; }
    if (f === 'norm') { evMut((e) => { e.target = el.checked ? -20 : null; }); return; }
    if (f === 'cooldown') { evMut((e) => { e.cooldown = Math.max(0, Number(el.value) || 0); }); return; }
    if (f === 'limit') { evMut((e) => { e.limit = Math.max(0, Math.round(Number(el.value) || 0)); }); return; }
    if (f === 'target' || f === 'gain' || f === 'pitch' || f === 'vol') { render('insp'); return; }
    if (el.dataset.clipOn) { evMut((e) => { const c = e.clips.find((x) => x.file === el.dataset.clipOn); if (c) c.on = el.checked; }); return; }
    const m = el.dataset.m;
    if (m) {
      mutate((p) => {
        const mu = p.music;
        if (m === 'bus') mu.bus = el.value;
        if (m === 'bpm') mu.bpm = clamp(Number(el.value), 30, 300, mu.bpm);
        if (m === 'beats') mu.beats = Math.round(clamp(Number(el.value), 1, 12, mu.beats));
        if (m === 'fade') mu.fade = clamp(Number(el.value), 0, 16, mu.fade);
        if (m === 'hold') mu.hold = Math.round(clamp(Number(el.value), 0, 32, mu.hold));
      }, { views: ['insp'] });
      return;
    }
    const id = el.dataset.id;
    if (el.dataset.lf === 'name' || el.dataset.lf === 'file') { mutate((p) => { const l = p.music.layers.find((x) => x.id === id); if (!l) return; if (el.dataset.lf === 'name') l.name = el.value.trim() || l.name; else l.file = el.value || null; }); return; }
    if (el.dataset.lf === 'gain' || el.dataset.th === 'target') { render('insp'); return; }
    if (el.dataset.thstate) { const sid = el.dataset.thstate; mutate((p) => { const t = p.music.theme; t.states = el.checked ? [...new Set([...t.states, sid])] : t.states.filter((x) => x !== sid); }); return; }
    if (el.dataset.thadd !== undefined && el.value) { const fid = el.value; mutate((p) => { if (!p.music.theme.files.includes(fid)) p.music.theme.files.push(fid); }); return; }
    const th = el.dataset.th;
    if (th === 'fade' || th === 'rest' || th === 'resume') {
      mutate((p) => {
        const t = p.music.theme;
        if (th === 'fade') t.fade = clamp(Number(el.value), 0, 16, t.fade);
        if (th === 'rest') t.rest = clamp(Number(el.value), 0, 600, t.rest);
        if (th === 'resume') t.resume = el.checked;
      }, { views: ['insp'] });
      return;
    }
    if (el.dataset.sf === 'name') { mutate((p) => { const s = p.music.states.find((x) => x.id === id); if (s) s.name = el.value.trim() || s.name; }); return; }
    if (el.dataset.cell) { const [sid, lid] = el.dataset.cell.split(':'); mutate((p) => { const s = p.music.states.find((x) => x.id === sid); if (!s) return; s.layers = el.checked ? [...new Set([...s.layers, lid])] : s.layers.filter((x) => x !== lid); }); return; }
    const g = el.dataset.gf;
    if (g) {
      mutate((p) => {
        const s = p.music.stingers.find((x) => x.id === id); if (!s) return;
        if (g === 'name') s.name = el.value.trim() || s.name;
        if (g === 'file') s.file = el.value || null;
        if (g === 'at') s.at = el.value as 'beat' | 'bar';
        if (g === 'then') s.then = el.value || null;
        if (g === 'duck') s.duck = clamp(Number(el.value), 0, 40, s.duck);
      });
    }
  });

  // 후보 표와 음악 층으로 끌어 오기: 왼쪽 파일 목록의 줄이나 컴퓨터의 파일
  box.addEventListener('dragover', (ev) => {
    const z = (ev.target as HTMLElement).closest<HTMLElement>('[data-drop]'); if (!z) return;
    const types = ev.dataTransfer?.types ?? [];
    if (!types.includes('application/x-se-file') && !types.includes('Files')) return;
    ev.preventDefault(); ev.stopPropagation(); ev.dataTransfer!.dropEffect = 'copy';
    for (const x of $$('.drop-ok', box)) if (x !== z) x.classList.remove('drop-ok');
    z.classList.add('drop-ok');
  });
  box.addEventListener('dragleave', (ev) => { const z = (ev.target as HTMLElement).closest<HTMLElement>('[data-drop]'); if (z && !z.contains(ev.relatedTarget as Node)) z.classList.remove('drop-ok'); });
  box.addEventListener('drop', (ev) => {
    const z = (ev.target as HTMLElement).closest<HTMLElement>('[data-drop]'); if (!z) return;
    ev.preventDefault(); ev.stopPropagation(); z.classList.remove('drop-ok');
    const fid = ev.dataTransfer?.getData('application/x-se-file');
    const kind = z.dataset.drop!;
    const row = z.closest<HTMLElement>('[data-layer], [data-stg]');
    // 폴더 항목은 놓는 순간에만 읽을 수 있어 여기서 바로 모은다
    const files = fid || !ev.dataTransfer ? Promise.resolve([]) : collectDrop(ev.dataTransfer);
    emit('se:drop-into', { kind, fid, files, layer: row?.dataset.layer, stinger: row?.dataset.stg, event: S.sel.kind === 'event' ? S.sel.id : undefined });
  });
}

function clamp(v: number, a: number, b: number, d: number) { return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d; }
