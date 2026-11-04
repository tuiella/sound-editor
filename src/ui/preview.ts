// 파일 미리 듣기. 같은 파일의 ▶를 다시 누르면 멈춘다

import { dB } from '../engine/engine';
import { trim } from '../engine/loudness';
import { S, log } from './state';
import { $$, icon, toast } from './util';

const playing = new Map<string, { src: AudioBufferSourceNode; g: GainNode }>();
export const isPreviewing = (file: string) => playing.has(file);

// 이 파일의 듣기 버튼 모양을 지금 상태에 맞춘다
function mark(file: string) {
  const on = playing.has(file);
  for (const b of $$<HTMLButtonElement>(`[data-act="prev"][data-file="${file}"]`)) { b.classList.toggle('on', on); b.innerHTML = icon(on ? 'stop' : 'play'); }
  for (const b of $$<HTMLButtonElement>(`[data-act="fprev"][data-file="${file}"]`)) b.innerHTML = on ? `${icon('stop')}멈춤` : `${icon('play', 'live')}듣기`;
}

export async function togglePreview(file: string, o: { event?: string; theme?: boolean } = {}) {
  if (playing.has(file)) { stopPreview(file); return; }
  const f = S.p.files[file]; if (!f) return;
  let b: AudioBuffer;
  try { b = await S.eng.buffer(file); } catch { toast('파일을 읽지 못했다'); return; }
  const e = o.event ? S.p.events.find((x) => x.id === o.event) : undefined;
  const gain = e ? trim(e.target, f, e.loop) + e.gain : o.theme ? trim(S.p.music.theme.target, f, true) : 0;
  const out = e ? S.eng.bus(e.bus) : o.theme ? S.eng.bus(S.p.music.bus) : S.eng.master;
  const src = S.ctx.createBufferSource(); src.buffer = b;
  const g = S.ctx.createGain(); g.gain.value = dB(gain);
  src.connect(g); g.connect(out); src.start();
  playing.set(file, { src, g }); mark(file);
  src.onended = () => { if (playing.get(file)?.src === src) { playing.delete(file); mark(file); } };
  log(`듣기 ${f.name} ${gain >= 0 ? '+' : ''}${gain.toFixed(0)} dB`);
}

export function stopPreview(file?: string) {
  for (const [k, v] of [...playing]) {
    if (file && k !== file) continue;
    const t = S.ctx.currentTime;
    try { v.g.gain.setTargetAtTime(0, t, 0.02); v.src.stop(t + 0.1); } catch { /* 이미 멈춤 */ }
    playing.delete(k); mark(k);
  }
}
