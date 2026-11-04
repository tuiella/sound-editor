# 예제 프로젝트(오션웍스)를 만든다. 게임에 들어간 효과음 OGG를 복사하고, render-example.mjs가 녹음한 음악 스템과
# 스팅어를 OGG로 바꾸고, public/examples/oceanworks/project.json을 쓴다.
#   python -I -X utf8 tools/build-example.py <오션웍스 public/sound 폴더> <스템 폴더>
import json, os, shutil, sys
import soundfile as sf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOUND, STEMS = sys.argv[1], sys.argv[2]
OUT = os.path.join(ROOT, 'public', 'examples', 'oceanworks')
AUD = os.path.join(OUT, 'audio')
shutil.rmtree(OUT, ignore_errors=True)
os.makedirs(AUD)

src = json.load(open(os.path.join(SOUND, 'sound-map.json'), encoding='utf-8'))

# 게임 상황 id: (이벤트 이름, 묶음, 버스, 메모). 메모 앞의 영문은 게임 코드의 사건 이름이다
EV = {
  'engage': ('교전 시작', '교전', 'sfx', 'battle. 함대가 교전 반경에 들어간 순간'),
  'fire': ('라운드 사격', '교전', 'sfx', '라운드마다 양쪽이 한 번씩 쏜다'),
  'hit_hull': ('선체 관통', '교전', 'sfx', '방어막을 넘은 피해가 선체에 들어갈 때'),
  'hit_deflect': ('방어막 튕김', '교전', 'sfx', '피해가 방어막에 다 막힐 때'),
  'kill_s': ('경비정 격침', '교전', 'sfx', '한 라운드에 여럿이면 가장 큰 함급 하나를 크게'),
  'kill_m': ('구축함 격침', '교전', 'sfx', ''),
  'kill_l': ('전함 격침', '교전', 'sfx', 'baseDown. 적 거점이 무너질 때도'),
  'crackle': ('센서 잡음', '교전', 'sfx', '교전 시작과 라운드 시작에 낮게. 관제실 스피커로 듣는다는 표시'),
  'win': ('교전 승리', '교전', 'sfx', '"요격 성공"이 찍히는 순간. 늘 같은 소리'),
  'lose': ('교전 패배', '교전', 'sfx', '"요격 실패"가 찍히는 순간'),
  'alarm': ('적 탐지', '경보', 'alarm', 'raidSeen. 레이더에 적 함대가 잡힌 순간'),
  'alert90': ('경계 90초', '경보', 'alarm', '가장 급한 침략이 90초 안으로 들어온 순간'),
  'damage': ('시설 피해', '경보', 'alarm', 'damage. 적이 시설을 부수거나 비축을 약탈했을 때'),
  'failed': ('해역 실패', '경보', 'alarm', 'failed. 기준 이상의 적이 본부에 닿은 순간'),
  'scoutLost': ('정찰선 격침', '경보', 'alarm', 'scoutLost. 정찰선 신호가 끊긴 순간'),
  'launch': ('함선 진수', '성장', 'sfx', 'shipLaunched. 셋이 한꺼번에 나와도 한 번(쿨타임)'),
  'sortie': ('함대 출정', '성장', 'sfx', 'sortie. 함대가 본부를 떠날 때'),
}

files = {}
def add_file(fid, name, path, dur, mom, avg):
    files[fid] = {'id': fid, 'name': name, 'path': path, 'dur': round(dur, 3), 'mom': mom, 'avg': avg, 'size': os.path.getsize(os.path.join(OUT, path))}

events = []
for sid, (name, folder, bus, note) in EV.items():
    sl = src['slots'][sid]
    clips = []
    for key in sl['files']:
        meta = src['files'][key]
        fn = os.path.basename(meta['src'])
        fid = 'f_' + fn[:-4]
        if fid not in files:
            shutil.copyfile(os.path.join(SOUND, meta['src']), os.path.join(AUD, fn))
            add_file(fid, fn, 'audio/' + fn, meta['dur'], meta['mom'], meta['avg'])
        clips.append({'file': fid, 'on': True})
    rnd = sl.get('rnd', True)
    events.append({
        'id': 'e_' + sid, 'name': name, 'folder': folder, 'bus': bus, 'clips': clips,
        'pick': 'random', 'target': sl['lu'], 'pitch': sl.get('pv', 0) if rnd else 0, 'vol': sl.get('gv', 0) if rnd else 0,
        'gain': 0, 'cooldown': sl.get('cd', 0), 'limit': 0, 'loop': False, 'note': note,
    })

# 음악 스템과 스팅어: WAV를 OGG로(긴 파일은 4096프레임씩 나눠 써야 soundfile이 죽지 않는다)
smeta = json.load(open(os.path.join(STEMS, 'meta.json'), encoding='utf-8'))
def to_ogg(name):
    data, sr = sf.read(os.path.join(STEMS, name + '.wav'), dtype='float32', always_2d=True)
    path = os.path.join(AUD, name + '.ogg')
    with sf.SoundFile(path, 'w', sr, data.shape[1], format='OGG', subtype='VORBIS') as f:
        for i in range(0, len(data), 4096): f.write(data[i:i + 4096])
    m = smeta[name]
    add_file('f_' + name, name + '.ogg', 'audio/' + name + '.ogg', m['dur'], m['mom'], m['avg'])

LAYERS = [('music_pad', '패드와 핑'), ('music_pulse', '저음 맥박'), ('music_tick', '째깍임과 북'), ('music_battle', '교전 타악')]
for n, _ in LAYERS: to_ogg(n)
for n in ('stinger_win', 'stinger_lose'): to_ogg(n)

# 선율: 오션웍스 피아노곡. 평시와 주의에서 돌려 튼다
theme_files = []
for key in src['theme']['files']:
    meta = src['files'][key]
    fn = os.path.basename(meta['src'])
    shutil.copyfile(os.path.join(SOUND, meta['src']), os.path.join(AUD, fn))
    add_file('f_' + fn[:-4], fn, 'audio/' + fn, meta['dur'], meta['mom'], meta['avg'])
    theme_files.append('f_' + fn[:-4])

layers = [{'id': 'l_' + n.split('_')[1], 'name': label, 'file': 'f_' + n, 'gain': 0} for n, label in LAYERS]
L = [l['id'] for l in layers]
states = [
    {'id': 's_calm', 'name': '평시', 'layers': L[:1]},
    {'id': 's_alert', 'name': '주의', 'layers': L[:2]},
    {'id': 's_warn', 'name': '경계', 'layers': L[:3]},
    {'id': 's_battle', 'name': '교전', 'layers': L[:4]},
]
music = {
    'bus': 'music', 'bpm': 100, 'beats': 4, 'quantize': 'bar', 'fade': 1, 'hold': 4,
    'layers': layers, 'states': states,
    'stingers': [
        {'id': 'g_win', 'name': '승리', 'file': 'f_stinger_win', 'at': 'beat', 'then': 's_calm', 'duck': 14, 'gain': 0},
        {'id': 'g_lose', 'name': '패배', 'file': 'f_stinger_lose', 'at': 'beat', 'then': 's_calm', 'duck': 14, 'gain': 0},
    ],
    'theme': {'files': theme_files, 'states': [s['id'] for s, on in zip(states, src['theme']['stages']) if on],
              'target': src['theme']['lu'], 'fade': 2, 'rest': src['theme']['rest'], 'resume': True},
}

# 테스트 장면: 평시에 함선 진수, 적 탐지, 90초 전 경계, 출정, 교전 네 라운드, 승리 스팅어, 한 단계씩 내려오기
n = [0]
def it(t, kind, ref):
    n[0] += 1
    return {'id': f'q{n[0]}', 't': round(t, 2), 'kind': kind, 'ref': ref}
seq = [it(0, 'state', 's_calm'), it(2.5, 'event', 'e_launch'), it(6, 'event', 'e_alarm'), it(6.2, 'state', 's_alert'),
       it(13, 'event', 'e_alert90'), it(13.2, 'state', 's_warn'), it(17, 'event', 'e_sortie'),
       it(21, 'state', 's_battle'), it(21, 'event', 'e_engage'), it(21.05, 'event', 'e_crackle')]
rounds = [('hit_hull', ['kill_s', 'kill_s']), ('hit_hull', ['kill_s']), ('hit_deflect', []), ('hit_hull', ['kill_m'])]
for i, (hit, kills) in enumerate(rounds):
    tr = 21.7 + i * 0.95
    seq += [it(tr, 'event', 'e_fire'), it(tr + 0.09, 'event', 'e_fire'), it(tr + 0.47, 'event', 'e_' + hit)]
    seq += [it(tr + 0.52 + j * 0.09, 'event', 'e_' + k) for j, k in enumerate(kills)]
seq += [it(25.6, 'stinger', 'g_win'), it(56, 'stop', '')]

project = {
    'format': 'sound-editor-project', 'version': 1, 'id': 'p_oceanworks', 'name': '오션웍스 예제',
    'buses': [
        {'id': 'music', 'name': '음악', 'color': '#a594f7', 'gain': 0},
        {'id': 'sfx', 'name': '효과음', 'color': '#52a9df', 'gain': 0},
        {'id': 'alarm', 'name': '경보', 'color': '#e4604f', 'gain': 0},
    ],
    'events': events, 'music': music, 'files': files, 'seq': seq, 'limiter': True,
}
json.dump(project, open(os.path.join(OUT, 'project.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
total = sum(f['size'] for f in files.values())
print(f'events {len(events)}, files {len(files)}, {total / 1e6:.2f} MB')
