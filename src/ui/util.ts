// 화면에서 두루 쓰는 작은 도구와 아이콘

export const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as T;
export const $$ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll(s)] as T[];
export const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export const signed = (v: number, d = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
export const fmtDb = (v: number) => (v <= -90 ? '−∞' : signed(v, 1));
export const fmtDur = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${s.toFixed(s < 10 ? 2 : 1)}초`);
export const fmtSize = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b ? `${Math.max(1, Math.round(b / 1e3))} KB` : '0 KB');
export const clock = (s: number) => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(2).padStart(5, '0')}`; };
export const icon = (id: string, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;

export function setText(sel: string | HTMLElement | null, v: string) {
  const el = typeof sel === 'string' ? $(sel) : sel;
  if (el && el.textContent !== v) el.textContent = v;
}

export function setP(el: HTMLInputElement) {
  const p = ((Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min))) * 100;
  el.style.setProperty('--p', `${p}%`);
}
export function initRanges(root: ParentNode) { for (const el of $$<HTMLInputElement>('input[type=range]', root)) setP(el); }

// 캔버스를 화면 크기에 맞추고 깨끗이 비운다
export function fitCanvas(cv: HTMLCanvasElement) {
  const dpr = devicePixelRatio || 1; const W = cv.clientWidth; const H = cv.clientHeight;
  if (!W || !H) return null;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  return { ctx, W, H };
}

// 파형: 파일마다 봉우리 512개를 한 번만 셈한다
const peaks = new Map<string, Float32Array>();
export function peaksOf(key: string, b: AudioBuffer) {
  let p = peaks.get(key); if (p) return p;
  const n = 512; p = new Float32Array(n);
  const d = b.getChannelData(0); const step = Math.max(1, Math.floor(d.length / n)); const inc = Math.max(1, Math.floor(step / 96));
  for (let i = 0; i < n; i++) { let mx = 0; const s = i * step; for (let j = s; j < s + step && j < d.length; j += inc) { const a = Math.abs(d[j]); if (a > mx) mx = a; } p[i] = mx; }
  peaks.set(key, p);
  return p;
}
export function drawWave(cv: HTMLCanvasElement, p: Float32Array, color: string) {
  const f = fitCanvas(cv); if (!f) return;
  const { ctx, W, H } = f;
  ctx.fillStyle = 'rgb(255 255 255 / 0.06)'; ctx.fillRect(0, Math.floor(H / 2), W, 1);
  ctx.fillStyle = color;
  for (let x = 0; x < W; x++) {
    const a = Math.floor((x / W) * p.length); const b = Math.max(a + 1, Math.floor(((x + 1) / W) * p.length));
    let mx = 0; for (let i = a; i < b; i++) if (p[i] > mx) mx = p[i];
    const h = Math.max(1, mx * (H - 2)); ctx.fillRect(x, (H - h) / 2, 1, h);
  }
}

let toastT = 0;
export function toast(text: string, ms = 2600) {
  let el = $('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = text; el.hidden = false;
  clearTimeout(toastT); toastT = window.setTimeout(() => { el.hidden = true; }, ms);
}

export function download(name: string, data: Uint8Array | string, type = 'application/octet-stream') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input:not([type=checkbox]):not([type=range]), select, textarea, [contenteditable]');

export const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
<symbol id="i-logo" viewBox="0 0 18 18"><rect x="2" y="9" width="3" height="7" rx="0.5" fill="currentColor"/><rect x="7.5" y="3" width="3" height="13" rx="0.5" fill="currentColor"/><rect x="13" y="6" width="3" height="10" rx="0.5" fill="currentColor" opacity="0.55"/></symbol>
<symbol id="i-play" viewBox="0 0 16 16"><path d="M5 3.2v9.6L12.6 8z" fill="currentColor"/></symbol>
<symbol id="i-stop" viewBox="0 0 16 16"><rect x="4" y="4" width="8" height="8" rx="0.6" fill="currentColor"/></symbol>
<symbol id="i-chev" viewBox="0 0 16 16"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></symbol>
<symbol id="i-plus" viewBox="0 0 16 16"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></symbol>
<symbol id="i-x" viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></symbol>
<symbol id="i-file" viewBox="0 0 16 16"><path d="M4 2.5h5l3 3v8H4z M9 2.5v3h3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M6.5 11.5v-3l3-.8v3" fill="none" stroke="currentColor" stroke-width="1.2"/></symbol>
<symbol id="i-folder" viewBox="0 0 16 16"><path d="M2 4.5a1 1 0 0 1 1-1h3.1l1.5 1.5H13a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></symbol>
<symbol id="i-down" viewBox="0 0 16 16"><path d="M8 2.5V10M5 7l3 3 3-3M2.5 10.5v2.5h11v-2.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></symbol>
<symbol id="i-up" viewBox="0 0 16 16"><path d="M8 10V2.5M5 5.5l3-3 3 3M2.5 10.5v2.5h11v-2.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></symbol>
<symbol id="i-undo" viewBox="0 0 16 16"><path d="M5.5 3.5 2.5 6.5l3 3M2.8 6.5H10a3.5 3.5 0 0 1 0 7H7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></symbol>
<symbol id="i-redo" viewBox="0 0 16 16"><path d="M10.5 3.5l3 3-3 3M13.2 6.5H6a3.5 3.5 0 0 0 0 7h3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></symbol>
<symbol id="i-key" viewBox="0 0 16 16"><rect x="1.5" y="4" width="13" height="8.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4 7h1M7 7h2M11 7h1M5 9.8h6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></symbol>
<symbol id="i-music" viewBox="0 0 16 16"><path d="M6 12V3.5l7-1.5v8.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="4.5" cy="12" r="1.8" fill="currentColor"/><circle cx="11.5" cy="10.5" r="1.8" fill="currentColor"/></symbol>
<symbol id="i-copy" viewBox="0 0 16 16"><rect x="5" y="5" width="8.5" height="8.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M3 10.5V3a.5.5 0 0 1 .5-.5H11" fill="none" stroke="currentColor" stroke-width="1.3"/></symbol>
<symbol id="i-trash" viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></symbol>
<symbol id="i-pen" viewBox="0 0 16 16"><path d="M3 13l.6-2.8L10.8 3l2.2 2.2-7.2 7.2z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></symbol>
<symbol id="i-box" viewBox="0 0 16 16"><path d="M2.5 5 8 2.5 13.5 5v6L8 13.5 2.5 11z M2.5 5 8 7.5l5.5-2.5M8 7.5v6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></symbol>
</svg>`;
