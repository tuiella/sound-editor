// 프로젝트 파일 형식(project.json). 편집기가 쓰고, 게임의 재생기(runtime.ts)가 읽는다.
// 소리 파일은 files에 메타만 두고, 실제 파일은 내보낸 묶음의 path에 있다.

export const FORMAT = 'sound-editor-project';
export const VERSION = 1;

export interface FileMeta {
  id: string;
  name: string; // 원래 파일 이름(확장자 포함)
  path: string; // 묶음 안의 경로, audio/이름
  dur: number; // 초
  mom: number; // 0.4초 창의 최대 순간 체감 음량(LUFS)
  avg: number; // 무음을 뺀 평균 체감 음량(LUFS)
  size: number; // 바이트
}

export interface Bus {
  id: string;
  name: string;
  color: string;
  gain: number; // dB
}

export interface Clip {
  file: string; // FileMeta.id
  on: boolean;
}

export interface SoundEvent {
  id: string;
  name: string; // 게임 코드가 부르는 이름
  folder: string; // 목록에서 묶는 이름. 비면 묶지 않는다
  bus: string;
  clips: Clip[];
  pick: 'random' | 'order'; // 무작위(같은 것을 연달아 내지 않음) 또는 차례대로
  target: number | null; // 목표 체감 음량(LUFS). 짧은 소리는 최대 순간, 반복 소리는 평균으로 맞춘다. null이면 맞추지 않는다
  pitch: number; // 음높이 흔들기 ±%
  vol: number; // 음량 흔들기 ±dB
  gain: number; // 이 이벤트만 더하거나 빼는 dB
  cooldown: number; // 한 번 울린 뒤 다시 내지 않는 초
  limit: number; // 동시에 울리는 수 한도. 0이면 한도 없음. 넘으면 가장 오래된 것을 줄인다
  loop: boolean; // 멈출 때까지 반복
  note: string; // 언제 나는 소리인지 메모
}

export interface MusicLayer {
  id: string;
  name: string;
  file: string | null;
  gain: number; // dB
}

export interface MusicState {
  id: string;
  name: string;
  layers: string[]; // 이 상태에서 울리는 층
}

export interface Stinger {
  id: string;
  name: string;
  file: string | null;
  at: 'beat' | 'bar'; // 다음 박 또는 다음 마디에 친다
  then: string | null; // 친 뒤 넘어갈 상태
  duck: number; // 치는 동안 음악 층을 줄이는 dB(0이면 그대로)
  gain: number; // dB
}

// 선율: 층 위에 곡 파일을 돌려 가며 얹는다. 정한 상태에서만 나오고, 경계에서 들어오고 빠진다
export interface MusicTheme {
  files: string[];
  states: string[]; // 나오는 상태
  target: number | null; // 곡마다 평균 체감 음량을 이 값에 맞춘다(LUFS)
  fade: number; // 들어오고 빠지는 마디 수
  rest: number; // 곡이 끝난 뒤 쉬는 초
  resume: boolean; // 빠진 곡을 다음에 그 자리부터 잇는다(남은 길이가 15초 넘을 때)
  mute?: boolean; // 음소거. 0.3초에 걸쳐 빠지고, 풀면 끊긴 자리부터 다시
}

export interface Music {
  bus: string;
  bpm: number;
  beats: number; // 한 마디의 박 수
  quantize: 'bar' | 'beat'; // 상태를 올릴 때 넘어가는 경계
  fade: number; // 층이 들어오고 빠지는 마디 수
  hold: number; // 내려갈 때 상태마다 머무는 마디 수. 0이면 바로 내려간다
  layers: MusicLayer[];
  states: MusicState[]; // 앞이 약하고 뒤가 강하다
  stingers: Stinger[];
  theme: MusicTheme;
}

export interface SeqItem {
  id: string;
  t: number; // 초
  kind: 'event' | 'state' | 'stinger' | 'stop';
  ref: string; // 이벤트, 상태, 스팅어의 id
}

export interface Project {
  format: typeof FORMAT;
  version: number;
  id: string;
  name: string;
  buses: Bus[];
  events: SoundEvent[];
  music: Music;
  files: Record<string, FileMeta>;
  seq: SeqItem[]; // 테스트 장면
  limiter: boolean; // 출력 앞 리미터(−12 dB에서 누른다)
}

export const MASTER = 'master';
