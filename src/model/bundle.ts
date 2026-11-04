// 내보내기 묶음(zip): project.json, audio/ 소리 파일, sound-runtime.js(게임용 재생기), README.md

import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { Project } from '../engine/types';
import { normalize } from './project';

export async function exportBundle(p: Project, bytesOf: (fileId: string) => Promise<Uint8Array | null>, runtime: string | null): Promise<Uint8Array> {
  const z: Zippable = {};
  const missing: string[] = [];
  for (const f of Object.values(p.files)) {
    const b = await bytesOf(f.id);
    if (b) z[f.path] = [b, { level: 0 }]; // 소리 파일은 이미 압축돼 있다
    else missing.push(f.name);
  }
  z['project.json'] = strToU8(JSON.stringify(p, null, 1));
  if (runtime) z['sound-runtime.js'] = strToU8(runtime);
  z['README.md'] = strToU8(readme(p, missing));
  return zipSync(z, { level: 6 });
}

export function importBundle(bytes: Uint8Array): { project: Project; files: Map<string, Uint8Array> } {
  const all = unzipSync(bytes);
  // 묶음을 폴더째 다시 압축했으면 project.json이 한 단계 안에 있다
  const key = Object.keys(all).find((k) => k === 'project.json' || k.endsWith('/project.json'));
  if (!key) throw new Error('묶음에 project.json이 없다');
  const root = key.slice(0, -'project.json'.length);
  const project = normalize(JSON.parse(strFromU8(all[key])));
  const files = new Map<string, Uint8Array>();
  for (const [k, v] of Object.entries(all)) if (k.startsWith(root) && k !== key) files.set(k.slice(root.length), v);
  return { project, files };
}

export function readme(p: Project, missing: string[] = []): string {
  const evs = [...p.events].sort((a, b) => (a.folder + a.name).localeCompare(b.folder + b.name));
  const lines = [
    `# ${p.name} 소리`,
    '',
    '사운드 에디터에서 내보낸 묶음이다. 웹 게임이면 이 폴더를 그대로 게임 안에 두고 `sound-runtime.js`로 부른다.',
    '',
    '```js',
    "import { loadSounds } from './sound/sound-runtime.js';",
    "const sound = await loadSounds('./sound/project.json');",
    evs[0] ? `sound.play('${evs[0].name}');` : "sound.play('이벤트 이름');",
    ...(p.music.states.length && p.music.layers.some((l) => l.file) ? [
      `sound.music.play('${p.music.states[0].name}');`,
      p.music.states[1] ? `sound.music.setState('${p.music.states[1].name}');` : '',
      p.music.stingers[0] ? `sound.music.stinger('${p.music.stingers[0].name}');` : '',
    ].filter(Boolean) : []),
    `sound.setVolume('${p.buses[1]?.name ?? '효과음'}', -6); // 버스 음량(dB)`,
    '```',
    '',
    '다른 엔진은 `project.json`을 직접 읽는다. 이벤트마다 후보 파일(clips), 고르는 방식(pick), 목표 체감 음량(target, LUFS), 음높이 흔들기(pitch, ±%), 음량 흔들기(vol, ±dB), 쿨타임(cooldown, 초), 동시 재생 한도(limit)가 있다. 파일마다 잰 음량은 files의 mom(최대 순간)과 avg(평균)이고, 목표에 맞추는 보정은 `target − mom`(반복 소리는 avg)이다. 보정은 −40 dB에서 +12 dB 사이로 자른다.',
    '',
    '## 이벤트',
    '',
    '| 이벤트 | 묶음 | 버스 | 후보 | 메모 |',
    '|---|---|---|---|---|',
    ...evs.map((e) => `| ${e.name} | ${e.folder} | ${p.buses.find((b) => b.id === e.bus)?.name ?? e.bus} | ${e.clips.filter((c) => c.on).length} | ${e.note.replace(/\|/g, '/')} |`),
    '',
  ];
  if (p.music.layers.length) {
    lines.push('## 어댑티브 음악', '', `${p.music.bpm} BPM, ${p.music.beats}박. 상태: ${p.music.states.map((s) => s.name).join(', ')}. 스팅어: ${p.music.stingers.map((s) => s.name).join(', ') || '없음'}.`, '');
  }
  if (missing.length) lines.push('## 빠진 파일', '', ...missing.map((m) => `- ${m}`), '');
  return lines.join('\n');
}
