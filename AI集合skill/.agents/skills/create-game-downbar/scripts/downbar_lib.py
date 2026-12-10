#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""create-game-downbar 各腳本共用的小工具。

重點只有兩件事：
  1. `image_meta()` —— 自己產生完整的圖片 `.meta`（含 subMetas），
     這樣就不必先開 Cocos 匯入才能跑後面的步驟。
     Cocos 的 subMeta id 是固定常數（texture = 6c48a、spriteFrame = f9941），
     所以 spriteFrame 的 uuid（`<uuid>@f9941`）在匯入前就算得出來。
     trim / vertices 一律寫「不裁切」的值 —— Cocos 首次匯入會自己重算
     （meta 標成 imported=false 就會觸發），我們只要 uuid 與 subMeta id 對就好。
  2. `collect_file_ids()` —— 蒐集 prefab 內的 fileId，
     用來驗證巢狀 prefab 的 override 是否還對得上 SlotCommon 的當前版本。
"""

import json
import struct
import uuid
from pathlib import Path

# Cocos 3.8 的圖片 sub-asset id：兩個都是固定常數，不隨檔案內容變。
SUB_TEXTURE = '6c48a'
SUB_SPRITE_FRAME = 'f9941'

SRC_PREFAB_REL = 'assets/SlotCommon/Components/SlotDownBar/Prefab/SlotUI.prefab'
SRC_TEXTURE_REL = 'assets/SlotCommon/Components/SlotDownBar/Texture'
BUNDLE_NAME = 'GameDownBar'

IMAGE_EXT = {'.png', '.jpg', '.jpeg'}


# --------------------------------------------------------------------------- #
# 檔案 / 專案
# --------------------------------------------------------------------------- #
def find_project_root(start: Path) -> Path:
    for p in [start] + list(start.parents):
        if (p / 'assets').is_dir() and (p / 'package.json').is_file():
            return p
    raise SystemExit(f'找不到 Cocos 專案根（往上找不到同時有 assets/ 與 package.json）：{start}')


def load_json(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def dump_json(data) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False) + '\n'


def new_uuid() -> str:
    return str(uuid.uuid4())


def bundle_dir(root: Path):
    """有 assets/Bundle 就放它底下，沒有就放 assets 底下。"""
    base = root / 'assets' / 'Bundle'
    if not base.is_dir():
        base = root / 'assets'
    return base / BUNDLE_NAME


# --------------------------------------------------------------------------- #
# PNG / JPEG 尺寸（純標準庫，不需要 Pillow）
# --------------------------------------------------------------------------- #
def image_size(path: Path):
    """回傳 (width, height, has_alpha)。讀不出來就回 (0, 0, True)。"""
    data = path.read_bytes()[:4096]
    if data[:8] == b'\x89PNG\r\n\x1a\n' and data[12:16] == b'IHDR':
        w, h = struct.unpack_from('>II', data, 16)
        color_type = data[25]
        # 4 = 灰階+alpha、6 = RGBA、3 = 調色盤（可能有 tRNS）
        has_alpha = color_type in (4, 6) or (color_type == 3 and b'tRNS' in data)
        return w, h, has_alpha
    if data[:2] == b'\xff\xd8':  # JPEG：掃 SOFn 段
        i = 2
        while i + 9 < len(data):
            if data[i] != 0xFF:
                i += 1
                continue
            marker = data[i + 1]
            seg = struct.unpack_from('>H', data, i + 2)[0]
            if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                h, w = struct.unpack_from('>HH', data, i + 5)
                return w, h, False
            i += 2 + seg
    return 0, 0, True


# --------------------------------------------------------------------------- #
# 圖片 .meta
# --------------------------------------------------------------------------- #
def image_meta(img: Path, uuid_str=None):
    """產生 type=sprite-frame 的完整圖片 .meta。

    刻意不寫 userData.compressSettings —— 壓縮交給 set-texture-compress skill。
    imported 一律 false，讓 Cocos 開啟專案時重新匯入並重算 trim / vertices。
    """
    u = uuid_str or new_uuid()
    stem = img.stem
    w, h, has_alpha = image_size(img)
    tex_uuid = f'{u}@{SUB_TEXTURE}'

    return {
        'ver': '1.0.27',
        'importer': 'image',
        'imported': False,
        'uuid': u,
        'files': [],
        'subMetas': {
            SUB_TEXTURE: {
                'importer': 'texture',
                'uuid': tex_uuid,
                'displayName': stem,
                'id': SUB_TEXTURE,
                'name': 'texture',
                'userData': {
                    'wrapModeS': 'clamp-to-edge',
                    'wrapModeT': 'clamp-to-edge',
                    'imageUuidOrDatabaseUri': u,
                    'isUuid': True,
                    'visible': False,
                    'minfilter': 'linear',
                    'magfilter': 'linear',
                    'mipfilter': 'none',
                    'anisotropy': 0,
                },
                'ver': '1.0.22',
                'imported': False,
                'files': [],
                'subMetas': {},
            },
            SUB_SPRITE_FRAME: {
                'importer': 'sprite-frame',
                'uuid': f'{u}@{SUB_SPRITE_FRAME}',
                'displayName': stem,
                'id': SUB_SPRITE_FRAME,
                'name': 'spriteFrame',
                'userData': _sprite_frame_user_data(w, h, tex_uuid),
                'ver': '1.0.12',
                'imported': False,
                'files': [],
                'subMetas': {},
            },
        },
        'userData': {
            'type': 'sprite-frame',
            'fixAlphaTransparencyArtifacts': False,
            'hasAlpha': has_alpha,
            'redirect': tex_uuid,
        },
    }


def _sprite_frame_user_data(w: int, h: int, tex_uuid: str):
    """不裁切（trimX/trimY = 0）的 spriteFrame 幾何資料。
    Cocos 匯入時會依實際 alpha 重算，這裡只求格式合法、數值自洽。"""
    hw, hh = w / 2, h / 2
    return {
        'trimThreshold': 1,
        'rotated': False,
        'offsetX': 0,
        'offsetY': 0,
        'trimX': 0,
        'trimY': 0,
        'width': w,
        'height': h,
        'rawWidth': w,
        'rawHeight': h,
        'borderTop': 0,
        'borderBottom': 0,
        'borderLeft': 0,
        'borderRight': 0,
        'packable': True,
        'pixelsToUnit': 100,
        'pivotX': 0.5,
        'pivotY': 0.5,
        'meshType': 0,
        'vertices': {
            'rawPosition': [-hw, -hh, 0, hw, -hh, 0, -hw, hh, 0, hw, hh, 0],
            'indexes': [0, 1, 2, 2, 1, 3],
            'uv': [0, h, w, h, 0, 0, w, 0],
            'nuv': [0, 1, 1, 1, 0, 0, 1, 0],
            'minPos': [-hw, -hh, 0],
            'maxPos': [hw, hh, 0],
        },
        'isUuid': True,
        'imageUuidOrDatabaseUri': tex_uuid,
        'atlasUuid': '',
        'trimType': 'auto',
    }


def dir_meta(is_bundle=False):
    return {
        'ver': '1.2.0',
        'importer': 'directory',
        'imported': True,
        'uuid': new_uuid(),
        'files': [],
        'subMetas': {},
        'userData': {'isBundle': True} if is_bundle else {},
    }


def spine_atlas_meta(uuid_str=None):
    """spine 的 .atlas 檔用萬用匯入器（importer = '*'）。"""
    return {
        'ver': '1.0.0',
        'importer': '*',
        'imported': False,
        'uuid': uuid_str or new_uuid(),
        'files': [],
        'subMetas': {},
        'userData': {},
    }


def spine_skel_meta(atlas_uuid: str, uuid_str=None):
    """spine 骨架的 .meta。userData.atlasUuid 就是編輯器裡那個 Atlas 欄位 ——
    我們直接寫進去，省掉「到編輯器手動把 Atlas 指到 .atlas」那一步。"""
    return {
        'ver': '1.2.7',
        'importer': 'spine-data',
        'imported': False,
        'uuid': uuid_str or new_uuid(),
        'files': [],
        'subMetas': {},
        'userData': {'atlasUuid': atlas_uuid},
    }


def prefab_meta(uuid_str=None):
    return {
        'ver': '1.1.50',
        'importer': 'prefab',
        'imported': True,
        'uuid': uuid_str or new_uuid(),
        'files': ['.json'],
        'subMetas': {},
        'userData': {'syncNodeName': 'SlotUI'},
    }


# --------------------------------------------------------------------------- #
# prefab fileId 索引（給 override 驗證用）
# --------------------------------------------------------------------------- #
def collect_file_ids(paths):
    """蒐集一批 .prefab 裡所有 cc.PrefabInfo / cc.CompPrefabInfo 的 fileId。"""
    ids = set()
    for p in paths:
        try:
            data = load_json(p)
        except Exception:  # noqa: BLE001
            continue
        if not isinstance(data, list):
            continue
        for o in data:
            if isinstance(o, dict) and o.get('fileId'):
                ids.add(o['fileId'])
    return ids


def prefab_uuid_index(root: Path):
    """uuid -> .prefab 路徑。用來從 uuid 參照追出相依的 prefab。"""
    index = {}
    for meta in (root / 'assets').rglob('*.prefab.meta'):
        try:
            index[load_json(meta)['uuid']] = meta.with_name(meta.name[:-len('.meta')])
        except Exception:  # noqa: BLE001
            continue
    return index


def _uuid_refs(obj, out):
    if isinstance(obj, dict):
        u = obj.get('__uuid__')
        if isinstance(u, str):
            out.add(u.split('@')[0])
        for v in obj.values():
            _uuid_refs(v, out)
    elif isinstance(obj, list):
        for v in obj:
            _uuid_refs(v, out)


def source_file_ids(root: Path, src_rel=SRC_PREFAB_REL):
    """來源 prefab 及其相依 prefab（遞迴）裡所有 fileId。

    巢狀實例的 override 只會指到這個集合裡的 id。SlotCommon 升版時 fileId 會變，
    所以這是判斷「override 是否還有效」的依據。
    """
    index = prefab_uuid_index(root)
    start = root / src_rel
    seen_files, queue, ids = set(), [start], set()
    while queue:
        p = queue.pop()
        if p in seen_files or not p.is_file():
            continue
        seen_files.add(p)
        try:
            data = load_json(p)
        except Exception:  # noqa: BLE001
            continue
        for o in data if isinstance(data, list) else []:
            if isinstance(o, dict) and o.get('fileId'):
                ids.add(o['fileId'])
        refs = set()
        _uuid_refs(data, refs)
        for u in refs:
            if u in index:
                queue.append(index[u])
    return ids, len(seen_files)


def used_local_ids(prefab_data):
    """一顆 prefab 裡所有 cc.TargetInfo.localID（= override 指向的目標）。"""
    ids = set()
    for o in prefab_data:
        if isinstance(o, dict) and o.get('__type__') == 'cc.TargetInfo':
            ids.update(x for x in (o.get('localID') or []) if isinstance(x, str))
    return ids


def find_source_uuid(root: Path, src_rel=SRC_PREFAB_REL):
    return load_json(root / (src_rel + '.meta'))['uuid']


# --------------------------------------------------------------------------- #
# 來源 prefab 的節點樹索引（路徑 -> fileId）
# --------------------------------------------------------------------------- #
def source_tree_index(root: Path, src_rel=SRC_PREFAB_REL):
    """回傳 (來源 prefab 的物件陣列, {節點路徑: 資訊})。

    資訊 = {'node_id', 'node_file_id', 'comps': {元件型別: fileId},
            'comp_ids': {元件型別: 物件 index}}
    路徑從來源 prefab 的根節點名開始，例如 'SlotUI/DownBar/BG'。
    巢狀實例的 override 用的 localID 就是這裡的 fileId ——
    **每次從本專案的來源 prefab 現讀**，所以 SlotCommon 升版也不會指錯。
    """
    data = load_json(root / src_rel)
    index = {}

    def walk(i, path):
        n = data[i]
        pf = n.get('_prefab')
        entry = {
            'node_id': i,
            'node_file_id': data[pf['__id__']].get('fileId') if isinstance(pf, dict) else None,
            'comps': {},
            'comp_ids': {},
        }
        for ref in n.get('_components') or []:
            o = data[ref['__id__']]
            cp = o.get('__prefab')
            t = o.get('__type__')
            entry['comps'][t] = data[cp['__id__']].get('fileId') if isinstance(cp, dict) else None
            entry['comp_ids'][t] = ref['__id__']
        index[path] = entry
        for ref in n.get('_children') or []:
            k = ref['__id__']
            walk(k, f'{path}/{data[k].get("_name")}')

    root_id = data[0]['data']['__id__']
    walk(root_id, str(data[root_id].get('_name')))
    return data, index


def normalize_node_path(path: str, src_root_name='SlotUI'):
    """把使用者慣用的 'SlotUI/SlotUI/DownBar/BG'（含外層節點）
    轉成來源 prefab 內的 'SlotUI/DownBar/BG'。"""
    p = path.strip().strip('/')
    dup = f'{src_root_name}/{src_root_name}/'
    if p.startswith(dup):
        p = p[len(src_root_name) + 1:]
    return p


# --------------------------------------------------------------------------- #
# 巢狀 prefab 的 override 寫入
# --------------------------------------------------------------------------- #
def find_prefab_instance(data):
    """回傳 (PrefabInstance 的 index, 實例 stub 節點 index, 外層根節點 index)。"""
    inst_ids = [i for i, o in enumerate(data)
                if isinstance(o, dict) and o.get('__type__') == 'cc.PrefabInstance']
    if len(inst_ids) != 1:
        raise SystemExit(f'預期 1 個 cc.PrefabInstance，實際 {len(inst_ids)} 個 —— '
                         '這顆 prefab 不是單純的巢狀實例，請人工處理')
    inst_id = inst_ids[0]
    stub_id = None
    for i, o in enumerate(data):
        if not isinstance(o, dict) or o.get('__type__') != 'cc.Node':
            continue
        pf = o.get('_prefab')
        if not isinstance(pf, dict):
            continue
        info = data[pf['__id__']]
        if isinstance(info.get('instance'), dict) and info['instance'].get('__id__') == inst_id:
            stub_id = i
            break
    outer = data[inst_id].get('prefabRootNode', {}).get('__id__')
    if stub_id is None or outer is None:
        raise SystemExit('找不到實例 stub 節點或外層根節點，prefab 結構不符預期')
    return inst_id, stub_id, outer


def _target_info_id(data, inst, local_id):
    """找（或建）指向 local_id 的 cc.TargetInfo，沿用既有的那顆。"""
    for ref in inst.get('propertyOverrides') or []:
        o = data[ref['__id__']]
        if o.get('__type__') != 'CCPropertyOverrideInfo':
            continue
        ti = o.get('targetInfo')
        if isinstance(ti, dict) and data[ti['__id__']].get('localID') == [local_id]:
            return ti['__id__'], False
    data.append({'__type__': 'cc.TargetInfo', 'localID': [local_id]})
    return len(data) - 1, True


def upsert_override(data, inst, local_id, prop_path, value):
    """在巢狀實例上寫入（或更新）一筆 propertyOverride。冪等。
    回傳說明字串。"""
    for ref in inst.setdefault('propertyOverrides', []):
        o = data[ref['__id__']]
        if o.get('__type__') != 'CCPropertyOverrideInfo':
            continue
        if o.get('propertyPath') != list(prop_path):
            continue
        ti = o.get('targetInfo')
        if not (isinstance(ti, dict) and data[ti['__id__']].get('localID') == [local_id]):
            continue
        if o.get('value') == value:
            return f'[已是正確值] {".".join(prop_path)} = {value!r}'
        old = o.get('value')
        o['value'] = value
        return f'[更新] {".".join(prop_path)}：{old!r} -> {value!r}'

    ti_id, created = _target_info_id(data, inst, local_id)
    data.append({
        '__type__': 'CCPropertyOverrideInfo',
        'targetInfo': {'__id__': ti_id},
        'propertyPath': list(prop_path),
        'value': value,
    })
    inst['propertyOverrides'].append({'__id__': len(data) - 1})
    tag = '（新建 TargetInfo）' if created else ''
    return f'[新增] {".".join(prop_path)} = {value!r}{tag}'


def new_file_id():
    """Cocos 的資產內部 id：22 字元 base64（含 + 與 /）。"""
    import base64
    import uuid as _uuid
    return base64.b64encode(_uuid.uuid4().bytes).decode('ascii')[:22]
