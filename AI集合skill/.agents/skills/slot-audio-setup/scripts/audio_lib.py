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
        raise SystemExit('[audio_lib] 找不到 %s' % meta)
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


def game_code(root: Path):
    """從 assets/Game/Script/G####_*.ts 或場景名推遊戲代號（G1028）。"""
    root = Path(root)
    for p in sorted((root / 'assets' / 'Game').rglob('G[0-9][0-9][0-9][0-9]_*.ts')):
        m = re.match(r'^(G\d{4})_', p.name)
        if m:
            return m.group(1)
    for p in sorted((root / 'assets' / 'Game').rglob('*.scene')):
        m = re.search(r'(G\d{4})', p.name)
        if m:
            return m.group(1)
    return None


def game_name(root: Path):
    """Scene_G1028_WildFrontier.scene -> WildFrontier。"""
    for p in sorted((Path(root) / 'assets' / 'Game').rglob('*.scene')):
        m = re.match(r'^Scene_G\d{4}_(.+)\.scene$', p.name)
        if m:
            return m.group(1)
    return None


def main_scene(root: Path):
    scenes = sorted((Path(root) / 'assets' / 'Game').rglob('Scene_*.scene'))
    return scenes[0] if scenes else None


def sound_dir(root: Path) -> Path:
    """AudioMixer json 與隨場景載入的 BGM 放這裡（與 BrawlRooster 一致）。"""
    return Path(root) / 'assets' / 'Game' / 'game' / 'Sound'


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
