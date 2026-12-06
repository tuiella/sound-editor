# 사운드 에디터

게임 소리를 이벤트 단위로 다루는 편집기다. 브라우저에서 돌고, 소리 파일과 프로젝트는 그 브라우저(IndexedDB)에만 저장된다.

```bash
npm install
npm run dev     # http://localhost:5180
npm test
npm run build   # dist/
```

## 기능

- 파일이나 폴더를 끌어다 놓으면 이름 끝(`_a`, `-2`, `03`, `(1)`)만 다른 파일을 한 이벤트의 후보로 묶는다. 파일마다 체감 음량(BS.1770)을 잰다.
- 이벤트: 후보(무작위 또는 차례), 목표 체감 음량(LUFS), 음높이와 음량 흔들기, 쿨타임, 동시 재생 한도, 반복, 버스.
- 어댑티브 음악: 길이를 맞춘 층(스템)을 한 시계로 돌린다. 상태마다 켜는 층을 고른다. 올라갈 때는 다음 마디나 박에, 내려갈 때는 상태마다 정한 마디를 머물며 한 단계씩. 스팅어는 다음 박이나 마디에 치고 정한 상태로 넘어간다.
- 선율: 층 위에 곡 파일을 돌려 가며 얹는다. 정한 상태에서만 다음 마디부터 들어오고, 빠질 때는 끊긴 자리를 기억했다가 다음에 잇는다. 곡이 끝나면 정한 초만큼 쉬고 방금 튼 곡이 아닌 곡으로. 음량 막대, 음소거, 페이드 인과 아웃(다음 마디부터 페이드 마디에 걸쳐)이 있고, 다시 넣으면 끊긴 자리부터 잇는다.
- 테스트 장면: 이벤트와 음악 상태를 시간 위에 놓고 함께 튼다. 기록을 켜면 재생 중에 낸 소리와 바꾼 상태가 찍힌다.
- 믹서(버스, 페이더, 피크 미터, 리미터), 되돌리기, 프로젝트 여러 개. 패널 경계를 끌어 크기를 바꾼다(두 번 누르면 처음 크기).
- 내보내기(zip): `project.json`, `audio/`, `sound-runtime.js`, `README.md`.

## 웹 게임에 넣기

```js
import { loadSounds } from './sound/sound-runtime.js';
const sound = await loadSounds('./sound/project.json');
sound.play('jump');
sound.music.play('평시');
sound.music.setState('전투');
sound.music.stinger('승리');
sound.music.themeOut();   // 선율을 다음 마디부터 페이드로 뺀다. themeIn()으로 다시
sound.setVolume('효과음', -6);
```

재생기(`src/engine/`)는 편집기의 미리 듣기와 같은 코드다. 다른 엔진은 `project.json`을 직접 읽는다. 형식은 `src/engine/types.ts`.

## 구조

| 경로 | 내용 |
|---|---|
| `src/engine/` | 재생 엔진, 어댑티브 음악, 체감 음량, 게임용 재생기 |
| `src/model/` | 프로젝트 형식, 파일 이름으로 묶기, 저장, 되돌리기, zip |
| `src/ui/` | 화면 |
| `public/examples/oceanworks/` | 예제 프로젝트. 오션웍스 효과음 42개, 합성 음악 스템 4개, 스팅어 2개, 피아노 선율 3곡 |
| `tools/render-example.mjs`, `tools/build-example.py` | 예제의 음악을 녹음하고 프로젝트를 다시 만든다 |

## 라이선스

코드는 [MIT](LICENSE)다. `public/examples/`의 소리 파일은 예제로 넣은 게임 자산이라 MIT 대상이 아니고, 따로 허락 없이 가져다 쓸 수 없다.
