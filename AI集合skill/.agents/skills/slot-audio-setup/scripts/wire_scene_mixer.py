# -*- coding: utf-8 -*-
"""算出「場景要接哪個 json」並印出可直接用的 Cocos MCP 呼叫。

場景是 `.scene` 檔，本專案規定只能透過 Cocos MCP 操作（CLAUDE.md），
所以這支**不改檔案**，只負責把難算的部分算好：
哪個節點、哪個元件、要填的 uuid 是什麼。

用法：
    python wire_scene_mixer.py
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_lib as L  # noqa: E402

LOADER_TS = 'assets/CommonModule/Script/Manager/AudioTool/AudioMixerFileLoader.ts'
CONTAINER_TS = 'assets/CommonModule/Script/Audio/AudioClipContainer.ts'


def node_path(data, node_id):
    """從 cc.Node 往上串出 'Canvas/Xxx/Yyy' 這種路徑。"""
    names = []
    cur = node_id
    seen = set()
    while isinstance(cur, int) and cur not in seen:
        seen.add(cur)
        o = data[cur]
        if o.get('__type__') != 'cc.Node':
            break
        names.append(o.get('_name', '?'))
        parent = o.get('_parent')
        cur = parent['__id__'] if isinstance(parent, dict) else None
    return '/'.join(reversed(names))


def main():
    L.utf8_stdout()
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=None)
    args = ap.parse_args()

    root = Path(args.root) if args.root else L.find_project_root(Path.cwd())
    scene = L.main_scene(root)
    if not scene:
        raise SystemExit('[wire_scene_mixer] 找不到 assets/Game/**/Scene_*.scene')
    data = json.loads(scene.read_text(encoding='utf-8'))

    mixers = sorted(L.sound_dir(root).glob('AudioMixer*.json'))
    if not mixers:
        raise SystemExit('[wire_scene_mixer] 還沒有 AudioMixer json，先跑 gen_audio_mixer.py --apply')
    mixer = mixers[0]
    uuid = L.read_meta_uuid(mixer)

    loader_id = L.script_type_id(root, LOADER_TS)
    cont_id = L.script_type_id(root, CONTAINER_TS)

    print('# 場景接線（要用 Cocos MCP 做，這支只算給你看）')
    print('')
    print('- 場景：%s' % scene.relative_to(root).as_posix())
    print('- AudioMixer json：%s' % mixer.relative_to(root).as_posix())
    print('- json uuid：`%s`%s' % (uuid, '' if uuid else '  ← 還沒有 .meta，先在 Cocos 重新整理一次'))
    print('')

    loaders = [(i, o) for i, o in enumerate(data)
               if isinstance(o, dict) and o.get('__type__') == loader_id]
    if not loaders:
        print('❌ 場景裡沒有 AudioMixerFileLoader 元件。')
        print('   要新建節點並掛上元件（MCP：node_create_node + component_attach_script）。')
    for i, comp in loaders:
        path = node_path(data, comp['node']['__id__']) if isinstance(comp.get('node'), dict) else '?'
        cur = (comp.get('audioMixerFile') or {}).get('__uuid__')
        state = '已接 %s' % cur[:8] if cur else '**null（沒接）**'
        print('- 節點 `%s`（元件 __id__=%d）：audioMixerFile = %s' % (path, i, state))
        if cur == uuid:
            print('  ✅ 已經指向這份 json，不用動。')
            continue
        print('  要設成上面那個 uuid。MCP 呼叫：')
        print('  ```json')
        print('  component_set_component_property {')
        print('    "nodePath": "%s",' % path)
        print('    "componentType": "AudioMixerFileLoader",')
        print('    "property": "audioMixerFile",')
        print('    "value": {"uuid": "%s"}' % uuid)
        print('  }')
        print('  ```')
        print('  （MCP 不通時就在編輯器裡把 json 拖到該欄位，效果相同。）')

    conts = [(i, o) for i, o in enumerate(data)
             if isinstance(o, dict) and o.get('__type__') == cont_id]
    print('')
    if conts:
        print('## 場景裡的 AudioClipContainer（放「不能等 bundle」的音，通常只有 BGM）')
        print('')
        for i, comp in conts:
            path = node_path(data, comp['node']['__id__']) if isinstance(comp.get('node'), dict) else '?'
            names = []
            for ref in comp.get('listAudioSetting', []):
                o = data[ref['__id__']] if isinstance(ref, dict) else None
                if isinstance(o, dict):
                    names.append(o.get('clipName', '?'))
            print('- `%s`（元件 __id__=%d）：%d 筆 %s' % (path, i, len(names), names[:6]))
    else:
        print('## 場景裡沒有 AudioClipContainer')
        print('')
        print('用 `--bgm bundle`（預設）的話不需要它 —— BGM 跟其他音一起在 bundle 裡，')
        print('由 LoadingPageManager.loadAudioBundle() 載入 `Prefab/AudioClipList`。')
        print('只有要讓 BGM 早於 bundle 就位（開場就要有聲音）才需要在場景另掛一顆，')
        print('並把音樂檔改放 assets/Game/game/Sound（import_audio.py --bgm scene）。')


if __name__ == '__main__':
    main()
