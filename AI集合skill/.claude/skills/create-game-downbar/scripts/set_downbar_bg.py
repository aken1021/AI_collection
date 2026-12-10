#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把下 bar 的預設底圖換成單張客製底圖（步驟 5b）。

做兩件事：

1. **關掉 SlotCommon 預設底圖／分隔線的 cc.Sprite**（寫 `_enabled: false` override）：
       SlotUI/SlotUI/DownBar/BG
       SlotUI/SlotUI/DownBar/BG/SharedUI_BackBoard_p01_3
       SlotUI/SlotUI/DownBar/SharedUI_divider1
       SlotUI/SlotUI/DownBar/SharedUI_divider2
       SlotUI/SlotUI/DownBar/SharedUI_BackBoard_p03
       SlotUI/SlotUI/DownBar/SharedUI_divider3
   要改清單用 `--hide <路徑> ...`，整段不做用 `--no-hide`。

2. **Atlas 裡有 `SharedUI_BackBoard.png` 時**，在 `DownBar/BG` 底下掛一個新節點
   （名稱＝圖檔主檔名），內容照抄 BG 的 UITransform ＋ Sprite，
   Sprite 的圖換成那張客製底圖。沒有那張圖就整段跳過。
   圖名可用 `--bg-image` 改。

節點路徑 → localID 是**每次從本專案的 SlotCommon 來源 prefab 現讀**的，
所以 SlotCommon 升版也不會指錯（升版後記得跑 `make_nested_prefab.py --verify`）。

冪等：已經設對的值只回報 `[已是正確值]`，掛過的節點只更新它的圖，不會重複掛。
預設乾跑，加 `--apply` 才寫入。
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import downbar_lib as lib  # noqa: E402

HIDE_DEFAULT = [
    'SlotUI/SlotUI/DownBar/BG',
    'SlotUI/SlotUI/DownBar/BG/SharedUI_BackBoard_p01_3',
    'SlotUI/SlotUI/DownBar/SharedUI_divider1',
    'SlotUI/SlotUI/DownBar/SharedUI_divider2',
    'SlotUI/SlotUI/DownBar/SharedUI_BackBoard_p03',
    'SlotUI/SlotUI/DownBar/SharedUI_divider3',
]
BG_PARENT_PATH = 'SlotUI/SlotUI/DownBar/BG'
BG_IMAGE = 'SharedUI_BackBoard.png'
CLONE_COMPS = ('cc.UITransform', 'cc.Sprite')


def hide_sprites(data, inst, index, paths, log):
    for raw in paths:
        p = lib.normalize_node_path(raw)
        entry = index.get(p)
        if entry is None:
            log.append(f'! 找不到節點：{raw}　→ 來源 prefab 裡沒有這條路徑，跳過')
            continue
        fid = entry['comps'].get('cc.Sprite')
        if not fid:
            log.append(f'! {raw} 上沒有 cc.Sprite，跳過')
            continue
        msg = lib.upsert_override(data, inst, fid, ['_enabled'], False)
        log.append(f'{msg}　@ cc.Sprite {p}')


def mounted_child_named(data, inst, name):
    """已經掛過同名節點就回傳 (MountedChildrenInfo, 節點物件)。"""
    for ref in inst.get('mountedChildren') or []:
        mc = data[ref['__id__']]
        for nref in mc.get('nodes') or []:
            n = data[nref['__id__']]
            if n.get('_name') == name:
                return mc, n
    return None, None


def sprite_frame_ref(uuid_str):
    return {'__uuid__': f'{uuid_str}@{lib.SUB_SPRITE_FRAME}',
            '__expectedType__': 'cc.SpriteFrame'}


def add_bg_node(data, inst, stub_id, outer_id, src_data, index, img: Path, log):
    """在 DownBar/BG 底下掛一個節點，內容照抄 BG，圖換成 img。"""
    meta = img.with_name(img.name + '.meta')
    if not meta.is_file():
        log.append(f'! {img.name} 還沒有 .meta（先跑步驟 1~3 的 setup_downbar.py），跳過掛節點')
        return
    img_uuid = lib.load_json(meta)['uuid']
    name = img.stem

    parent = index.get(lib.normalize_node_path(BG_PARENT_PATH))
    if parent is None:
        log.append(f'! 來源 prefab 找不到 {BG_PARENT_PATH}，跳過掛節點')
        return

    # 已經掛過 → 只更新圖
    mc, node = mounted_child_named(data, inst, name)
    if node is not None:
        for ref in node.get('_components') or []:
            comp = data[ref['__id__']]
            if comp.get('__type__') != 'cc.Sprite':
                continue
            want = sprite_frame_ref(img_uuid)
            if comp.get('_spriteFrame') == want:
                log.append(f'[已是正確值] 掛在 BG 底下的 {name}，圖已是 {img.name}')
            else:
                comp['_spriteFrame'] = want
                log.append(f'[更新] 掛在 BG 底下的 {name} 的圖 -> {img.name}')
        return

    # 照抄 BG 的節點與元件
    bg_node = src_data[parent['node_id']]
    node_obj = {
        '__type__': 'cc.Node',
        '_name': name,
        '_objFlags': 0,
        '__editorExtras__': {'mountedRoot': {'__id__': stub_id}},
        '_parent': {'__id__': stub_id},
        '_children': [],
        '_active': True,
        '_components': [],
        '_prefab': None,
        '_lpos': {'__type__': 'cc.Vec3', 'x': 0, 'y': 0, 'z': 0},
        '_lrot': {'__type__': 'cc.Quat', 'x': 0, 'y': 0, 'z': 0, 'w': 1},
        '_lscale': {'__type__': 'cc.Vec3', 'x': 1, 'y': 1, 'z': 1},
        '_mobility': 0,
        '_layer': bg_node.get('_layer', 33554432),
        '_euler': {'__type__': 'cc.Vec3', 'x': 0, 'y': 0, 'z': 0},
        '_id': '',
    }
    data.append(node_obj)
    node_id = len(data) - 1

    detail = []
    for ctype in CLONE_COMPS:
        cid = parent['comp_ids'].get(ctype)
        if cid is None:
            log.append(f'! BG 上沒有 {ctype}，不複製')
            continue
        comp = json.loads(json.dumps(src_data[cid]))  # deep copy
        comp['node'] = {'__id__': node_id}
        if ctype == 'cc.Sprite':
            comp['_spriteFrame'] = sprite_frame_ref(img_uuid)
            comp['_enabled'] = True
            detail.append(f'_type={comp.get("_type")}（1=SLICED）')
        if ctype == 'cc.UITransform':
            cs = comp.get('_contentSize', {})
            detail.append(f'{cs.get("width")}x{cs.get("height")}')
        data.append({'__type__': 'cc.CompPrefabInfo', 'fileId': lib.new_file_id()})
        comp['__prefab'] = {'__id__': len(data) - 1}
        data.append(comp)
        node_obj['_components'].append({'__id__': len(data) - 1})

    data.append({
        '__type__': 'cc.PrefabInfo',
        'root': {'__id__': outer_id},
        'asset': {'__id__': 0},
        'fileId': lib.new_file_id(),
        'instance': None,
        'targetOverrides': None,
        'nestedPrefabInstanceRoots': None,
    })
    node_obj['_prefab'] = {'__id__': len(data) - 1}

    data.append({'__type__': 'cc.TargetInfo', 'localID': [parent['node_file_id']]})
    ti_id = len(data) - 1
    data.append({
        '__type__': 'cc.MountedChildrenInfo',
        'targetInfo': {'__id__': ti_id},
        'nodes': [{'__id__': node_id}],
    })
    inst.setdefault('mountedChildren', []).append({'__id__': len(data) - 1})

    log.append(f'[新增] 在 {BG_PARENT_PATH} 底下掛節點 {name}'
               f'（照抄 BG 的 {"、".join(CLONE_COMPS)}，{"，".join(detail)}）')
    log.append(f'        圖 = {img.name}（{img_uuid}@{lib.SUB_SPRITE_FRAME}）')


def main():
    ap = argparse.ArgumentParser(description='關掉預設底圖並掛上客製底圖（步驟 5b）')
    ap.add_argument('--prefab', help='預設 <bundle>/Prefab/SlotUI.prefab')
    ap.add_argument('--atlas', help='預設 <bundle>/Atlas')
    ap.add_argument('--hide', nargs='*', default=HIDE_DEFAULT,
                    help='要關掉 cc.Sprite 的節點路徑（預設五個）')
    ap.add_argument('--no-hide', action='store_true', help='不做第 1 件事')
    ap.add_argument('--bg-image', default=BG_IMAGE, help=f'客製底圖檔名（預設 {BG_IMAGE}）')
    ap.add_argument('--no-bg-node', action='store_true', help='不做第 2 件事')
    ap.add_argument('--project-root')
    ap.add_argument('--apply', action='store_true', help='實際寫入。不加就是乾跑')
    args = ap.parse_args()

    root = Path(args.project_root).resolve() if args.project_root \
        else lib.find_project_root(Path.cwd().resolve())
    bundle = lib.bundle_dir(root)
    prefab = Path(args.prefab).resolve() if args.prefab else bundle / 'Prefab' / 'SlotUI.prefab'
    atlas = Path(args.atlas).resolve() if args.atlas else bundle / 'Atlas'
    if not prefab.is_file():
        raise SystemExit(f'prefab 不存在：{prefab}（先跑步驟 5 的 make_nested_prefab.py）')

    src_data, index = lib.source_tree_index(root)
    data = lib.load_json(prefab)
    inst_id, stub_id, outer_id = lib.find_prefab_instance(data)
    inst = data[inst_id]

    print(f'prefab：{prefab}')
    print(f'Atlas ：{atlas}')
    print(f'來源  ：{lib.SRC_PREFAB_REL}（{len(index)} 個節點）')

    log = []
    if args.no_hide:
        log.append('（--no-hide）不關預設底圖')
    else:
        hide_sprites(data, inst, index, args.hide, log)

    if args.no_bg_node:
        log.append('（--no-bg-node）不掛客製底圖節點')
    else:
        # 大小寫不同也算找到（美術偶爾會給 SharedUI_Backboard.png；
        # Windows 檔案系統本身不分大小寫，這裡順便把「磁碟上的真名」抓出來，
        # 節點名與報告才不會印出實際不存在的檔名）
        img = atlas / args.bg_image
        if atlas.is_dir():
            hit = [p for p in sorted(atlas.iterdir())
                   if p.is_file() and p.name.lower() == args.bg_image.lower()]
            if hit:
                if hit[0].name != args.bg_image:
                    log.append(f'（檔名大小寫跟 {args.bg_image} 不同，仍視為同一張：{hit[0].name}）')
                img = hit[0]
        if img.is_file():
            add_bg_node(data, inst, stub_id, outer_id, src_data, index, img, log)
        else:
            log.append(f'Atlas 裡沒有 {args.bg_image} → 不掛客製底圖節點（正常，這張圖是選配）')

    print()
    print('== 動作 ==' if args.apply else '== 動作（乾跑，未寫入）==')
    for m in log:
        print('  ' + m)

    if args.apply:
        out = lib.dump_json(data)
        json.loads(out)  # 驗證合法
        prefab.write_text(out, encoding='utf-8')
        print(f'\n已寫入 {prefab}')
        print('建議接著跑 make_nested_prefab.py --verify 確認 override 都指得到。')
    else:
        print('\n（乾跑）確認以上沒問題後，加 --apply 實際執行。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
