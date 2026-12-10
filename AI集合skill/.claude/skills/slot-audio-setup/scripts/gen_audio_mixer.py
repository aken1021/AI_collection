# -*- coding: utf-8 -*-
"""manifest -> assets/Game/game/Sound/AudioMixer_<GameName>.json

⚠️ **json 的 key 是「音檔的資產名稱」（檔名去掉副檔名），不是 clipName。**
SoundManager.play(clipName) 先用 clipName 從 audioClipMap 取出 AudioClip，
接著 `playMixerClip(audioClip.name)` —— 查混音設定用的是資產名。
key 用 clipName 的話，設定會安靜地失效（clip 走 volume 1 / 不 loop 的預設值）。
參考專案 BrawlRooster 的 json 也是這樣，clipName 與檔名不同的那些
（MultiHit / wheel_stop / CM_Spin…）在 json 裡都只有檔名那個 key。

欄位語意見 CommonModule/Script/Manager/AudioTool/AudioMixerStructure.ts：

    listKey     固定 'AudioMixer'（要跟 AudioClipContainer 餵進去的 listKey 一致）
    volume      0~1
    loop        -1 無限、0 不循環、n 播 n 次
    fadeIn/Out  + fadeInTime/fadeOutTime（秒，會被夾在音檔長度內）
    limit       同一個 clip 最多同時幾個實例
    limitType   'first' 超過上限時保留先播的；'last' 砍掉先播的
    group       群組名，空字串＝不分組；BGM 用 'BGM' 才能被 duck / 一起靜音

**已存在的 json 一律視為人調過的**：預設只補新 clip、不覆蓋既有數值
（volume 是音效師在遊戲內用 AudioMixer 面板調的，覆蓋掉會白做一輪）。
要重設用 --overwrite。

用法：
    python gen_audio_mixer.py
    python gen_audio_mixer.py --apply
    python gen_audio_mixer.py --apply --overwrite   # 用 manifest 的建議值重設
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_lib as L  # noqa: E402

BGM_GROUP = 'BGM'


def clip_entry(c, overrides=None) -> dict:
    entry = _derived(c)
    ov = ((overrides or {}).get(c.get('asset_stem') or c['stem'])
          or (overrides or {}).get(c['key']))
    if ov:
        for k, v in ov.items():
            if not k.startswith('_') and k in entry:
                entry[k] = v
    return entry


def _derived(c) -> dict:
    return {
        'listKey': L.MIXER_LIST_KEY,
        'volume': c.get('volume', 1),
        'loop': -1 if c.get('loop') else 0,
        'fadeIn': False,
        'fadeInTime': 0,
        'fadeOut': False,
        'fadeOutTime': 0,
        'limit': 1,
        'limitType': 'first',
        'group': BGM_GROUP if c.get('music') else '',
    }


def main():
    L.utf8_stdout()
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=None)
    ap.add_argument('--out', default=None, help='輸出路徑（預設 assets/Game/game/Sound/AudioMixer_<遊戲名>.json）')
    ap.add_argument('--master', type=float, default=1.0)
    ap.add_argument('--overwrite', action='store_true', help='既有 clip 也用建議值重設')
    ap.add_argument('--prune', action='store_true',
                    help='刪掉 json 裡不屬於這批音檔的 key（例如舊版用 clipName 當 key 留下的）')
    ap.add_argument('--apply', action='store_true')
    args = ap.parse_args()

    root = Path(args.root) if args.root else L.find_project_root(Path.cwd())
    man = L.load_manifest(root)
    overrides = dict(L.load_overrides(root))
    group_defs = L.load_groups(root)
    duck_defs = L.load_ducks(root)

    # groups 裡的 clips 清單 -> 等同於對那些 clip 下 {"group": "<名稱>"} 的覆寫
    for gname, gdef in group_defs.items():
        for key in gdef.get('clips', []):
            ov = dict(overrides.get(key, {}))
            ov['group'] = gname
            overrides[key] = ov
    clips = [c for c in man['clips'] if c['has_file']]

    if args.out:
        out, how = Path(args.out), '--out'
    else:
        out, how = L.mixer_json(root, man.get('game_name'))
    print('- 輸出：%s（%s）' % (out.relative_to(root).as_posix() if out.is_relative_to(root) else out, how))
    if L.in_bundle(root, out):
        print('- ⚠️ 這份 json 跟主場景不在同一個 bundle：場景載入時它還拿不到，整份混音設定會安靜失效。'
              '建議搬到場景那個 bundle（例如 assets/Game/game/Sound）再重接場景，或用 --out 指定新位置')

    old = L.load_json(out) if out.is_file() else {}
    data = {
        'MasterVolume': old.get('MasterVolume', args.master),
        'Clips': dict(old.get('Clips', {})),
        'Group': dict(old.get('Group', {})),
        'Duck': dict(old.get('Duck', {})),
    }

    added, kept, updated = [], [], []
    for c in clips:
        key = c.get('asset_stem') or c['stem']   # 資產名，不是 clipName
        new = clip_entry(c, overrides)
        if key not in data['Clips']:
            data['Clips'][key] = new
            added.append(key)
        elif args.overwrite:
            if data['Clips'][key] != new:
                updated.append(key)
            data['Clips'][key] = new
        else:
            # 不覆蓋 volume，但 loop / group 是規格推導出來的事實，對不上就提示
            cur = data['Clips'][key]
            drift = [f for f in ('loop', 'group')
                     if cur.get(f) != new[f]]
            kept.append((key, drift))

    # alias 不需要自己的 mixer 設定：它與 target 是同一支音檔，
    # 查設定時用的是同一個資產名，所以 target 那筆就涵蓋了。
    aliases = L.load_aliases(root)
    by_key = {c['key']: c for c in clips}
    for alias, spec in sorted(aliases.items()):
        if not by_key.get(spec.get('target')):
            raise SystemExit('[gen_audio_mixer] alias `%s` 指向不存在的 clip `%s`'
                             % (alias, spec.get('target')))
        data['Clips'].pop(alias, None)   # 清掉舊版誤加的 alias 設定

    if any(c['music'] for c in clips) and BGM_GROUP not in data['Group']:
        data['Group'][BGM_GROUP] = {'volume': 1, 'limit': 0, 'limitType': 'first'}
        added.append('Group/%s' % BGM_GROUP)

    for gname, gdef in group_defs.items():
        entry = {k: v for k, v in gdef.items()
                 if k not in ('clips',) and not k.startswith('_')}
        entry.setdefault('volume', 1)
        entry.setdefault('limit', 0)
        entry.setdefault('limitType', 'first')
        if data['Group'].get(gname) != entry:
            added.append('Group/%s' % gname)
        data['Group'][gname] = entry
    if duck_defs:
        if data['Duck'] != duck_defs:
            added.append('Duck（%d 組觸發）' % len(duck_defs))
        data['Duck'] = duck_defs

    known = {(c.get('asset_stem') or c['stem']) for c in clips}
    stale = [k for k in data['Clips'] if k not in known]

    print('# AudioMixer json')
    print('')
    print('- 輸出：%s' % out.relative_to(root))
    print('- key 是音檔資產名（SoundManager 用 audioClip.name 查設定），不是 clipName')
    print('- clip：新增 %d、既有 %d、重設 %d' % (len(added), len(kept), len(updated)))
    if overrides:
        print('- 人工覆寫（audio_data/audio_overrides.json）：%d 筆' % len(overrides))
        for k, v in overrides.items():
            fields = ['%s=%r' % (f, x) for f, x in v.items() if not f.startswith('_')]
            print('  - `%s` %s%s' % (k, '、'.join(fields),
                                     '　← %s' % v['_why'] if v.get('_why') else ''))
    print('')
    if added:
        print('## 新增')
        print('')
        for k in added:
            print('- `%s`' % k)
        print('')
    drifted = [(k, d) for k, d in kept if d]
    if drifted:
        print('## ⚠️ 既有數值與規格推導不一致（沒有覆蓋，要不要改自己決定）')
        print('')
        for k, d in drifted:
            print('- `%s`：%s' % (k, '、'.join(d)))
        print('')
    if stale:
        if args.prune:
            for k in stale:
                data['Clips'].pop(k, None)
            print('## 🧹 已刪除不屬於這批音檔的 key（%d）' % len(stale))
        else:
            print('## ⚠️ json 裡有 key 不在這批音檔內（--prune 可刪）')
            print('')
            print('共用模組音檔（BIGWIN / Level_0x / wheel_stop…）的設定是刻意留的，')
            print('但「用 clipName 當 key」的舊資料是無效設定，該刪。')
        print('')
        for k in stale:
            print('- `%s`' % k)
        print('')
    print('volume 一律產生 1（規格的「強度」是音色設計，不是播放音量）。')
    print('音量平衡請在遊戲內用 AudioMixer 面板調完，再於 console 執行')
    print('`SoundManager.exportAudioMixerJsonFile()` 匯出並覆蓋這個檔；')
    print('重跑本腳本不會覆蓋既有數值（除非加 --overwrite）。')

    if args.apply:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(L.dump_mixer_json(data), encoding='utf-8')
        meta = Path(str(out) + '.meta')
        if not meta.is_file():
            L.write_meta(out, L.json_meta())
        print('')
        print('[apply] 已寫出 %s' % out)
        print('[apply] ⚠️ 場景那顆 AudioMixerFileLoader 的 audioMixerFile 要指向這個 json'
              '（用 check_audio.py 驗，接法見 SKILL.md 步驟 5）')
    else:
        print('')
        print('[乾跑] 加 --apply 才會寫檔')


if __name__ == '__main__':
    main()
