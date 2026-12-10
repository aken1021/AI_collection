# -*- coding: utf-8 -*-
"""驗收：把「音檔 / AudioMixer json / AudioClipList.prefab / 程式引用 / 場景接線」
五邊對齊起來檢查。任何一邊漏掉，症狀都是「沒聲音但也沒錯誤」。

檢查項目：
  1. bundle 目錄的 isBundle（沒設 -> 整包載不到）
  2. prefab 清單裡的 audioClip uuid 是否真的指到存在的音檔
  3. prefab 清單 vs AudioMixer json：json 沒有的 clip 會用預設值（volume 1、不 loop）
  4. loop clip 是否真的設了 loop: -1（漏掉 -> BGM 只播一次就沒了）
  5. 場景的 AudioMixerFileLoader.audioMixerFile 有沒有接（null -> 整份混音設定沒生效）
  6. 程式裡 play()/playMusic() 的字串字面值是否都在清單內（打錯字只會印 warn）
  7. clip key 是否撞到底層保留 key

退出碼：0 全過、1 有錯。
用法： python check_audio.py
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_lib as L  # noqa: E402

MIXER_LOADER_TS = 'assets/CommonModule/Script/Manager/AudioTool/AudioMixerFileLoader.ts'
CONTAINER_TS = 'assets/CommonModule/Script/Audio/AudioClipContainer.ts'
PLAY_RE = re.compile(r"audioManager\s*\.\s*(play|playMusic|playOn|stop)\s*\(\s*'([^']+)'")
PLAY_RE2 = re.compile(r"SoundManager\.instance\s*\.\s*(play|playMusic|playOn)\s*\(\s*'([^']+)'")


def prefab_clips(prefab: Path):
    """回傳 [(clipName, uuid)]，把所有 AudioClipContainer 的清單合起來。"""
    if not prefab.is_file():
        return None
    data = L.load_json(prefab)
    out = []
    for o in data:
        if isinstance(o, dict) and o.get('__type__') == 'CommonAudioSetting':
            out.append((o.get('clipName', ''), (o.get('audioClip') or {}).get('__uuid__')))
    return out


def split_severity(items, own_keys):
    """屬於這台遊戲的 clip 沒接好是錯；共用清單那些名字在參考專案本來就多半是空的。"""
    mine = [n for n in items if n in own_keys]
    others = [n for n in items if n not in own_keys]
    return mine, others


def asset_uuid_index(root: Path):
    """{uuid: 相對路徑}，只掃音檔的 .meta。"""
    idx = {}
    for meta in (root / 'assets').rglob('*.meta'):
        if meta.suffix != '.meta':
            continue
        asset = Path(str(meta)[:-5])
        if asset.suffix.lower() not in L.AUDIO_EXT:
            continue
        u = L.read_meta_uuid(asset)
        if u:
            idx[u] = str(asset.relative_to(root)).replace('\\', '/')
    return idx


def scene_mixer_wired(root: Path):
    """回傳 (是否接上, 說明)。"""
    scene = L.main_scene(root)
    if not scene:
        return None, '找不到 assets/Game/**/Scene_*.scene'
    try:
        type_id = L.script_type_id(root, MIXER_LOADER_TS)
    except SystemExit:
        return None, '找不到 AudioMixerFileLoader.ts.meta'
    data = json.loads(scene.read_text(encoding='utf-8'))
    comps = [o for o in data if isinstance(o, dict) and o.get('__type__') == type_id]
    if not comps:
        return False, '%s 裡沒有 AudioMixerFileLoader 元件' % scene.name
    wired = [c for c in comps if (c.get('audioMixerFile') or {}).get('__uuid__')]
    if not wired:
        return False, '%s 的 AudioMixerFileLoader.audioMixerFile = null' % scene.name
    return True, '%s 已接 uuid=%s' % (scene.name, wired[0]['audioMixerFile']['__uuid__'][:8])


def code_refs(root: Path):
    """遊戲層程式裡出現的 clip 字串字面值 -> [檔案:行]。"""
    refs = {}
    game = root / 'assets' / 'Game'
    if not game.is_dir():
        return refs
    for ts in game.rglob('*.ts'):
        try:
            text = ts.read_text(encoding='utf-8')
        except Exception:
            continue
        for i, line in enumerate(text.splitlines(), 1):
            if line.lstrip().startswith('//'):
                continue
            for rx in (PLAY_RE, PLAY_RE2):
                for m in rx.finditer(line):
                    refs.setdefault(m.group(2), []).append(
                        '%s:%d' % (ts.relative_to(root).as_posix(), i))
    return refs


def main():
    L.utf8_stdout()
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=None)
    ap.add_argument('--bundle', default=L.DEFAULT_BUNDLE)
    args = ap.parse_args()

    root = Path(args.root) if args.root else L.find_project_root(Path.cwd())
    errs, warns, oks = [], [], []
    aliases = L.load_aliases(root)
    try:
        own_keys = {c['key'] for c in L.load_manifest(root)['clips']} | set(aliases)
    except SystemExit:
        own_keys = set(aliases)

    # 1 bundle
    bdir = L.bundle_dir(root, args.bundle)
    bmeta = Path(str(bdir) + '.meta')
    if not bdir.is_dir():
        errs.append('找不到 bundle 目錄 %s' % bdir.relative_to(root))
    elif not bmeta.is_file() or not L.load_json(bmeta).get('userData', {}).get('isBundle'):
        errs.append('%s.meta 的 userData.isBundle 沒設 -> 整包載不到' % bdir.name)
    else:
        oks.append('bundle %s isBundle = true' % bdir.relative_to(root))

    # 2/3 prefab vs 音檔 vs mixer json
    prefab = bdir / 'Prefab' / 'AudioClipList.prefab'
    pc = prefab_clips(prefab)
    if pc is None:
        errs.append('找不到 %s' % prefab.relative_to(root))
        pc = []
    else:
        uidx = asset_uuid_index(root)
        # 同一個 clipName 只要有任一筆接好就算接好（SoundManager 會跳過沒接的那筆），
        # 共用清單常留著同名的空欄位佔位
        wired = {n for n, u in pc if u and u in uidx}
        empty = [n for n, u in pc if not u and n not in wired]
        dangling = [n for n, u in pc if u and u not in uidx and n not in wired]
        for label, items in (('沒有接音檔', empty), ('的 audioClip 指到不存在的資產', dangling)):
            mine, others = split_severity(items, own_keys)
            if mine:
                errs.append('prefab 有 %d 筆「這台遊戲的」clip %s：%s'
                            % (len(mine), label, '、'.join(mine[:8])))
            if others:
                warns.append('prefab 有 %d 筆共用/舊 clip %s：%s…'
                             '（共用清單在參考專案也多半是空的，只是佔名字；'
                             '只有這台真的要播才需要接）'
                             % (len(others), label, '、'.join(others[:6])))
        # 只有「真的接了音檔」的才算重複；沒接的空欄位在 SoundManager 會被跳過
        dup = {}
        for n, u in pc:
            if u:
                dup[n] = dup.get(n, 0) + 1
        dups = [k for k, v in dup.items() if v > 1]
        if dups:
            errs.append('prefab 有重複 clipName（後面的會蓋掉前面）：%s' % '、'.join(dups))
        mine_ok = [n for n, u in pc if n in own_keys and u and u in uidx]
        if own_keys and len(mine_ok) == len(own_keys & {n for n, _ in pc}):
            oks.append('prefab 裡這台遊戲的 %d 筆 clip 全部指到存在的音檔' % len(mine_ok))

    found = L.find_mixer_jsons(root)
    chosen, _how = L.mixer_json(root)
    mixer = [chosen] + [p for p in found if p != chosen] if chosen.is_file() else found
    mix_clips = {}
    if not mixer:
        errs.append('專案裡找不到 AudioMixer*.json'
                    ' -> 全部 clip 走預設值（volume 1、不 loop、無群組）')
    else:
        if len(mixer) > 1:
            warns.append('有 %d 份 AudioMixer json，場景只會載一份：%s'
                         % (len(mixer), '、'.join(p.relative_to(root).as_posix() for p in mixer)))
        if L.in_bundle(root, mixer[0]):
            errs.append('%s 跟主場景不在同一個 bundle -> 場景載入時拿不到，混音設定會安靜失效'
                        % mixer[0].relative_to(root).as_posix())
        mix_clips = L.load_json(mixer[0]).get('Clips', {})
        oks.append('%s：%d 筆 clip 設定' % (mixer[0].name, len(mix_clips)))
        # ⚠️ mixer json 的 key 是「音檔資產名」，不是 clipName
        # （SoundManager.play 走 playMixerClip(audioClip.name)）
        asset_name = {}   # clipName -> 資產名
        for n, u in pc:
            if u and u in uidx:
                asset_name[n] = Path(uidx[u]).stem
        bad_key = [k for k in mix_clips
                   if k in asset_name and asset_name[k] != k]
        if bad_key:
            errs.append('mixer json 有 %d 個 key 是 clipName 而不是音檔資產名，'
                        '這些設定不會生效：%s'
                        % (len(bad_key), '、'.join(bad_key[:8])))
        no_setting = sorted({a for a in asset_name.values()} - set(mix_clips))
        if no_setting:
            warns.append('有音檔、mixer json 沒設定（會用預設值 volume 1 / 不 loop）%d 筆：%s'
                         % (len(no_setting), '、'.join(no_setting[:10])))

    # 4 loop
    try:
        man = L.load_manifest(root)
    except SystemExit:
        man = None
        warns.append('沒有 audio_manifest.json，跳過 loop / 保留 key 檢查')
    if man:
        ov = L.load_overrides(root)
        for c in man['clips']:
            if not c['has_file']:
                continue
            stem = c.get('asset_stem') or c['stem']
            spec_ov = ov.get(stem) or ov.get(c['key']) or {}
            want_loop = spec_ov.get('loop', -1 if c['loop'] else 0)
            got_loop = mix_clips.get(stem, {}).get('loop')
            if 'loop' in spec_ov:
                if got_loop != want_loop:
                    errs.append('`%s` overrides 要 loop=%r，但 mixer json 是 %r'
                                % (stem, want_loop, got_loop))
            elif c['loop'] and got_loop != -1:
                errs.append('`%s` 規格是 LOOP，但 mixer json（key=資產名）的 loop 不是 -1'
                            '（只會播一次）' % stem)
            if c['key'] in L.RESERVED_KEYS:
                warns.append('`%s` 撞到底層保留 key（%s）'
                             % (c['key'], L.RESERVED_KEYS[c['key']]))
        unsure = [c['key'] for c in man['clips']
                  if c['has_file'] and c.get('music_by') == 'unsure']
        if unsure:
            warns.append('%d 支還沒確認是音樂還是音效（目前是猜的，group / 放置可能錯）：%s'
                         % (len(unsure), '、'.join(unsure)))
        names_in_prefab = {n for n, _ in pc}
        for alias, spec in sorted(aliases.items()):
            why = L.RESERVED_KEYS.get(alias, spec.get('_why', ''))
            if alias in names_in_prefab:
                oks.append('alias `%s` -> `%s`%s'
                           % (alias, spec.get('target'), '（%s）' % why if why else ''))
            else:
                errs.append('alias `%s` 不在 clip 清單裡，請重跑 update_clip_list.py --apply'
                            % alias)

    # 5 場景接線
    wired, why = scene_mixer_wired(root)
    if wired is None:
        warns.append(why)
    elif not wired:
        errs.append('%s -> 混音設定完全沒生效' % why)
    else:
        oks.append(why)
        if mixer:
            want = L.read_meta_uuid(mixer[0])
            scene = L.main_scene(root)
            if want and want not in scene.read_text(encoding='utf-8'):
                errs.append('場景接的 json 不是 %s（uuid 對不上）' % mixer[0].name)

    # 5b 場景上的 AudioClipContainer：--bgm scene 的音檔要掛在這裡，
    #    否則它們既不在 bundle prefab、也沒人餵給 SoundManager -> 完全播不到
    scene = L.main_scene(root)
    if man and scene:
        outside = [c for c in man['clips']
                   if c['has_file'] and c.get('asset')
                   and '/%s/' % args.bundle not in c['asset']
                   and not c['asset'].startswith('assets/%s/' % args.bundle)]
        if outside:
            try:
                cont_id = L.script_type_id(root, CONTAINER_TS)
            except SystemExit:
                cont_id = None
            text = scene.read_text(encoding='utf-8')
            uncovered = [c for c in outside if c['uuid'] not in text]
            if cont_id and cont_id not in text:
                errs.append('有 %d 支音檔放在 bundle 外（%s…），但場景上沒有 AudioClipContainer '
                            '可以餵給 SoundManager -> 這些音完全播不到'
                            % (len(outside), outside[0]['key']))
            elif uncovered:
                errs.append('有 %d 支音檔放在 bundle 外但場景的 AudioClipContainer 沒引用到，'
                            '播不出來：%s'
                            % (len(uncovered), '、'.join(c['key'] for c in uncovered[:6])))
            else:
                oks.append('bundle 外的 %d 支音檔都掛在場景的 AudioClipContainer 上' % len(outside))

    # 5c 場景 / prefab 的 audioKey 欄位（SymbolShowSetting、DropSymbolPrefabItems…）
    #    那些欄位吃的是 clipName；填成音檔資產名或打錯字都只會印 warn，不會報錯
    names_all = {n for n, _ in pc}
    if scene:
        targets = [scene] + sorted((root / 'assets' / 'Game').rglob('*.prefab'))
        bad, total = [], 0
        for f in targets:
            try:
                data = json.loads(f.read_text(encoding='utf-8'))
            except Exception:
                continue
            for o in data:
                if not isinstance(o, dict):
                    continue
                for field in ('audioKey', 'audioName', 'clipName'):
                    v = o.get(field)
                    if isinstance(v, str) and v and field != 'clipName':
                        total += 1
                        if v not in names_all:
                            bad.append('%s 的 %s="%s"' % (f.name, field, v))
        if bad:
            errs.append('場景/prefab 有 %d 個 audioKey 不在 clip 清單裡（播不出來）：%s'
                        % (len(bad), '、'.join(bad[:6])))
        elif total:
            oks.append('場景/prefab 的 %d 個 audioKey 都對得到 clip' % total)

    # 6 程式引用
    names = {n for n, _ in pc}
    refs = code_refs(root)
    unknown = {k: v for k, v in refs.items() if k not in names and k not in mix_clips}
    if unknown:
        warns.append('程式裡用到不在清單裡的 clip 名（play 只會印 warn，不會報錯）：\n    '
                     + '\n    '.join('`%s`  %s' % (k, v[0]) for k, v in sorted(unknown.items())))
    elif refs:
        oks.append('程式裡 %d 個字面值 clip 名都在清單內' % len(refs))
    if refs:
        warns.append('有 %d 處直接寫字串播音效，建議改用 <G####>_AudioClipNames.ts 的常數：%s'
                     % (sum(len(v) for v in refs.values()),
                        '、'.join(sorted(refs)[:6])))

    print('# 音效接線驗收')
    print('')
    for o in oks:
        print('- ✅ %s' % o)
    for w in warns:
        print('- ⚠️ %s' % w)
    for e in errs:
        print('- ❌ %s' % e)
    print('')
    print('結果：%d 過、%d 警告、%d 錯誤' % (len(oks), len(warns), len(errs)))
    return 1 if errs else 0


if __name__ == '__main__':
    sys.exit(main())
