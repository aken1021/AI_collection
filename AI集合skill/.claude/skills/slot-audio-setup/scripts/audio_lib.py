# -*- coding: utf-8 -*-
"""slot-audio-setup 的共用函式。

只用標準庫（讀 .xlsx 時才 import openpyxl），純檔案操作，
不需要 Cocos Editor 開著。
"""
from __future__ import annotations

import json
import re
import struct
import sys
import uuid as _uuid
from pathlib import Path

# --------------------------------------------------------------------------- #
# 基本
# --------------------------------------------------------------------------- #
AUDIO_EXT = {'.mp3', '.m4a', '.wav', '.ogg'}
DEFAULT_BUNDLE = 'GameAudio'
MIXER_LIST_KEY = 'AudioMixer'

#: 底層共用模組硬寫死的 clip key —— 遊戲層不可另作他用（會被底層搶著播）
RESERVED_KEYS = {
    'wheel_stop': 'SlotModule/Wheel/Wheel.ts 停輪音 fallback',
    'trigger_alarm1': 'SlotModule/Award/AwardController.ts',
    'win_count_loop': 'SlotModule/Award/WinEffectManager.ts 滾分循環',
    'win_count_end': 'SlotModule/Award/WinEffectManager.ts 滾分結束',
    'SLOT_setting': 'SlotCommon/.../SlotUIBtn.ts 設定鈕',
}


def utf8_stdout():
    """Windows 終端預設 cp950，中文報告會變亂碼。"""
    try:
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    except Exception:
        pass


def find_project_root(start: Path) -> Path:
    """往上找到含 assets/ 的專案根。"""
    cur = Path(start).resolve()
    for p in [cur, *cur.parents]:
        if (p / 'assets').is_dir() and (
            (p / 'project.json').is_file() or (p / 'assets' / 'Game').is_dir()
        ):
            return p
    raise SystemExit('[audio_lib] 找不到專案根（從 %s 往上找）' % start)


def load_json(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def dump_json(data) -> str:
    return json.dumps(data, ensure_ascii=False, indent=2) + '\n'


def dump_mixer_json(data) -> str:
    """AudioMixer json 沿用底層匯出時的 4 空白縮排，方便與人工匯出的檔比對。"""
    return json.dumps(data, ensure_ascii=False, indent=4) + '\n'


def new_uuid() -> str:
    return str(_uuid.uuid4())


# --------------------------------------------------------------------------- #
# Cocos 壓縮 uuid（prefab / scene 裡 script 元件的 __type__）
# --------------------------------------------------------------------------- #
_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'


def compress_uuid(raw: str) -> str:
    """'987b65d4-a5ab-4d73-9111-7a38c8a625cc' -> '987b6XUpatNc5ERejjIpiXM'

    前 5 個 hex 原樣保留，剩下 27 個 hex 每 3 個（12 bits）編成 2 個 base64 字元。
    """
    hex_str = raw.replace('-', '')
    if len(hex_str) != 32:
        raise ValueError('不是 32 碼 uuid: %s' % raw)
    out = [hex_str[:5]]
    for i in range(5, 32, 3):
        n = int(hex_str[i:i + 3], 16)
        out.append(_B64[n >> 6] + _B64[n & 63])
    return ''.join(out)


def script_type_id(root: Path, ts_rel: str) -> str:
    """讀 <ts>.meta 的 uuid 並壓縮成 prefab / scene 裡的 __type__。"""
    meta = Path(root) / (ts_rel + '.meta')
    if not meta.is_file():
        raise SystemExit('[audio_lib] 找不到 %s\n多半是 submodule 還沒拉：'
                         '在專案根執行 git submodule update --init --recursive' % meta)
    return compress_uuid(load_json(meta)['uuid'])


# --------------------------------------------------------------------------- #
# .meta
# --------------------------------------------------------------------------- #
def audio_meta(uuid_str=None) -> dict:
    """audio-clip 匯入器的 .meta。

    downloadMode 0 與專案既有音檔一致。imported 給 False，
    讓 Cocos 開專案時自己補 files 並產生 runtime json。
    """
    return {
        'ver': '1.0.0',
        'importer': 'audio-clip',
        'imported': False,
        'uuid': uuid_str or new_uuid(),
        'files': [],
        'subMetas': {},
        'userData': {'downloadMode': 0},
    }


def dir_meta(is_bundle=False, uuid_str=None) -> dict:
    return {
        'ver': '1.2.0',
        'importer': 'directory',
        'imported': True,
        'uuid': uuid_str or new_uuid(),
        'files': [],
        'subMetas': {},
        'userData': {'isBundle': True} if is_bundle else {},
    }


def prefab_meta(uuid_str=None, node_name='AudioClipList') -> dict:
    return {
        'ver': '1.1.50',
        'importer': 'prefab',
        'imported': True,
        'uuid': uuid_str or new_uuid(),
        'files': ['.json'],
        'subMetas': {},
        'userData': {'syncNodeName': node_name},
    }


def json_meta(uuid_str=None) -> dict:
    return {
        'ver': '2.0.1',
        'importer': 'json',
        'imported': True,
        'uuid': uuid_str or new_uuid(),
        'files': ['.json'],
        'subMetas': {},
        'userData': {},
    }


def read_meta_uuid(asset):
    meta = Path(str(asset) + '.meta')
    if meta.is_file():
        try:
            return load_json(meta).get('uuid')
        except Exception:
            return None
    return None


def write_meta(asset, meta: dict):
    Path(str(asset) + '.meta').write_text(dump_json(meta), encoding='utf-8')


# --------------------------------------------------------------------------- #
# 音檔長度 / 格式探測（純標準庫）
# --------------------------------------------------------------------------- #
_MP3_BR = [
    [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
    [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
    [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
    [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
]
_MP3_SR = {3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000]}
_MODE = {0: 'stereo', 1: 'joint', 2: 'dual', 3: 'mono'}


def _probe_mp3(data: bytes) -> dict:
    i = 0
    if data[:3] == b'ID3':
        i = 10 + ((data[6] & 0x7F) << 21 | (data[7] & 0x7F) << 14
                  | (data[8] & 0x7F) << 7 | (data[9] & 0x7F))
    total = 0.0
    frames = 0
    brs, srs, modes = set(), set(), set()
    n = len(data)
    while i < n - 4:
        if data[i] == 0xFF and (data[i + 1] & 0xE0) == 0xE0:
            h = struct.unpack('>I', data[i:i + 4])[0]
            ver, layer = (h >> 19) & 3, (h >> 17) & 3
            bri, sri = (h >> 12) & 0xF, (h >> 10) & 3
            pad, mode = (h >> 9) & 1, (h >> 6) & 3
            if layer == 0 or ver == 1 or sri == 3 or bri in (0, 15):
                i += 1
                continue
            srate = _MP3_SR[ver][sri]
            row = (3 - layer) if ver == 3 else (3 if layer == 3 else 4)
            bitrate = _MP3_BR[row][bri]
            spf = 384 if layer == 3 else (1152 if layer == 2 else (1152 if ver == 3 else 576))
            flen = int(spf / 8 * bitrate * 1000 / srate) + pad
            if flen <= 0:
                i += 1
                continue
            total += spf / srate
            frames += 1
            brs.add(bitrate)
            srs.add(srate)
            modes.add(mode)
            i += flen
        else:
            i += 1
    bitrate = None
    if brs:
        bitrate = min(brs) if len(brs) == 1 else 'VBR%d-%d' % (min(brs), max(brs))
    return {
        'dur': round(total, 2),
        'frames': frames,
        'bitrate': bitrate,
        'samplerate': sorted(srs)[0] if srs else None,
        'channels': _MODE.get(min(modes), '?') if modes else '?',
    }


def _probe_mp4(data: bytes) -> dict:
    """在 moov/mvhd 裡找 timescale / duration。"""
    idx = data.find(b'mvhd')
    if idx < 0:
        return {'dur': 0.0, 'note': 'mvhd 找不到'}
    p = idx + 4
    ver = data[p]
    if ver == 1:
        ts = struct.unpack('>I', data[p + 20:p + 24])[0]
        du = struct.unpack('>Q', data[p + 24:p + 32])[0]
    else:
        ts = struct.unpack('>I', data[p + 12:p + 16])[0]
        du = struct.unpack('>I', data[p + 16:p + 20])[0]
    return {'dur': round(du / ts, 2) if ts else 0.0, 'bitrate': None,
            'samplerate': None, 'channels': '?'}


def _probe_wav(data: bytes) -> dict:
    if data[:4] != b'RIFF':
        return {'dur': 0.0}
    sr = struct.unpack('<I', data[24:28])[0]
    byte_rate = struct.unpack('<I', data[28:32])[0]
    ch = struct.unpack('<H', data[22:24])[0]
    idx = data.find(b'data', 12)
    size = struct.unpack('<I', data[idx + 4:idx + 8])[0] if idx > 0 else 0
    return {'dur': round(size / byte_rate, 2) if byte_rate else 0.0,
            'bitrate': byte_rate * 8 // 1000, 'samplerate': sr,
            'channels': 'mono' if ch == 1 else '%dch' % ch}


def probe_audio(path) -> dict:
    path = Path(path)
    data = path.read_bytes()
    ext = path.suffix.lower()
    try:
        if ext == '.mp3':
            info = _probe_mp3(data)
        elif ext in ('.m4a', '.mp4', '.aac'):
            info = _probe_mp4(data)
        elif ext == '.wav':
            info = _probe_wav(data)
        else:
            info = {'dur': 0.0, 'note': '%s 不支援長度解析' % ext}
    except Exception as exc:  # 壞檔不要讓整批停下來
        info = {'dur': 0.0, 'note': '解析失敗: %s' % exc}
    info.update(file=path.name, stem=path.stem, size=path.stat().st_size,
                ext=ext, path=str(path))
    return info


def scan_audio_dir(folder) -> list:
    folder = Path(folder)
    if not folder.is_dir():
        raise SystemExit('[audio_lib] 音檔資料夾不存在：%s' % folder)
    files = [p for p in sorted(folder.rglob('*')) if p.suffix.lower() in AUDIO_EXT]
    return [probe_audio(p) for p in files]


# --------------------------------------------------------------------------- #
# clip key
# --------------------------------------------------------------------------- #
_SECTION_RE = re.compile(r'^(MG|FG|SG|JP|CM)_(BGM|SFX|MIX|VO)_(.+)$', re.I)
_PREFIX_RE = re.compile(r'^([A-Za-z0-9]+)_((?:MG|FG|SG|JP|CM)_(?:BGM|SFX|MIX|VO)_.+)$', re.I)


def strip_game_prefix(stem: str, prefix=None) -> str:
    """去掉遊戲代號前綴：'1024_MG_SFX_SpinStart' -> 'MG_SFX_SpinStart'。"""
    if prefix and stem.lower().startswith(prefix.lower() + '_'):
        return stem[len(prefix) + 1:]
    m = _PREFIX_RE.match(stem)
    return m.group(2) if m else stem


def detect_game_prefix(stems):
    """交付檔名的共同前綴（'1024_MG_SFX_x' -> '1024'）；抓不到回 None。"""
    heads = {}
    for s in stems:
        m = _PREFIX_RE.match(s)
        if m:
            heads[m.group(1)] = heads.get(m.group(1), 0) + 1
    if not heads:
        return None
    top, cnt = max(heads.items(), key=lambda kv: kv[1])
    return top if cnt >= 2 else None


def short_key(key: str) -> str:
    """'MG_SFX_SpinStart' -> 'SpinStart'。

    只縮 SFX；BGM / MIX 原樣保留（那些名字本身就靠 MG_/FG_ 區分，縮了會看不懂）。
    """
    m = _SECTION_RE.match(key)
    if not m or m.group(2).upper() != 'SFX':
        return key
    return m.group(3)


def make_keys(stems, prefix=None, short=False) -> dict:
    """回傳 {stem: clip_key}；短名撞名時該筆自動退回長名。"""
    base = {s: strip_game_prefix(s, prefix) for s in stems}
    if not short:
        return base
    buckets = {}
    for stem, long_key in base.items():
        buckets.setdefault(short_key(long_key), []).append(stem)
    out = {}
    for stem, long_key in base.items():
        sk = short_key(long_key)
        out[stem] = long_key if len(buckets[sk]) > 1 else sk
    return out


# --------------------------------------------------------------------------- #
# 規格表（xlsx / csv）
# --------------------------------------------------------------------------- #
#: 規格表欄位 -> 內部欄名。比對時去掉空白、取「包含」關係。
COLUMN_ALIASES = {
    'no': ['編號', '序號', 'no', 'id'],
    'scene': ['運用場景', '使用場景', '場景', '用途'],
    'kind': ['類型', '種類'],
    'filename': ['檔名', '檔案名稱', 'filename', 'file'],
    'melody': ['旋律'],
    'loop': ['loop', '循環'],
    'power': ['強度'],
    'length': ['聲音長度', '長度', '秒數'],
    'desc': ['需求說明', '說明', '腳本'],
    'ref_video': ['示意影片檔名', '示意影片'],
    'ref_time': ['示意影片時間點', '時間點'],
    'ref_sound': ['參考影片或聲音檔', '參考聲音', '參考'],
    'note': ['備註'],
    'modify': ['修改說明'],
    'accept': ['驗收'],
}


def _norm(s) -> str:
    return re.sub(r'\s+', '', str(s or '')).lower()


def _map_columns(header_rows) -> dict:
    """規格表的表頭常跨 2~3 列，把前幾列疊起來一起比對。"""
    width = max(len(r) for r in header_rows)
    merged = []
    for c in range(width):
        merged.append(''.join(_norm(r[c]) if c < len(r) else '' for r in header_rows))
    mapping = {}
    for field, names in COLUMN_ALIASES.items():
        for c, text in enumerate(merged):
            if text and any(_norm(n) in text for n in names):
                mapping.setdefault(field, c)
                break
    return mapping


def _read_rows(path: Path, sheet=None):
    if path.suffix.lower() in ('.xlsx', '.xlsm'):
        try:
            import openpyxl
        except ImportError:
            raise SystemExit('[audio_lib] 讀 .xlsx 需要 openpyxl：pip install openpyxl')
        wb = openpyxl.load_workbook(path, data_only=True)
        ws = wb[sheet] if sheet else wb.worksheets[0]
        return [['' if v is None else str(v).strip() for v in r]
                for r in ws.iter_rows(values_only=True)]
    if path.suffix.lower() in ('.csv', '.tsv'):
        import csv
        delim = '\t' if path.suffix.lower() == '.tsv' else ','
        with path.open(encoding='utf-8-sig', newline='') as fh:
            return [[c.strip() for c in r] for r in csv.reader(fh, delimiter=delim)]
    raise SystemExit('[audio_lib] 規格表只支援 .xlsx/.csv/.tsv：%s' % path.name)


def read_spec(path, sheet=None) -> list:
    """讀規格表，回傳 list of dict。

    容許：表頭跨列、章節標題列（MAIN GAME / FREE GAME）、空白列、
    「檔名」欄寫成 `X_1~3` 這種一列代表多支的寫法（保留原字串，由對帳處理）。
    """
    path = Path(path)
    rows = _read_rows(path, sheet)
    head = next((i for i, r in enumerate(rows)
                 if any('檔名' in _norm(c) or _norm(c) in ('filename', 'file')
                        for c in r)), None)
    if head is None:
        raise SystemExit('[audio_lib] 規格表找不到「檔名」欄，無法解析')
    mapping = _map_columns(rows[head:head + 3])
    if 'filename' not in mapping:
        raise SystemExit('[audio_lib] 規格表找不到「檔名」欄，無法解析')

    def cell(row, field):
        c = mapping.get(field)
        return row[c].strip() if c is not None and c < len(row) else ''

    out, section = [], ''
    for row in rows[head + 1:]:
        if not any(row):
            continue
        first = row[0].strip() if row else ''
        if not cell(row, 'filename'):
            # 只有一兩欄有字 -> 視為章節標題列（MAIN GAME / FREE GAME）
            if first and len([c for c in row if c.strip()]) <= 2:
                section = first
            continue
        out.append({
            'section': section,
            'no': cell(row, 'no'),
            'scene': cell(row, 'scene'),
            'kind': cell(row, 'kind'),
            'filename': cell(row, 'filename'),
            'melody': cell(row, 'melody'),
            'loop': cell(row, 'loop'),
            'power': cell(row, 'power'),
            'length': cell(row, 'length'),
            'desc': cell(row, 'desc'),
            'ref_video': cell(row, 'ref_video'),
            'ref_time': cell(row, 'ref_time'),
            'ref_sound': cell(row, 'ref_sound'),
            'note': cell(row, 'note'),
        })
    return out


def spec_seconds(text):
    """'30~40' -> 40.0；'5+8+10' -> 23.0；'1.5s' -> 1.5；讀不出來 None。"""
    t = str(text or '').replace('s', '').replace('秒', '').strip()
    if not t:
        return None
    nums = re.findall(r'[\d.]+', t)
    if not nums:
        return None
    if '+' in t:
        return round(sum(float(n) for n in nums), 2)
    return float(nums[-1])


def expand_spec_filename(name: str):
    """'X_1~3' -> ['X_1','X_2','X_3']；其餘回 [name]。"""
    m = re.match(r'^(.*?)(\d+)\s*~\s*(\d+)$', name.strip())
    if not m:
        return [name.strip()]
    head, a, b = m.group(1), int(m.group(2)), int(m.group(3))
    if b < a or b - a > 20:
        return [name.strip()]
    return ['%s%d' % (head, i) for i in range(a, b + 1)]


def is_loop(spec_row) -> bool:
    return str(spec_row.get('loop', '')).strip().upper() in ('O', 'YES', 'TRUE', '1', 'V')


def is_music(spec_row) -> bool:
    """類型含「音樂」且不含「音效」，或檔名有 _BGM_ -> 走 BGM group / playMusic。"""
    kind = str(spec_row.get('kind', ''))
    if '_BGM_' in str(spec_row.get('filename', '')).upper():
        return True
    return ('音樂' in kind or 'music' in kind.lower()) and '音效' not in kind


def _kind_says(kind: str):
    """規格「類型」欄 -> 'music' / 'sfx' / None（空白或兩個都寫）。"""
    kind = str(kind or '')
    low = kind.lower()
    m = '音樂' in kind or 'music' in low or 'bgm' in low
    s = '音效' in kind or 'sfx' in low or 'sound effect' in low
    if m == s:
        return None
    return 'music' if m else 'sfx'


def music_basis(spec_row, stem: str):
    """判斷一支 clip 是音樂還是音效，回傳 (是否音樂, 依據, 原因)。

    依據是 'filename' / 'spec' / 'unsure'。'unsure' 代表證據不足或互相矛盾，
    這時「是否音樂」只是沿用 is_music 的暫定值，**要回頭問使用者**，不要默默當成音效
    —— 判錯的話 BGM 不進 BGM group（不會被 Duck、不能一起靜音），
    `--bgm scene` 也不會把它放進場景。
    """
    # 各遊戲的段落前綴不一定是 MG_/FG_（MoneyGong 用 LB_SFX_…），所以只找 _BGM_ 這類標記本身
    m = re.search(r'(?:^|_)(BGM|SFX|MIX|VO)(?:_|$)', strip_game_prefix(stem), re.I)
    tag = m.group(1).upper() if m else None
    kind = (spec_row or {}).get('kind', '')
    says = _kind_says(kind)
    guess = is_music(spec_row) if spec_row else tag == 'BGM'
    if tag == 'BGM':
        if says == 'sfx':
            return guess, 'unsure', '檔名是 _BGM_，規格類型卻寫「%s」' % kind
        return True, 'filename', '檔名 _BGM_'
    if tag in ('SFX', 'VO'):
        if says == 'music':
            return guess, 'unsure', '檔名是 _%s_，規格類型卻寫「%s」' % (tag, kind)
        return False, 'filename', '檔名 _%s_' % tag
    if says:
        return says == 'music', 'spec', '規格類型「%s」' % kind
    if tag == 'MIX':
        why = '_MIX_ 混音檔，規格類型' + ('同時寫音樂和音效' if kind else '沒寫')
    elif spec_row is None:
        why = '規格表沒列，檔名也沒有 _BGM_／_SFX_'
    elif kind:
        why = '規格類型「%s」同時寫音樂和音效' % kind
    else:
        why = '規格類型空白，檔名也沒有 _BGM_／_SFX_'
    return guess, 'unsure', why


def suggest_volume(spec_row) -> float:
    """volume 一律 1。

    規格的「強度」欄是音色設計的相對強弱（音效師混音時就做進音檔了），
    不是播放音量，拿它推 volume 只會讓每支音都偏掉一點、又沒有依據。
    真正的音量平衡請在遊戲內 AudioMixer 面板調，調完用
    `SoundManager.exportAudioMixerJsonFile()` 匯出回寫。
    """
    return 1.0


# --------------------------------------------------------------------------- #
# 專案內位置
# --------------------------------------------------------------------------- #
def bundle_dir(root: Path, name=DEFAULT_BUNDLE) -> Path:
    """已存在就用既有位置，否則有 assets/Bundle 放它底下，沒有就放 assets 底下。"""
    root = Path(root)
    for cand in (root / 'assets' / name, root / 'assets' / 'Bundle' / name):
        if cand.is_dir():
            return cand
    base = root / 'assets' / 'Bundle'
    if not base.is_dir():
        base = root / 'assets'
    return base / name


# 遊戲代號有 4 位數（G1028）也有 2 位數（G04、G18、G70）的老專案，兩種都要認
_SCENE_RE = re.compile(r'^Scene_(G\d{2,4})_(.+)\.scene$')


def game_code(root: Path):
    """從主場景名（Scene_G1028_X.scene）推遊戲代號，退而求其次看 G####_*.ts。"""
    root = Path(root)
    for p in sorted((root / 'assets' / 'Game').rglob('Scene_*.scene')):
        m = _SCENE_RE.match(p.name)
        if m:
            return m.group(1)
    for p in sorted((root / 'assets' / 'Game').rglob('G*_*.ts')):
        m = re.match(r'^(G\d{2,4})_', p.name)
        if m:
            return m.group(1)
    return None


def game_name(root: Path):
    """Scene_G1028_WildFrontier.scene -> WildFrontier；Scene_G18_5DragonsLegend -> 5DragonsLegend。"""
    for p in sorted((Path(root) / 'assets' / 'Game').rglob('Scene_*.scene')):
        m = _SCENE_RE.match(p.name)
        if m:
            return m.group(2)
    return None


def main_scene(root: Path):
    scenes = sorted((Path(root) / 'assets' / 'Game').rglob('Scene_*.scene'))
    return scenes[0] if scenes else None


def sound_dir(root: Path) -> Path:
    """AudioMixer json 與隨場景載入的 BGM 放這裡（與 BrawlRooster 一致）。"""
    return Path(root) / 'assets' / 'Game' / 'game' / 'Sound'


def submodule_dirs(root: Path) -> set:
    """.gitmodules 列的資料夾（底層共用碼）。讀不到就用常見的那幾個。"""
    root = Path(root)
    gm = root / '.gitmodules'
    dirs = set()
    if gm.is_file():
        for line in gm.read_text(encoding='utf-8', errors='ignore').splitlines():
            m = re.match(r'\s*path\s*=\s*(.+?)\s*$', line)
            if m:
                dirs.add((root / m.group(1)).resolve())
    if not dirs:
        dirs = {(root / 'assets' / d).resolve() for d in ('0_Common', 'Common', 'CommonModule')}
    return dirs


def find_mixer_jsons(root: Path) -> list:
    """專案自己的 AudioMixer*.json（不含 submodule 裡的範本）。

    各專案放的位置不一樣：Game/game/Sound、Game/Audio、Game/Settings、甚至 bundle 裡，
    所以用找的，不要假設在 sound_dir。
    """
    root = Path(root)
    subs = submodule_dirs(root)
    out = []
    for p in sorted((root / 'assets').rglob('AudioMixer*.json')):
        rp = p.resolve()
        if any(s == rp or s in rp.parents for s in subs):
            continue
        out.append(p)
    return out


def mixer_json(root: Path, name=None):
    """回傳 (這台遊戲的 AudioMixer json 路徑, 怎麼找到的)。

    依序：場景已經接的那份 → 專案裡唯一的那份 → 新建在 sound_dir。
    既有專案的場景多半早就接了某份 json，另外生一份新的等於白做（場景不會載它）。
    """
    root = Path(root)
    found = find_mixer_jsons(root)
    scene = main_scene(root)
    text = scene.read_text(encoding='utf-8', errors='ignore') if scene else ''
    wired = [p for p in found if read_meta_uuid(p) and read_meta_uuid(p) in text]
    if wired:
        return wired[0], '場景已接的那份'
    if len(found) == 1:
        return found[0], '專案裡既有的那份'
    new = sound_dir(root) / ('AudioMixer_%s.json' % (name or game_name(root) or 'Game'))
    if found:
        return new, '有 %d 份但場景都沒接，新建一份（舊的：%s）' % (
            len(found), '、'.join(p.relative_to(root).as_posix() for p in found))
    return new, '新建'


def owning_bundle(root: Path, path: Path):
    """最近一層 isBundle 資料夾；不在任何 bundle 裡回 None。"""
    path = Path(path).resolve()
    assets = (Path(root) / 'assets').resolve()
    for d in path.parents:
        if d == assets or assets not in d.parents:
            break
        meta = Path(str(d) + '.meta')
        if meta.is_file():
            try:
                if load_json(meta).get('userData', {}).get('isBundle'):
                    return d
            except Exception:
                pass
    return None


def in_bundle(root: Path, path: Path) -> bool:
    """AudioMixer json 是不是放在「跟主場景不同」的 bundle 裡。

    assets/Game 本身通常就是場景所在的 bundle，放那裡沒事；放進 GameAudio 這種
    場景之後才載的 bundle，場景載入時 json 還拿不到，整份混音設定會安靜失效。
    """
    mine = owning_bundle(root, path)
    if mine is None:
        return False
    scene = main_scene(root)
    return scene is None or owning_bundle(root, scene) != mine


def prefab_clip_names(prefab: Path) -> list:
    """AudioClipList.prefab 裡所有 AudioClipContainer 的 clipName（不分遊戲／共用）。"""
    if not Path(prefab).is_file():
        return []
    return [o.get('clipName', '') for o in load_json(prefab)
            if isinstance(o, dict) and o.get('__type__') == 'CommonAudioSetting']


def find_name_refs(root: Path, names) -> dict:
    """assets/Game 底下的 .ts / .prefab / .scene 有沒有用到這些 clipName（加引號的字面值）。

    回傳 {name: ['相對路徑', ...]}，只列有被用到的。用來擋「重建清單把程式還在用的名字刪掉」——
    play() 找不到名字只印 warn，畫面照跑，很難發現。
    """
    names = [n for n in names if n]
    if not names:
        return {}
    root = Path(root)
    rx = re.compile(r'''['"](%s)['"]''' % '|'.join(re.escape(n) for n in names))
    refs = {}
    game = root / 'assets' / 'Game'
    for ext in ('*.ts', '*.prefab', '*.scene'):
        for p in game.rglob(ext):
            try:
                text = p.read_text(encoding='utf-8', errors='ignore')
            except Exception:
                continue
            for m in set(rx.findall(text)):
                refs.setdefault(m, []).append(p.relative_to(root).as_posix())
    return refs


COMMON_TS = {
    'AudioClipContainer': 'assets/CommonModule/Script/Audio/AudioClipContainer.ts',
    'AudioMixerFileLoader': 'assets/CommonModule/Script/Manager/AudioTool/AudioMixerFileLoader.ts',
}


def preflight(root: Path) -> list:
    """開工前檢查，回傳要告訴使用者的問題（空 list = 沒問題）。"""
    root = Path(root)
    probs = []
    if not game_code(root) or not game_name(root):
        probs.append('認不出遊戲代號／名稱（找不到 assets/Game/**/Scene_G##_<名稱>.scene）。'
                     '交付來源樣板的 {game}/{code} 會是空的，請用 --source 指定來源')
    missing = [k for k, rel in COMMON_TS.items() if not (root / (rel + '.meta')).is_file()]
    if missing:
        probs.append('找不到底層的 %s（assets/CommonModule）。多半是 submodule 還沒拉，'
                     '先在專案根執行 `git submodule update --init --recursive`' % '、'.join(missing))
    try:
        import openpyxl  # noqa: F401
    except ImportError:
        probs.append('沒有 openpyxl，讀不了 .xlsx 規格表：`pip install openpyxl`（.csv 不需要）')
    return probs


# --------------------------------------------------------------------------- #
# 交付音檔來源（規格表＋音檔）
#
# 音檔本體只在專案 assets/ 留一份；音效師交付的原檔與規格表放在專案外的共用來源，
# 各專案用同一套規則找到自己的那份，不寫死任何遊戲的路徑。依序：
#   1. CLI --source（或直接給 --spec / --audio）
#   2. 專案 audio_data/audio_source.json 的 "source"
#   3. 環境變數 SLOT_AUDIO_SOURCE
#   4. skill 的 config.json 的 "audio_source"（預設 ../Slot_Audio/{game}）
#   5. 專案 audio_data/（舊做法）
# 2~4 是路徑樣板：{game}=GameName、{code}=G####、{root}=專案根，環境變數會展開，
# 相對路徑以專案根為準。2、3 指定了就必須存在；4 不存在才往下退。
# --------------------------------------------------------------------------- #
SKILL_DIR = Path(__file__).resolve().parent.parent
SOURCE_ENV = 'SLOT_AUDIO_SOURCE'


def audio_source_config_path(root: Path) -> Path:
    return Path(root) / 'audio_data' / 'audio_source.json'


def expand_source(template: str, root: Path) -> Path:
    import os
    root = Path(root)
    name, code = game_name(root), game_code(root)
    if ('{game}' in str(template) and not name) or ('{code}' in str(template) and not code):
        # 展開成空字串會變成 ../Slot_Audio/ 整個根目錄，可能誤認到別台遊戲的音檔
        raise SystemExit('[audio_lib] 認不出這個專案的遊戲名稱／代號，來源樣板 %s 展不開。'
                         '請用 --source <資料夾> 指定，或寫 audio_data/audio_source.json' % template)
    text = os.path.expandvars(str(template)).format(game=name or '', code=code or '', root=str(root))
    p = Path(text)
    return (p if p.is_absolute() else root / p).resolve()


def default_audio_source(root: Path):
    """skill config.json 樣板展開後的位置（不檢查是否存在），給錯誤訊息指路用。"""
    skill_cfg = SKILL_DIR / 'config.json'
    tpl = load_json(skill_cfg).get('audio_source') if skill_cfg.is_file() else None
    return expand_source(tpl, root) if tpl else Path(root) / 'audio_data'


def resolve_audio_source(root: Path, cli_source=None):
    """回傳 (來源資料夾, 說明)。找不到回 (None, 說明)。"""
    import os
    root = Path(root)
    if cli_source:
        return expand_source(cli_source, root), '--source'

    cfg = audio_source_config_path(root)
    if cfg.is_file():
        tpl = load_json(cfg).get('source')
        if tpl:
            p = expand_source(tpl, root)
            if not p.is_dir():
                raise SystemExit('[audio_lib] %s 指定的來源不存在：%s' % (cfg, p))
            return p, '%s（%s）' % (cfg.relative_to(root).as_posix(), tpl)

    tpl = os.environ.get(SOURCE_ENV)
    if tpl:
        p = expand_source(tpl, root)
        if not p.is_dir():
            raise SystemExit('[audio_lib] 環境變數 %s 指定的來源不存在：%s' % (SOURCE_ENV, p))
        return p, '環境變數 %s（%s）' % (SOURCE_ENV, tpl)

    skill_cfg = SKILL_DIR / 'config.json'
    if skill_cfg.is_file():
        tpl = load_json(skill_cfg).get('audio_source')
        if tpl:
            p = expand_source(tpl, root)
            if p.is_dir():
                return p, 'skill config.json（%s）' % tpl

    legacy = root / 'audio_data'
    if legacy.is_dir():
        return legacy, 'audio_data/（舊做法）'
    return None, '找不到來源'


def find_spec_and_audio(src: Path):
    """來源資料夾裡剛好一個規格表、一個音檔資料夾（或音檔直接放在來源根）時自動認。"""
    src = Path(src)
    specs = [p for p in src.glob('*.xls*') if not p.name.startswith('~$')]
    specs += list(src.glob('*.csv'))
    spec = specs[0] if len(specs) == 1 else None
    if any(p.suffix.lower() in AUDIO_EXT for p in src.iterdir() if p.is_file()):
        audio = src
    else:
        dirs = [p for p in src.iterdir() if p.is_dir()
                and any(q.suffix.lower() in AUDIO_EXT for q in p.rglob('*'))]
        audio = dirs[0] if len(dirs) == 1 else None
    return spec, audio


def manifest_path(root: Path) -> Path:
    return Path(root) / 'audio_data' / 'audio_manifest.json'


def load_manifest(root: Path) -> dict:
    p = manifest_path(root)
    if not p.is_file():
        raise SystemExit('[audio_lib] 找不到 %s，請先跑 audio_manifest.py' % p)
    return load_json(p)


def overrides_path(root: Path) -> Path:
    return Path(root) / 'audio_data' / 'audio_overrides.json'


def load_overrides(root: Path) -> dict:
    """人工覆寫規格推導出來的 mixer 值。

    規格表偶爾會填錯（例如 Intro 的 LOOP 欄標 O，但它必須播一次就接 Loop）。
    這種偏差寫在 audio_data/audio_overrides.json，讓產生器與驗收都認同一份，
    而不是去手改產生出來的 json —— 手改的下次重跑就沒了、也查不到理由。

        {
          "clips": {
            "MG_BGM_Intro": {"loop": 0, "_why": "Intro 播一次就接 Loop，規格 LOOP 欄填錯"}
          }
        }
    """
    p = overrides_path(root)
    if not p.is_file():
        return {}
    data = load_json(p)
    return data.get('clips', data if 'aliases' not in data else {}) or {}


def load_groups(root: Path) -> dict:
    """mixer 的 Group 定義，順便指定哪些 clip 屬於該 group。

        "groups": {
          "WIN": {"volume": 1, "limit": 0, "limitType": "first",
                  "clips": ["MG_MIX_BigWinLoop"]}
        }

    `clips` 只是給產生器用的歸屬清單，不會寫進 json 的 Group 區。
    """
    p = overrides_path(root)
    if not p.is_file():
        return {}
    return load_json(p).get('groups', {}) or {}


def load_ducks(root: Path) -> dict:
    """Duck 設定：某個 group 在播的時候，把另一個 group 壓低。

        "duck": {"WIN": {"BGM": {"volCut": -90, "begUnduck": 100, "unduckTime": 1}}}

    volCut 單位是 dB（-90 約等於靜音）；begUnduck 是「觸發音播放進度的百分比」，
    到了才開始用 unduckTime 秒淡回。語意見 AudioMixerStructure.DuckedGroup。
    """
    p = overrides_path(root)
    if not p.is_file():
        return {}
    return load_json(p).get('duck', {}) or {}


def load_aliases(root: Path) -> dict:
    """把底層寫死的 clip key 指到這台遊戲的某支音檔。

    底層會主動呼叫 wheel_stop / CM_Spin / trigger_alarm1 這些 key（見 RESERVED_KEYS）。
    清單裡沒有同名 clip 就完全沒聲音。用 alias 把它們指到自己的音檔，
    比繞過底層自己播安全，而且不用改 submodule。

        {
          "aliases": {
            "wheel_stop": {"target": "MG_SFX_ReelStop_1", "_why": "底層停輪音 fallback"},
            "CM_Spin":    {"target": "MG_SFX_SpinStart"}
          }
        }

    也可以簡寫成 {"wheel_stop": "MG_SFX_ReelStop_1"}。
    """
    p = overrides_path(root)
    if not p.is_file():
        return {}
    raw = load_json(p).get('aliases', {}) or {}
    out = {}
    for key, val in raw.items():
        out[key] = {'target': val} if isinstance(val, str) else dict(val)
    return out
