#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
設定 / 修正 Cocos 專案圖片的壓縮設定 (compressSettings)。

有效 preset 來源：settings/v2/packages/builder.json 的 textureCompressConfig.userPreset
寫入位置：圖片的 .meta -> userData.compressSettings.{useCompressTexture, presetId}

處理四種目標：AutoAtlas(.pac) / Spine 圖 / jpg / fnt 用圖。
被 AutoAtlas 合走的散圖不個別設壓縮，只檢查 type 是否為 sprite-frame。

預設 dry-run，加 --apply 才寫檔。
"""

import argparse
import json
import re
import sys
from pathlib import Path

# Windows 主控台預設 cp950，中文會亂碼
for _s in (sys.stdout, sys.stderr):
    try:
        if (_s.encoding or '').lower().replace('-', '') != 'utf8':
            _s.reconfigure(encoding='utf-8')
    except (AttributeError, ValueError):
        pass

IMAGE_EXTS = {'.png', '.jpg', '.jpeg', '.webp'}
JPG_EXTS = {'.jpg', '.jpeg'}

# 分類代號
KIND_ATLAS = 'AutoAtlas'
KIND_SPINE = 'Spine'
KIND_JPG = 'JPG'
KIND_FNT = 'Fnt'
KIND_PACKED = '被Atlas合走'
KIND_OTHER = '未分類'

OTHER_LIST_LIMIT = 10   # 「未分類」清單最多列幾筆

# 處理結果
ACT_ADD = 'ADD'            # 沒有 compressSettings -> 新增
ACT_FIX = 'FIX'            # presetId 對應不到 -> 改成目標 preset
ACT_OK = 'OK'              # presetId 有效 -> 不動
ACT_TYPE = 'TYPE'          # type 不是 sprite-frame
ACT_NOMETA = 'NOMETA'      # 找不到 .meta


# ---------------------------------------------------------------- preset

def find_project_root(start: Path) -> Path:
    """從 start 往上找含 settings/v2/packages/builder.json 的專案根。"""
    for d in [start, *start.parents]:
        if (d / 'settings' / 'v2' / 'packages' / 'builder.json').is_file():
            return d
    raise SystemExit(f'[錯誤] 從 {start} 往上找不到 settings/v2/packages/builder.json，'
                     f'請用 --project-root 指定專案根。')


def load_presets(root: Path) -> dict:
    """回傳 {presetId: name}。"""
    f = root / 'settings' / 'v2' / 'packages' / 'builder.json'
    data = json.loads(f.read_text(encoding='utf-8'))
    user = data.get('textureCompressConfig', {}).get('userPreset', {}) or {}
    return {pid: (info or {}).get('name', '(無名稱)') for pid, info in user.items()}


def pick_default_preset(presets: dict, prefix: str):
    """找 name 以 prefix 開頭的 preset（不分大小寫），回傳 (id, name) 或 None。"""
    low = prefix.lower()
    for pid, name in presets.items():
        if name.lower().startswith(low):
            return pid, name
    return None


# ---------------------------------------------------------------- meta 讀寫

def read_meta(meta_path: Path):
    """回傳 (data, newline, trailing)。保留原換行風格與結尾換行，寫回才不會整檔 diff。"""
    raw = meta_path.read_text(encoding='utf-8', newline='')
    newline = '\r\n' if '\r\n' in raw else '\n'
    trailing = raw.endswith(('\n', '\r'))
    return json.loads(raw), newline, trailing


def write_meta(meta_path: Path, data, newline: str, trailing: bool):
    text = json.dumps(data, indent=2, ensure_ascii=False)
    if trailing:
        text += '\n'
    if newline != '\n':
        text = text.replace('\n', newline)
    meta_path.write_text(text, encoding='utf-8', newline='')


# ---------------------------------------------------------------- 掃描 / 分類

def _spine_atlas_files(base: Path):
    """spine 的 atlas 檔可能是 .atlas，也可能是 .atlas.txt（Cocos 常見）。"""
    found = set(base.rglob('*.atlas'))
    found.update(base.rglob('*.atlas.txt'))
    return sorted(found)


def _atlas_stem(atlas_file: Path) -> str:
    """ExtraBet.atlas.txt -> ExtraBet；Spin.atlas -> Spin"""
    name = atlas_file.name
    for suf in ('.atlas.txt', '.atlas'):
        if name.lower().endswith(suf):
            return name[:-len(suf)]
    return atlas_file.stem


def parse_spine_atlas(atlas_file: Path):
    """從 .atlas 取出它引用的圖檔（可能多張）。解析不到才退回同名比對。"""
    out = []
    try:
        lines = atlas_file.read_text(encoding='utf-8', errors='ignore').splitlines()
    except OSError:
        return out
    for line in lines:
        s = line.strip()
        # 圖名行：不含 ':'（那是屬性行）、不縮排、副檔名是圖片
        if not s or ':' in s or line[:1] in (' ', '\t'):
            continue
        if Path(s).suffix.lower() in IMAGE_EXTS:
            p = atlas_file.parent / s
            if p.is_file():
                out.append(p.resolve())
    if not out:
        # 退回同名：Spin.atlas.txt -> Spin.png / Spin.jpg ...
        stem = _atlas_stem(atlas_file)
        for ext in IMAGE_EXTS:
            p = atlas_file.parent / (stem + ext)
            if p.is_file():
                out.append(p.resolve())
                break
    return out


# 同時涵蓋文字格式 (page id=0 file="x.png") 與 XML 格式 (<page id="0" file="x.png"/>)
FNT_FILE_RE = re.compile(r'file\s*=\s*(?:"([^"]+)"|([^\s/>]+))')


def parse_fnt(fnt_file: Path):
    """從 .fnt 的 page 取出圖檔（檔名常帶 _0 後綴，不能靠同名比對）。"""
    out = []
    try:
        text = fnt_file.read_text(encoding='utf-8', errors='ignore')
    except OSError:
        return out
    for m in FNT_FILE_RE.finditer(text):
        name = (m.group(1) or m.group(2) or '').strip()
        if Path(name).suffix.lower() not in IMAGE_EXTS:
            continue
        p = fnt_file.parent / name
        if p.is_file():
            rp = p.resolve()
            if rp not in out:
                out.append(rp)
    return out


class AtlasScope:
    """判斷某張圖是否落在 AutoAtlas 的覆蓋範圍（atlas 所在目錄與其所有子目錄）。

    往上找到 assets 根為止，所以即使使用者只指定深層子資料夾，
    上層的 .pac 也一樣算數。
    """

    def __init__(self):
        self._dir_cache = {}
        self._scope_cache = {}

    def _has_pac(self, d: Path) -> bool:
        if d not in self._dir_cache:
            try:
                self._dir_cache[d] = any(d.glob('*.pac'))
            except OSError:
                self._dir_cache[d] = False
        return self._dir_cache[d]

    def covering_atlas_dir(self, img: Path):
        """回傳覆蓋這張圖的 atlas 目錄，沒有則 None。"""
        d = img.parent
        if d in self._scope_cache:
            return self._scope_cache[d]
        chain, found = [], None
        cur = d
        while True:
            chain.append(cur)
            if cur in self._scope_cache and self._scope_cache[cur] is not None:
                found = self._scope_cache[cur]
                break
            if self._has_pac(cur):
                found = cur
                break
            if cur.name == 'assets' or cur.parent == cur:
                break
            cur = cur.parent
        for c in chain:
            self._scope_cache[c] = found
        return found


def scan_dir(base: Path, scope: AtlasScope):
    """掃一個資料夾，回傳 {resolved_path: [kind, note]}。"""
    targets = {}
    claimed = set()

    def claim(p: Path, kind: str):
        p = p.resolve()
        claimed.add(p)
        if p in targets:
            # 一張圖被多個 .atlas/.fnt 共用（多 skel 共用一張 png）—— 只記一次
            return
        atlas_dir = scope.covering_atlas_dir(p)
        note = (f'⚠ 位於 AutoAtlas 範圍內({atlas_dir.name})，仍個別設定'
                if atlas_dir is not None else '')
        targets[p] = [kind, note]

    # 1) AutoAtlas 本身
    for pac in sorted(base.rglob('*.pac')):
        targets.setdefault(pac.resolve(), [KIND_ATLAS, ''])

    # 2) Spine：解析 .atlas / .atlas.txt 取真正引用的圖
    for at in _spine_atlas_files(base):
        for img in parse_spine_atlas(at):
            claim(img, KIND_SPINE)

    # 3) Fnt：解析 page 的 file=
    for fnt in sorted(base.rglob('*.fnt')):
        for img in parse_fnt(fnt):
            claim(img, KIND_FNT)

    # 4) 其餘圖片
    for img in sorted(base.rglob('*')):
        if not img.is_file() or img.suffix.lower() not in IMAGE_EXTS:
            continue
        rp = img.resolve()
        if rp in claimed or rp in targets:
            continue
        atlas_dir = scope.covering_atlas_dir(rp)
        if img.suffix.lower() in JPG_EXTS:
            note = (f'⚠ 位於 AutoAtlas 範圍內({atlas_dir.name})，仍個別設定'
                    if atlas_dir is not None else '')
            targets[rp] = [KIND_JPG, note]
        elif atlas_dir is not None:
            targets[rp] = [KIND_PACKED, f'由 {atlas_dir.name} 合圖']
        else:
            targets[rp] = [KIND_OTHER, '不屬於四種目標，且不在任何 AutoAtlas 範圍內']

    return targets


def scan(paths, scope: AtlasScope):
    """掃描指定路徑（資料夾或單檔），回傳 {resolved_path: [kind, note]}。

    指定單檔時：仍掃它所在資料夾以判斷分類（是否 spine/fnt 用圖、是否被 atlas 合走），
    但結果只保留該檔案本身。
    """
    merged = {}
    for root in paths:
        if root.is_file():
            found = scan_dir(root.parent, scope)
            rp = root.resolve()
            if rp in found:
                merged.setdefault(rp, found[rp])
            elif root.suffix.lower() in IMAGE_EXTS or root.suffix.lower() == '.pac':
                merged.setdefault(rp, [KIND_ATLAS if root.suffix.lower() == '.pac'
                                       else KIND_OTHER, ''])
            else:
                print(f'[略過] 不是圖片或 .pac: {root}', file=sys.stderr)
        else:
            for k, v in scan_dir(root, scope).items():
                merged.setdefault(k, v)
    return merged


# ---------------------------------------------------------------- 處理單一目標

def process(img: Path, kind: str, valid_ids: set, target_id: str,
            fix_type: bool, force_enable: bool, apply: bool):
    """回傳 result dict。"""
    meta_path = Path(str(img) + '.meta')
    res = {
        'path': img, 'kind': kind, 'meta': meta_path,
        'actions': [], 'warns': [], 'type': None, 'preset': None, 'dirty': False,
    }
    if not meta_path.is_file():
        res['actions'].append(ACT_NOMETA)
        return res

    try:
        data, newline, trailing = read_meta(meta_path)
    except (json.JSONDecodeError, OSError) as e:
        res['actions'].append(ACT_NOMETA)
        res['warns'].append(f'meta 讀取失敗: {e}')
        return res

    ud = data.setdefault('userData', {})
    dirty = False

    # --- type 檢查 ---
    # .pac 是 auto-atlas importer 沒有 type 欄位；
    # 未分類的圖不屬於四種目標（可能是 TextMeshPro/shader 用圖，刻意設 texture），一律不碰。
    if kind not in (KIND_ATLAS, KIND_OTHER):
        t = ud.get('type')
        res['type'] = t
        if t != 'sprite-frame':
            res['actions'].append(ACT_TYPE)
            if fix_type:
                ud['type'] = 'sprite-frame'
                dirty = True

    # --- 被 atlas 合走的散圖 / 未分類：不碰壓縮設定 ---
    if kind in (KIND_PACKED, KIND_OTHER):
        if dirty and apply:
            write_meta(meta_path, data, newline, trailing)
        res['dirty'] = dirty
        return res

    # --- 壓縮設定 ---
    cs = ud.get('compressSettings')
    if not isinstance(cs, dict):
        ud['compressSettings'] = {'useCompressTexture': True, 'presetId': target_id}
        res['actions'].append(ACT_ADD)
        res['preset'] = target_id
        dirty = True
    else:
        pid = cs.get('presetId')
        res['preset'] = pid
        if pid not in valid_ids:
            cs['presetId'] = target_id
            res['actions'].append(ACT_FIX)
            res['preset'] = target_id
            dirty = True
        else:
            res['actions'].append(ACT_OK)

        # 沒有 useCompressTexture 這個 key 等同「勾選框沒勾」（Cocos 匯入 AutoAtlas 時
        # 常只寫 presetId），一樣不會生效，所以跟明確的 false 同等處理。
        if cs.get('useCompressTexture') is not True:
            missing = 'useCompressTexture' not in cs
            how = '缺少 useCompressTexture 欄位' if missing else '壓縮勾選是關的'
            if force_enable:
                cs['useCompressTexture'] = True
                dirty = True
                res['warns'].append(f'{how}，已依 --force-enable 補上 true')
            else:
                res['warns'].append(f'{how}，presetId 設了也不會生效'
                                    '（要開就加 --force-enable）')

    if dirty and apply:
        write_meta(meta_path, data, newline, trailing)
    res['dirty'] = dirty
    return res


# ---------------------------------------------------------------- 報告

def rel(p: Path, root: Path) -> str:
    try:
        return str(p.relative_to(root)).replace('\\', '/')
    except ValueError:
        return str(p)


def report(results, root: Path, presets: dict, target_id: str, apply: bool):
    order = [KIND_ATLAS, KIND_SPINE, KIND_JPG, KIND_FNT, KIND_PACKED, KIND_OTHER]
    by_kind = {k: [] for k in order}
    for r in results:
        by_kind[r['kind']].append(r)

    print('=' * 72)
    print(f'目標 Preset: {presets.get(target_id, "(不在 builder.json)")}  [{target_id}]')
    print(f'模式: {"實際寫入 (--apply)" if apply else "乾跑 dry-run，不寫檔"}')
    print('=' * 72)

    n_add = n_fix = n_ok = n_type = n_nometa = 0

    for kind in order:
        rs = by_kind[kind]
        if not rs:
            continue
        # 「未分類」不處理，只列清單讓使用者知道有這些圖沒被涵蓋
        if kind == KIND_OTHER:
            print(f'\n【{kind}】{len(rs)} 個'
                  f'（不屬於四種目標，也不在任何 AutoAtlas 範圍內；未做任何檢查與修改）')
            for r in sorted(rs, key=lambda x: str(x['path']))[:OTHER_LIST_LIMIT]:
                print(f'  {rel(r["path"], root)}')
            if len(rs) > OTHER_LIST_LIMIT:
                print(f'  ...另外還有 {len(rs) - OTHER_LIST_LIMIT} 個')
            continue

        # 「被Atlas合走」的散圖只需要看有問題的，正常的摺成一行
        if kind == KIND_PACKED:
            bad = [r for r in rs if r['actions']]
            print(f'\n【{kind}】{len(rs)} 個'
                  f'（{len(rs) - len(bad)} 個 type 正常，不個別設壓縮）')
            if not bad:
                continue
            rs = bad
        else:
            print(f'\n【{kind}】{len(rs)} 個')
        for r in sorted(rs, key=lambda x: str(x['path'])):
            acts = r['actions']
            path = rel(r['path'], root)
            tags = []
            if ACT_NOMETA in acts:
                tags.append('沒有 .meta（Cocos 未 import）')
                n_nometa += 1
            if ACT_ADD in acts:
                tags.append('新增壓縮設定')
                n_add += 1
            if ACT_FIX in acts:
                tags.append('presetId 對應不到 → 已改為目標 preset')
                n_fix += 1
            if ACT_OK in acts:
                name = presets.get(r['preset'], '?')
                tags.append(f'壓縮設定正常 ({name})')
                n_ok += 1
            if ACT_TYPE in acts:
                tags.append(f'type 是 "{r["type"]}" 不是 sprite-frame')
                n_type += 1
            note = r.get('note') or ''
            line = f'  {path}'
            if tags:
                line += '\n      - ' + '\n      - '.join(tags)
            for w in r['warns']:
                line += f'\n      ! {w}'
            if note:
                line += f'\n      {note}'
            print(line)

    print('\n' + '=' * 72)
    print(f'新增壓縮設定 : {n_add}')
    print(f'修正 presetId: {n_fix}')
    print(f'原本就正常   : {n_ok}')
    print(f'type 非 sprite-frame: {n_type}')
    print(f'缺少 .meta   : {n_nometa}')
    changed = n_add + n_fix
    if not apply and changed:
        print(f'\n※ 這是乾跑。確認無誤後加 --apply 才會實際寫入 {changed} 個 meta。')
    print('=' * 72)


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description='設定/修正 Cocos 圖片壓縮設定')
    ap.add_argument('--path', nargs='+', help='要處理的路徑（資料夾或單檔），可多個')
    ap.add_argument('--preset-id', help='目標 preset id；不給則自動找 --preset-prefix 開頭的')
    ap.add_argument('--preset-prefix', default='rd4', help='自動挑 preset 的名稱前綴（預設 rd4）')
    ap.add_argument('--project-root', help='專案根目錄；不給則從 --path 往上找')
    ap.add_argument('--list-presets', action='store_true', help='只列出所有 preset 後結束')
    ap.add_argument('--apply', action='store_true', help='實際寫入 meta（預設只乾跑）')
    ap.add_argument('--fix-type', action='store_true', help='把 type 非 sprite-frame 的改掉')
    ap.add_argument('--force-enable', action='store_true',
                    help='把 useCompressTexture=false 強制改成 true')
    args = ap.parse_args()

    if args.project_root:
        root = Path(args.project_root).resolve()
    elif args.path:
        root = find_project_root(Path(args.path[0]).resolve())
    else:
        root = find_project_root(Path.cwd())

    presets = load_presets(root)

    if args.list_presets:
        print(f'專案: {root}')
        print(f'共 {len(presets)} 個 Compress Preset:')
        for pid, name in presets.items():
            print(f'  - {name}\n      id: {pid}')
        return 0

    if not args.path:
        ap.error('需要 --path（或用 --list-presets）')

    # 決定目標 preset
    if args.preset_id:
        target_id = args.preset_id
        if target_id not in presets:
            print(f'[警告] 指定的 preset id 不在 builder.json: {target_id}', file=sys.stderr)
    else:
        picked = pick_default_preset(presets, args.preset_prefix)
        if not picked:
            print(f'[錯誤] 找不到名稱以 "{args.preset_prefix}" 開頭的 preset。'
                  f'請用 --list-presets 查看後以 --preset-id 指定。', file=sys.stderr)
            return 1
        target_id = picked[0]

    paths = []
    for p in args.path:
        pp = Path(p).resolve()
        if not pp.exists():
            print(f'[錯誤] 路徑不存在: {p}', file=sys.stderr)
            return 1
        paths.append(pp)

    scope = AtlasScope()
    targets = scan(paths, scope)
    if not targets:
        print('掃描結果：目標路徑下沒有任何圖片。')
        return 0

    valid_ids = set(presets.keys())
    results = []
    for img, (kind, note) in targets.items():
        r = process(img, kind, valid_ids, target_id,
                    args.fix_type, args.force_enable, args.apply)
        r['note'] = note
        results.append(r)

    report(results, root, presets, target_id, args.apply)
    return 0


if __name__ == '__main__':
    sys.exit(main())
