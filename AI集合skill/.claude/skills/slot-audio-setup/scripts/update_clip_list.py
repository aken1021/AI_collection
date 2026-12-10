# -*- coding: utf-8 -*-
"""更新（或建立）<bundle>/Prefab/AudioClipList.prefab 的 clip 清單。

這顆 prefab 掛的是 CommonModule 的 AudioClipContainer：
`listAudioSetting` 是一串 `CommonAudioSetting { audioClip, clipName }`，
start() 時把 clipName -> AudioClip 餵給 SoundManager，
所以 **clipName 才是程式呼叫用的 key**，跟音檔檔名無關。

一顆 prefab 上可能掛兩個 AudioClipContainer：一個放遊戲專屬音、
一個放共用音（UI / 報獎 / JP）。這支只動「遊戲專屬」那一個，
共用那個完全不碰（判斷方式見 pick_component）。

⚠️ 跑之前先關掉 Cocos Editor 裡這顆 prefab 的分頁，否則編輯器存檔會蓋掉結果。

用法：
    python update_clip_list.py
    python update_clip_list.py --apply
    python update_clip_list.py --apply --component 0   # 手動指定要改哪個元件
"""
from __future__ import annotations

import argparse
import base64
import sys
import uuid as _uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_lib as L  # noqa: E402

ENTRY_TYPE = 'CommonAudioSetting'
CONTAINER_TS = 'assets/CommonModule/Script/Audio/AudioClipContainer.ts'

#: 這些 key 只會出現在「共用音」那個元件裡，用來認出它
COMMON_MARKERS = {'wheel_stop', 'win_count_end', 'win_count_loop', 'open_info',
                  'prewin', 'skipprize', 'close_ui', 'SLOT_setting', 'SLOT_spin',
                  'trigger_alarm1', 'YOUWIN', 'MEGAWIN', 'BIGWIN'}


def new_file_id() -> str:
    return base64.b64encode(_uuid.uuid4().bytes).decode('ascii')[:22]


def entry_obj(uuid_str, clip_name) -> dict:
    return {
        '__type__': ENTRY_TYPE,
        'audioClip': {'__uuid__': uuid_str, '__expectedType__': 'cc.AudioClip'},
        'clipName': clip_name,
    }


def containers(data):
    return [i for i, o in enumerate(data)
            if isinstance(o, dict) and 'listAudioSetting' in o]


def entry_names(data, comp_idx):
    out = []
    for ref in data[comp_idx].get('listAudioSetting', []):
        o = data[ref['__id__']] if isinstance(ref, dict) else None
        if isinstance(o, dict) and 'clipName' in o:
            out.append(o['clipName'])
    return out


def pick_component(data, comps, keys, aliases=()):
    """回傳 (要改的 index, 說明)。認不出來就回 (None, 原因)。

    alias 用的就是共用 key 的名字（wheel_stop…），那是我們自己刻意放的，
    不能拿來當「這是共用音元件」的證據。
    """
    if not comps:
        return None, '這顆 prefab 上沒有 AudioClipContainer'
    if len(comps) == 1:
        return comps[0], '只有一個 AudioClipContainer'
    markers = COMMON_MARKERS - set(aliases)
    scored = []
    for i in comps:
        names = set(entry_names(data, i))
        scored.append((i, len(names & markers), len(names & set(keys)), len(names)))
    # 共用標記最少、且與 manifest 重疊最多的那個 = 遊戲專屬
    scored.sort(key=lambda t: (t[1], -t[2]))
    best = scored[0]
    if best[1] > 0 and all(s[1] > 0 for s in scored):
        return None, ('分不出哪個是遊戲專屬（每個元件都含共用音標記）：%s'
                      % ['id=%d 共用%d 命中%d 共%d' % s for s in scored])
    return best[0], ('挑 id=%d（共用標記 %d、與 manifest 命中 %d、原有 %d 筆）' % best)


def rebuild(data, comp_idx, new_entries):
    """把 prefab 陣列重建：保留非 entry 物件、重編 __id__、entry 全部重寫到尾端。"""
    keep = [i for i, o in enumerate(data)
            if not (isinstance(o, dict) and o.get('__type__') == ENTRY_TYPE)]
    remap = {old: new for new, old in enumerate(keep)}
    out = [data[i] for i in keep]

    def walk(node):
        if isinstance(node, dict):
            if set(node.keys()) == {'__id__'}:
                return {'__id__': remap[node['__id__']]} if node['__id__'] in remap else None
            return {k: walk(v) for k, v in node.items()}
        if isinstance(node, list):
            return [w for w in (walk(v) for v in node) if w is not None]
        return node

    out = [walk(o) for o in out]

    # 其他 container 的 entry 也要重建（它們的舊 entry 被移掉了）
    old_lists = {}
    for i in containers(data):
        old_lists[remap[i]] = [data[r['__id__']] for r in data[i].get('listAudioSetting', [])
                               if isinstance(r, dict) and r['__id__'] < len(data)]
    target = remap[comp_idx]
    old_lists[target] = new_entries

    for cidx, entries in old_lists.items():
        ids = []
        for e in entries:
            out.append(e)
            ids.append({'__id__': len(out) - 1})
        out[cidx]['listAudioSetting'] = ids
        out[cidx].setdefault('listAudio', [])
    return out


def fresh_prefab(root: Path, node_name='AudioClipList'):
    type_id = L.script_type_id(root, CONTAINER_TS)
    return [
        {'__type__': 'cc.Prefab', '_name': node_name, '_objFlags': 0,
         '__editorExtras__': {}, '_native': '', 'data': {'__id__': 1},
         'optimizationPolicy': 0, 'persistent': False},
        {'__type__': 'cc.Node', '_name': node_name, '_objFlags': 0,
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


def main():
    L.utf8_stdout()
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=None)
    ap.add_argument('--bundle', default=L.DEFAULT_BUNDLE)
    ap.add_argument('--component', type=int, default=None, help='指定要改的元件 __id__')
    ap.add_argument('--no-asset-aliases', action='store_true',
                    help='不要額外掛「音檔資產名」那組 clipName')
    ap.add_argument('--allow-remove', action='store_true',
                    help='確認要移除那些程式／場景還在用的 clipName（預設擋下）')
    ap.add_argument('--apply', action='store_true')
    args = ap.parse_args()

    root = Path(args.root) if args.root else L.find_project_root(Path.cwd())
    man = L.load_manifest(root)
    clips = [c for c in man['clips'] if c['has_file']]
    no_uuid = [c['key'] for c in clips if not c.get('uuid')]
    if no_uuid:
        raise SystemExit('[update_clip_list] 這些 clip 還沒有 uuid，請先跑 import_audio.py --apply：\n  '
                         + '、'.join(no_uuid[:10]))
    # 音樂放 Game/game/Sound 的話不在 bundle 裡，這顆 prefab 不該帶它們
    in_bundle = [c for c in clips
                 if '/%s/' % args.bundle in (c.get('asset') or '') or
                 (c.get('asset') or '').startswith('assets/%s/' % args.bundle)]
    if not in_bundle:
        in_bundle = clips

    prefab = L.bundle_dir(root, args.bundle) / 'Prefab' / 'AudioClipList.prefab'
    created = not prefab.is_file()
    data = fresh_prefab(root) if created else L.load_json(prefab)

    comps = containers(data)
    comp_idx = args.component if args.component is not None else None
    if comp_idx is None:
        comp_idx, why = pick_component(data, comps, [c['key'] for c in in_bundle],
                                       L.load_aliases(root))
        if comp_idx is None:
            raise SystemExit('[update_clip_list] %s\n用 --component <id> 指定。' % why)
    else:
        why = '指定 id=%d' % comp_idx

    before = entry_names(data, comp_idx)
    new_entries = [entry_obj(c['uuid'], c['key']) for c in in_bundle]
    after = [c['key'] for c in in_bundle]

    # 額外掛一組「音檔資產名」的 clipName。
    # 場景 Inspector 上的 audioKey 欄位（SymbolShowSetting.wheelStopAnimaPrefabArgs 等）
    # 吃的是 clipName，但 AudioMixer json 的 key 是資產名，很容易填錯成資產名。
    # 兩種寫法都掛上去，填哪個都會出聲。
    asset_lines = []
    if not args.no_asset_aliases:
        for c in in_bundle:
            stem = c.get('asset_stem') or c['stem']
            if stem and stem != c['key']:
                new_entries.append(entry_obj(c['uuid'], stem))
                after.append(stem)
                asset_lines.append(stem)

    # alias：底層寫死的 key 指到自己的音檔（同一支音檔多個 clipName）
    aliases = L.load_aliases(root)
    by_key = {c['key']: c for c in in_bundle}
    alias_lines = []
    for alias, spec in sorted(aliases.items()):
        tgt = by_key.get(spec.get('target'))
        if not tgt:
            raise SystemExit('[update_clip_list] alias `%s` 指向不存在的 clip `%s`'
                             % (alias, spec.get('target')))
        new_entries.append(entry_obj(tgt['uuid'], alias))
        after.append(alias)
        alias_lines.append('- ↪ `%s` -> `%s`%s'
                           % (alias, tgt['key'],
                              '　（%s）' % spec['_why'] if spec.get('_why') else ''))
    added = [k for k in after if k not in before]
    removed = [k for k in before if k not in after]

    print('# AudioClipList.prefab')
    print('')
    print('- 檔案：%s%s' % (prefab.relative_to(root), '（新建）' if created else ''))
    print('- AudioClipContainer：%d 個，%s' % (len(comps), why))
    print('- clip：原 %d -> 新 %d（新增 %d、移除 %d）'
          % (len(before), len(after), len(added), len(removed)))
    print('')
    for k in added:
        print('- ＋ `%s`' % k)
    used = L.find_name_refs(root, removed)
    for k in removed:
        print('- － `%s`（從清單移除，音檔本身不動）%s'
              % (k, '　🚨 還被 %s 用到' % '、'.join(used[k][:2]) if k in used else ''))
    if asset_lines:
        print('')
        print('額外掛的資產名 clipName：%d 筆（Inspector 的 audioKey 填哪種寫法都能用）'
              % len(asset_lines))
    if alias_lines:
        print('')
        print('alias（底層 key -> 自己的音檔）：')
        for line in alias_lines:
            print(line)
    other = [i for i in comps if i != comp_idx]
    if other:
        print('')
        print('- 不碰的元件：%s' % '、'.join(
            'id=%d（%d 筆共用音）' % (i, len(entry_names(data, i))) for i in other))

    if args.apply and used and not args.allow_remove:
        raise SystemExit('\n[update_clip_list] 有 %d 個要移除的 clipName 還被程式／場景用到（上面 🚨），'
                         '移除後那些播放點會沒聲音。\n先決定：用 audio_overrides.json 的 aliases 讓舊名'
                         '指到新音檔、改程式改用新 key，或確認不再使用後加 --allow-remove。' % len(used))
    if args.apply:
        out = rebuild(data, comp_idx, new_entries)
        prefab.parent.mkdir(parents=True, exist_ok=True)
        prefab.write_text(L.dump_json(out), encoding='utf-8')
        if not Path(str(prefab) + '.meta').is_file():
            L.write_meta(prefab, L.prefab_meta())
        print('')
        print('[apply] 已寫出 %s（%d 個物件）' % (prefab.name, len(out)))
        print('[apply] 回 Cocos Editor 重新整理後，開這顆 prefab 確認清單長度與內容')
    else:
        print('')
        print('[乾跑] 加 --apply 才會寫檔')


if __name__ == '__main__':
    main()
