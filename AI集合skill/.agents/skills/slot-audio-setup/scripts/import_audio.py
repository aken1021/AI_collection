# -*- coding: utf-8 -*-
"""把交付音檔放進 GameAudio bundle 並產生 .meta。

- 目錄 .meta 會設 userData.isBundle（沒設的話整包載不到）
- 每個音檔產生 audio-clip 的 .meta；**已存在的檔沿用原 uuid**，
  這樣重跑不會讓 prefab / 場景裡的引用失效（冪等）
- `--bgm scene` 會把音樂類（BGM）另外放 assets/Game/game/Sound，
  讓它跟場景一起載、不必等 bundle（BrawlRooster 就是這樣做）

用法：
    python import_audio.py                 # 乾跑，印出要做什麼
    python import_audio.py --apply
    python import_audio.py --apply --purge # 順便刪掉 bundle 裡的孤兒音檔
"""
from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_lib as L  # noqa: E402


def ensure_dir_meta(path: Path, is_bundle, actions, apply):
    meta = Path(str(path) + '.meta')
    if meta.is_file():
        data = L.load_json(meta)
        want = bool(is_bundle)
        has = bool(data.get('userData', {}).get('isBundle'))
        if want and not has:
            actions.append('修正 %s 的 isBundle = true' % meta.name)
            if apply:
                data.setdefault('userData', {})['isBundle'] = True
                meta.write_text(L.dump_json(data), encoding='utf-8')
        return
    actions.append('建 %s%s' % (meta.name, '（isBundle）' if is_bundle else ''))
    if apply:
        path.mkdir(parents=True, exist_ok=True)
        meta.write_text(L.dump_json(L.dir_meta(is_bundle)), encoding='utf-8')


def main():
    L.utf8_stdout()
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=None)
    ap.add_argument('--bundle', default=L.DEFAULT_BUNDLE)
    ap.add_argument('--bgm', choices=('bundle', 'scene'), default='bundle',
                    help='音樂類放哪：bundle（預設，全部一起）或 scene（另放 Game/game/Sound）')
    ap.add_argument('--purge', action='store_true',
                    help='刪掉 bundle Audio/ 裡不在 manifest 的音檔（例如從參考專案照搬過來的）')
    ap.add_argument('--apply', action='store_true')
    args = ap.parse_args()

    root = Path(args.root) if args.root else L.find_project_root(Path.cwd())
    man = L.load_manifest(root)
    bdir = L.bundle_dir(root, args.bundle)
    adir = bdir / 'Audio'
    sdir = L.sound_dir(root)
    apply = args.apply
    actions, warns = [], []

    ensure_dir_meta(bdir, True, actions, apply)
    ensure_dir_meta(adir, False, actions, apply)
    ensure_dir_meta(bdir / 'Prefab', False, actions, apply)

    clips = [c for c in man['clips'] if c['has_file']]
    to_scene = [c for c in clips if c['music']] if args.bgm == 'scene' else []
    scene_stems = {c['stem'] for c in to_scene}
    if to_scene:
        ensure_dir_meta(sdir, False, actions, apply)

    imported, reused = 0, 0
    for c in clips:
        src = Path(c['src'])
        to_scene_here = c['stem'] in scene_stems
        dst_dir = sdir if to_scene_here else adir
        # 一律沿用交付檔名（含遊戲代號前綴）。
        # 曾經試過「搬到場景資料夾就改名成 clip key」，讓編輯器的「取得音效」
        # 一鍵填出正確 clipName；但那會讓專案裡出現兩種命名，對帳與人工檢查都難。
        # 現在場景那顆容器由 build_scene_clip_list.py 產生，不需要靠檔名。
        dst = dst_dir / src.name
        old_uuid = L.read_meta_uuid(dst)
        same = dst.is_file() and dst.stat().st_size == src.stat().st_size
        if same and old_uuid:
            reused += 1
            c['asset'] = str(dst.relative_to(root)).replace('\\', '/')
            c['asset_stem'] = dst.stem
            c['uuid'] = old_uuid
            continue
        meta = L.audio_meta(old_uuid)  # 沿用舊 uuid，引用才不會斷
        actions.append('%s %s -> %s' % ('更新' if dst.is_file() else '匯入',
                                        src.name, dst_dir.relative_to(root)))
        imported += 1
        c['asset'] = str(dst.relative_to(root)).replace('\\', '/')
        c['asset_stem'] = dst.stem
        c['uuid'] = meta['uuid']
        if apply:
            dst_dir.mkdir(parents=True, exist_ok=True)
            # 先寫 .meta 再放音檔：編輯器開著時才不會自己配一個 uuid
            L.write_meta(dst, meta)
            shutil.copy2(src, dst)

    # bundle 裡的孤兒音檔
    want_names = {Path(c['src']).name for c in clips if c['stem'] not in scene_stems}
    orphans = [p for p in sorted(adir.glob('*'))
               if p.suffix.lower() in L.AUDIO_EXT and p.name not in want_names] \
        if adir.is_dir() else []
    if orphans:
        if args.purge:
            for p in orphans:
                actions.append('刪除孤兒音檔 %s' % p.name)
                if apply:
                    p.unlink()
                    Path(str(p) + '.meta').unlink(missing_ok=True)
        else:
            warns.append('bundle Audio/ 有 %d 個不在 manifest 的音檔（%s…）。'
                         '確認是共用音還是參考專案照搬來的，後者用 --purge 清掉。'
                         % (len(orphans), '、'.join(p.name for p in orphans[:5])))

    print('# 匯入音檔')
    print('')
    print('- bundle：%s' % bdir.relative_to(root))
    print('- 音樂放置：%s' % ('bundle' if args.bgm == 'bundle' else 'Game/game/Sound'))
    print('- clip：可用 %d（新匯入/更新 %d、沿用既有 %d）' % (len(clips), imported, reused))
    print('')
    for a in actions:
        print('- ' + a)
    if not actions:
        print('- （沒有要做的事）')
    for w in warns:
        print('')
        print('⚠️ ' + w)
    if to_scene:
        print('')
        print('⚠️ `--bgm scene` 的音樂檔不在 bundle 裡，AudioClipList.prefab 不會帶到它們。'
              '要用 Cocos MCP 把它們掛到場景那顆 AudioClipContainer（見 SKILL.md 步驟 5）。')

    if apply:
        L.manifest_path(root).write_text(L.dump_json(man), encoding='utf-8')
        print('')
        print('[apply] manifest 已補上 uuid / asset 路徑')
    else:
        print('')
        print('[乾跑] 加 --apply 才會真的動檔案')


if __name__ == '__main__':
    main()
