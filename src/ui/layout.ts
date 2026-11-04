// 패널 경계를 끌어 크기를 바꾼다. 두 번 누르면 처음 크기로. 크기는 이 브라우저에 기억한다

import { render } from './state';

type Key = 'side' | 'right' | 'tl' | 'mix';
const DEF: Record<Key, number> = { side: 260, right: 320, tl: 236, mix: 343 };
const LIM: Record<Key, [number, number]> = { side: [180, 560], right: [240, 720], tl: [110, 640], mix: [160, 720] };
const VAR: Record<Key, string> = { side: '--side-w', right: '--right-w', tl: '--tl-h', mix: '--mix-h' };
// 끄는 방향: 오른쪽 열은 왼쪽으로 끌수록 넓어진다
const SIGN: Record<Key, { axis: 'x' | 'y'; dir: 1 | -1 }> = { side: { axis: 'x', dir: 1 }, right: { axis: 'x', dir: -1 }, tl: { axis: 'y', dir: 1 }, mix: { axis: 'y', dir: 1 } };
const STORE = 'sound-editor.layout';

const size: Record<Key, number> = { ...DEF };

function apply(k: Key) { document.documentElement.style.setProperty(VAR[k], `${size[k]}px`); }
function save() { try { localStorage.setItem(STORE, JSON.stringify(size)); } catch { /* 무시 */ } }

export function initLayout() {
  try { Object.assign(size, JSON.parse(localStorage.getItem(STORE) ?? '{}')); } catch { /* 무시 */ }
  for (const k of Object.keys(DEF) as Key[]) { size[k] = clamp(k, size[k]); apply(k); }

  let drag: { k: Key; start: number; from: number; el: HTMLElement } | null = null;
  document.addEventListener('pointerdown', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-rz]'); if (!el || e.button !== 0) return;
    const k = el.dataset.rz as Key;
    drag = { k, start: SIGN[k].axis === 'x' ? e.clientX : e.clientY, from: size[k], el };
    el.setPointerCapture(e.pointerId); el.classList.add('on'); document.body.classList.add(SIGN[k].axis === 'x' ? 'rz-x' : 'rz-y');
    e.preventDefault();
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const { k } = drag; const pos = SIGN[k].axis === 'x' ? e.clientX : e.clientY;
    size[k] = clamp(k, drag.from + (pos - drag.start) * SIGN[k].dir);
    apply(k);
  });
  const end = () => {
    if (!drag) return;
    drag.el.classList.remove('on'); document.body.classList.remove('rz-x', 'rz-y');
    drag = null; save(); render('timeline');
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('dblclick', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-rz]'); if (!el) return;
    const k = el.dataset.rz as Key; size[k] = DEF[k]; apply(k); save(); render('timeline');
  });
  // 키보드: 손잡이에 초점을 두고 화살표로 8px씩
  document.addEventListener('keydown', (e) => {
    const el = (e.target as HTMLElement).closest?.<HTMLElement>('[data-rz]'); if (!el) return;
    const k = el.dataset.rz as Key; const ax = SIGN[k].axis;
    const d = ax === 'x' ? (e.key === 'ArrowRight' ? 8 : e.key === 'ArrowLeft' ? -8 : 0) : (e.key === 'ArrowDown' ? 8 : e.key === 'ArrowUp' ? -8 : 0);
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    size[k] = clamp(k, size[k] + d * SIGN[k].dir); apply(k); save();
  });
}

function clamp(k: Key, v: number) { const [a, b] = LIM[k]; return Math.round(Math.max(a, Math.min(b, Number.isFinite(v) ? v : DEF[k]))); }
