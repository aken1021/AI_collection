# -*- coding: utf-8 -*-
"""產生「場景用 AudioClipList」的暫時 prefab，給 MCP 實例化成普通節點。

為什麼要繞這一圈：
  `AudioClipContainer.listAudioSetting` 是自訂類別（CommonAudioSetting）的陣列，
  Cocos MCP 的 component_set_component_property 設不了
  （整個陣列 -> "asset value must be a string UUID"；
    單一元素 listAudio.0 -> "Property not found"）。
  但 MCP 的 node_create_node 可以從 prefab 實例化，而且 `unlinkPrefab: true`
  會把它變成一顆**普通節點**（不是 prefab 實例）——結構就跟 BrawlRooster 一樣。

所以流程是：腳本寫 prefab（檔案操作）→ MCP 實例化 + 解除連結（場景操作）
→ MCP 刪掉暫時 prefab 資產。場景始終只經由 MCP 異動。

用法：
    python build_scene_clip_list.py            # 乾跑，列出會放哪幾筆
    python build_scene_clip_list.py --apply    # 寫出暫時 prefab，並印出 MCP 步驟
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_lib as L  # noqa: E402
from update_clip_list import entry_obj, new_file_id, CONTAINER_TS  # noqa: E402

#: 暫時 prefab 的位置（實例化完就刪）
TMP_REL = 'assets/Game/Prefab/_SceneAudioClipList.prefab'
NODE_NAME = 'AudioClipList'


def scene_clips(root: Path, man: dict, bundle: str):
    """要掛在場景上的 clip＝不在 bundle 裡的那些（import_audio.py --bgm scene 搬出去的）。"""
    out = []
    for c in man['clips']:
        if not c.get('has_file') or not c.get('asset'):
            continue
        in_bundle = ('/%s/' % bundle) in c['asset'] or \
            c['asset'].startswith('assets/%s/' % bundle)
        if not in_bundle:
            out.append(c)
    return out


def build_prefab(root: Path, clips) -> list:
    """一顆節點 + AudioClipContainer + n 筆 CommonAudioSetting。

    刻意不加 cc.UITransform —— BrawlRooster 那顆 AudioClipList 節點也只有這個元件。
    """
    type_id = L.script_type_id(root, CONTAINER_TS)
    data = [
        {'__type__': 'cc.Prefab', '_name': NODE_NAME, '_objFlags': 0,
         '__editorExtras__': {}, '_native': '', 'data': {'__id__': 1},
         'optimizationPolicy': 0, 'persistent': False},
        {'__type__': 'cc.Node', '_name': NODE_NAME, '_objFlags': 0,
         '__editorExtras__': {}, '_parent': None, '_children': [], '_active': True,
         '_components': [{'__id__': 2}], '_prefab': {'__id__': 4},
         '_lpos': {'__type__': 'cc.Vec3', 'x': 0, 'y': 0, 'z': 0},
         '_lrot': {'__type__': 'cc.Quat', 'x': 0, 'y': 0, 'z': 0, 'w': 1},
         '_lscale': {'__type__': 'cc.Vec3', 'x': 1, 'y': 1, 'z': 1},
         '_mobility': 0, '_layer': 33554432,
         '_euler': {'__type__': 'cc.Vec3', 'x': 0, 'y': 0, 'z': 0}, '_id': ''},
        {'__type__': type_id, '_name': '', '_objFlags': 0, '__editorExtras__': {},
         'node': {'__id__': 1}, '_enabled': True, '__prefab': {'__id__': 3},
         'listAudioSetting': [], 'listAudio': [], '_id': ''},
        {'__type__': 'cc.CompPrefabInfo', 'fileId': new_file_id()},
        {'__type__': 'cc.PrefabInfo', 'root': {'__id__': 1}, 'asset': {'__id__': 0},
         'fileId': new_file_id(), 'instance': None, 'targetOverrides': None},
    ]
    ids = []
    for c in clips:
        data.append(entry_obj(c['uuid'], c['key']))
        ids.append({'__id__': len(data) - 1})
    data[2]['listAudioSetting'] = ids
    return data


def main():
    L.utf8_stdout()
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=None)
    ap.add_argument('--bundle', default=L.DEFAULT_BUNDLE)
    ap.add_argument('--out', default=None, help='暫時 prefab 路徑（預設 %s）' % TMP_REL)
    ap.add_argument('--apply', action='store_true')
    args = ap.parse_args()

    root = Path(args.root) if args.root else L.find_project_root(Path.cwd())
    man = L.load_manifest(root)
    clips = scene_clips(root, man, args.bundle)
    out = Path(args.out) if args.out else root / TMP_REL
    rel = out.relative_to(root).as_posix()

    print('# 場景用 AudioClipList')
    print('')
    if not clips:
        print('沒有 bundle 外的音檔，場景上不需要放 clip')
        print('（要把 BGM 搬到場景請跑 import_audio.py --bgm scene --apply）。')
        return 0
    no_uuid = [c['key'] for c in clips if not c.get('uuid')]
    if no_uuid:
        raise SystemExit('[build_scene_clip_list] 這些 clip 還沒有 uuid，'
                         '請先跑 import_audio.py --apply：' + '、'.join(no_uuid))

    print('- 暫時 prefab：%s' % rel)
    print('- clip %d 筆（clipName -> 音檔）：' % len(clips))
    for c in clips:
        print('  - `%s` -> %s' % (c['key'], Path(c['asset']).name))
    print('')

    if not args.apply:
        print('[乾跑] 加 --apply 才會寫出暫時 prefab')
        return 0

    data = build_prefab(root, clips)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(L.dump_json(data), encoding='utf-8')
    if not Path(str(out) + '.meta').is_file():
        L.write_meta(out, L.prefab_meta(node_name=NODE_NAME))
    print('[apply] 已寫出 %s（%d 物件）' % (rel, len(data)))
    print('')
    print('接著用 Cocos MCP 做這 5 步（場景異動只能走 MCP）：')
    print('')
    print('1. project_refresh_assets                      讓編輯器認得這顆 prefab')
    print('2. node_find_node_by_name "AudioClipList"      找到舊的空節點（有的話）')
    print('3. node_delete_node <舊節點 uuid>')
    print('4. node_create_node {')
    print('     "name": "%s",' % NODE_NAME)
    print('     "parentUuid": "<SoundManager 節點 uuid>",')
    print('     "assetPath": "db://%s",' % rel)
    print('     "unlinkPrefab": true      ← 關鍵：實例化後解除連結，變成普通節點')
    print('   }')
    print('5. scene_save_scene，然後 project_delete_asset "db://%s"' % rel)
    print('')
    print('最後跑 check_audio.py 確認場景真的引用到那些音檔。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
