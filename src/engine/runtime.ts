// 게임에 넣는 재생기. 편집기에서 내보낸 묶음의 project.json을 읽어 이벤트 이름으로 소리를 낸다.
//
//   import { loadSounds } from './sound/sound-runtime.js';
//   const sound = await loadSounds('./sound/project.json');
//   sound.play('hit');                 // 이벤트 하나
//   sound.music.play('평시');           // 어댑티브 음악 시작
//   sound.music.setState('교전');       // 상태 바꾸기(다음 경계에 맞춰)
//   sound.music.stinger('승리');        // 스팅어
//   sound.music.themeOut();            // 선율 빼기(다음 마디부터 페이드), themeIn()으로 다시
//   sound.setVolume('효과음', -6);       // 버스 음량(dB)
//
// 브라우저는 사용자가 한 번 누르거나 키를 치기 전까지 소리를 막는다. 재생기는 첫 입력에서 저절로 소리를 연다.

import { SoundEngine, type PlayOptions } from './engine';
import { MusicPlayer } from './music';
import { FORMAT, type Project } from './types';

export { SoundEngine, MusicPlayer };
export type { Project, PlayOptions };

export interface LoadOptions {
  context?: AudioContext;
  preload?: boolean; // 처음에 모든 효과음을 풀어 둔다(기본 true)
}

export async function loadSounds(url: string, opts: LoadOptions = {}) {
  const abs = new URL(url, globalThis.location?.href);
  const project = (await (await fetch(abs)).json()) as Project;
  if (project.format !== FORMAT) throw new Error('사운드 에디터 프로젝트가 아니다');
  const ctx = opts.context ?? new AudioContext();
  const engine = new SoundEngine(ctx, project, async (f) => (await fetch(new URL(f.path, abs))).arrayBuffer());
  const music = new MusicPlayer(engine);
  if (typeof window !== 'undefined' && 'resume' in ctx) {
    const unlock = () => { void (ctx as AudioContext).resume(); if (ctx.state === 'running') off(); };
    const off = () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
  }
  if (opts.preload !== false) void engine.preload();
  const busOf = (name: string) => project.buses.find((b) => b.id === name || b.name === name);
  return {
    context: ctx,
    engine,
    project,
    play: (event: string, o?: PlayOptions) => engine.play(event, o),
    stop: (event?: string, fade?: number) => engine.stop(event, fade),
    music: {
      play: (state?: string) => music.play(state),
      setState: (state: string) => music.setState(state),
      stinger: (name: string) => music.stinger(name),
      stop: (fade?: number) => music.stop(fade),
      themeIn: () => { project.music.theme.mute = false; music.themeFadeIn(); },
      themeOut: () => { music.themeFadeOut(); project.music.theme.mute = true; },
      get state() { return project.music.states.find((s) => s.id === music.state)?.name ?? null; },
    },
    setVolume(bus: string, db: number) {
      if (bus === 'master') { engine.setMaster(db); return; }
      const b = busOf(bus); if (!b) return;
      b.gain = db; engine.applyGains();
    },
  };
}

export type GameSound = Awaited<ReturnType<typeof loadSounds>>;
