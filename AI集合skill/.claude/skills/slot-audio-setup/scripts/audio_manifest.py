# -*- coding: utf-8 -*-
"""規格表 × 交付音檔 -> audio_manifest.json ＋ 對帳報告。

manifest 是後面每一步（匯入、mixer json、clip 名稱、prefab、驗收）唯一的資料來源，
所以規格或音檔有更新時，先重跑這支再往下走。

用法：
    python audio_manifest.py --spec audio_data/xxx.xlsx --audio audio_data/xxx
    python audio_manifest.py ...  --short-keys      # clip key 用短名
    python audio_manifest.py ...  --apply           # 真的寫出 manifest
不加 --apply 只印報告。
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_lib as L  # noqa: E402


def build(root: Path, spec_path, audio_dir, short=False, prefix=None):
    spec_rows = L.read_spec(spec_path) if spec_path else []
    files = L.scan_audio_dir(audio_dir) if audio_dir else []
    by_stem = {f['stem']: f for f in files}

    # 規格列的「檔名」可能是 X_1~3 這種一列多支的寫法
    spec_by_stem = {}
    for row in spec_rows:
        for stem in L.expand_spec_filename(row['filename']):
            spec_by_stem.setdefault(stem, row)

    # 規格表與實際音檔的「遊戲代號前綴」可能不一樣（例如規格寫 1024_、音檔改名成
    # 1028_）。比對一律用**去前綴後的名字**，不要比完整檔名，否則會整批對不上，
    # 而且 loop / 強度 / 說明會全部漏掉（症狀：LOOP 0 筆、規格全部顯示未交付）。
    file_prefix = L.detect_game_prefix(list(by_stem))
    spec_prefix = L.detect_game_prefix(list(spec_by_stem))
    if spec_prefix and file_prefix and spec_prefix != file_prefix:
        renamed = {}
        for sstem, row in list(spec_by_stem.items()):
            core = L.strip_game_prefix(sstem, spec_prefix)
            renamed['%s_%s' % (file_prefix, core)] = row
        spec_by_stem = renamed

    # 規格寫 X_1~3 或 X_in/_loop/_out，卻只交一支 X：算「檔名不符」而不是缺件，
    # 並把那列規格掛到實際交付的檔上（否則 loop / 強度 / 說明全都會漏掉）
    loose = []
    for stem in sorted(spec_by_stem):
        if stem in by_stem:
            continue
        alt = next((s for s in by_stem
                    if s != stem and s not in spec_by_stem
                    and stem.rstrip('0123456789_') == s), None)
        if alt:
            loose.append({'spec': stem, 'file': alt})
            spec_by_stem.setdefault(alt, spec_by_stem[stem])
    loose_specs = {m['spec'] for m in loose}
    loose_by_file = {}
    for m in loose:
        loose_by_file.setdefault(m['file'], []).append(m['spec'])

    prefix = prefix or L.detect_game_prefix(list(by_stem) + list(spec_by_stem))
    stems = sorted(set(list(by_stem) + list(spec_by_stem)) - loose_specs)
    keys = L.make_keys(stems, prefix, short)

    # 使用者確認過的「音樂／音效」寫在 audio_overrides.json 的 clips.<key>.music，
    # 這裡就要套上，因為 mixer group、--bgm scene 的放置、報告都讀 manifest 的 music
    overrides = L.load_overrides(root)

    clips, missing, extra = [], [], []
    for stem in stems:
        row = spec_by_stem.get(stem)
        info = by_stem.get(stem)
        music, music_by, music_why = L.music_basis(row, stem)
        ov = overrides.get(stem) or overrides.get(keys[stem]) or {}
        if 'music' in ov:
            music, music_by = bool(ov['music']), 'overrides'
            music_why = ov.get('_why', 'audio_overrides.json')
        entry = {
            'loose_spec': loose_by_file.get(stem, []),
            'stem': stem,
            'key': keys[stem],
            'file': info['file'] if info else None,
            'src': info['path'] if info else None,
            'has_file': info is not None,
            'has_spec': row is not None,
            'section': (row or {}).get('section', ''),
            'no': (row or {}).get('no', ''),
            'scene': (row or {}).get('scene', ''),
            'kind': (row or {}).get('kind', ''),
            'desc': (row or {}).get('desc', ''),
            'ref_video': (row or {}).get('ref_video', ''),
            'ref_time': (row or {}).get('ref_time', ''),
            'loop': L.is_loop(row) if row else False,
            'music': music,
            'music_by': music_by,
            'music_why': music_why,
            'power': (row or {}).get('power', ''),
            'spec_sec': L.spec_seconds((row or {}).get('length')) if row else None,
            'real_sec': info['dur'] if info else None,
            'volume': L.suggest_volume(row) if row else 1.0,
            'size': info['size'] if info else None,
            'bitrate': info.get('bitrate') if info else None,
            'samplerate': info.get('samplerate') if info else None,
            'channels': info.get('channels') if info else None,
        }
        sec, real = entry['spec_sec'], entry['real_sec']
        entry['sec_ratio'] = round(real / sec, 2) if sec and real else None
        clips.append(entry)
        if not entry['has_file']:
            missing.append(entry)
        elif not entry['has_spec']:
            extra.append(entry)

    manifest = {
        'game_code': L.game_code(root),
        'game_name': L.game_name(root),
        'prefix': prefix,
        'short_keys': short,
        'spec': str(spec_path) if spec_path else None,
        'audio_dir': str(audio_dir) if audio_dir else None,
        'clips': clips,
    }
    stats = {'missing': missing, 'extra': extra, 'loose': loose,
             'spec_rows': len(spec_rows), 'files': len(files)}
    return manifest, stats


def report(manifest, stats) -> str:
    clips = manifest['clips']
    playable = [c for c in clips if c['has_file']]
    out = []
    w = out.append
    w('# 音樂音效對帳報告')
    w('')
    w('- 遊戲：%s %s　前綴：%s　clip key：%s'
      % (manifest['game_code'], manifest['game_name'], manifest['prefix'],
         '短名' if manifest['short_keys'] else '檔名去前綴'))
    w('- 規格 %d 項／交付 %d 檔／可用 clip %d 個'
      % (stats['spec_rows'], stats['files'], len(playable)))
    unsure = [c for c in playable if c.get('music_by') == 'unsure']
    w('- LOOP：%d 個　音樂（走 playMusic / group BGM）：%d 個　音樂／音效未定：%d 個'
      % (sum(1 for c in playable if c['loop']), sum(1 for c in playable if c['music']),
         len(unsure)))
    total = sum(c['real_sec'] or 0 for c in playable)
    size = sum(c['size'] or 0 for c in playable)
    w('- 總長 %.1f 秒／總容量 %.1f MB' % (total, size / 1048576))
    fmt = sorted({'%s/%s/%s' % (c['channels'], c['bitrate'], c['samplerate'])
                  for c in playable if c['bitrate']})
    if fmt:
        w('- 格式（聲道/kbps/Hz）：%s' % '、'.join(fmt))
    w('')

    if unsure:
        w('## ❓ 分不出是音樂還是音效（%d）' % len(unsure))
        w('')
        w('下表「暫定」只是猜的，**要問使用者**。答案寫進 `audio_data/audio_overrides.json` 的 '
          '`clips.<key>.music`（true＝音樂、false＝音效，附 `_why`），再重跑這支。')
        w('')
        w('| clip | 秒 | LOOP | 暫定 | 原因 | 線索 | 說明 |')
        w('|---|---|---|---|---|---|---|')
        for c in unsure:
            sec = c['real_sec'] or 0
            if c['loop'] and sec >= 15:
                hint = '長且循環，像 BGM'
            elif sec and sec < 3 and not c['loop']:
                hint = '很短、不循環，像音效'
            else:
                hint = ''
            w('| `%s` | %.2f | %s | %s | %s | %s | %s |'
              % (c['key'], sec, 'O' if c['loop'] else '', '音樂' if c['music'] else '音效',
                 c['music_why'], hint, (c['desc'] or '')[:30]))
        w('')
    if stats['missing']:
        w('## ❌ 規格有、檔案未交付（%d）' % len(stats['missing']))
        w('')
        for c in stats['missing']:
            w('- `%s`　%s　%s' % (c['stem'], c['scene'], c['desc'][:40]))
        w('')
    if stats['loose']:
        w('## ⚠️ 檔名與規格不符（%d）' % len(stats['loose']))
        w('')
        w('已把規格那一列掛到實際交付的檔上（loop／強度／說明才不會漏），'
          '但**要確認是少交變化版還是規格寫錯**。')
        w('')
        for m in stats['loose']:
            w('- 規格 `%s` → 實際只有 `%s`' % (m['spec'], m['file']))
        w('')
    if stats['extra']:
        w('## ➕ 有檔案、規格沒列（%d）' % len(stats['extra']))
        w('')
        for c in stats['extra']:
            w('- `%s`（%.2fs）' % (c['stem'], c['real_sec'] or 0))
        w('')

    odd = [c for c in playable if c['sec_ratio'] and (c['sec_ratio'] > 1.4 or c['sec_ratio'] < 0.6)]
    if odd:
        w('## ⏱ 實際長度與規格欄落差大（%d／%d）' % (len(odd), len(playable)))
        w('')
        w('規格的「聲音長度」多半只是粗估。**程式裡的等待一律用實際長度或完成回呼，'
          '不要抄規格欄**（CLAUDE.md 既知陷阱 #4）。')
        w('')
        w('| clip | 規格 | 實際 | 倍率 |')
        w('|---|---|---|---|')
        for c in sorted(odd, key=lambda x: x['sec_ratio']):
            w('| `%s` | %.2fs | %.2fs | x%.2f |'
              % (c['key'], c['spec_sec'], c['real_sec'], c['sec_ratio']))
        w('')

    clash = [c for c in clips if c['key'] in L.RESERVED_KEYS]
    if clash:
        w('## 🚨 clip key 撞到底層保留 key（%d）' % len(clash))
        w('')
        for c in clash:
            w('- `%s` ← %s' % (c['key'], L.RESERVED_KEYS[c['key']]))
        w('')
    dup = {}
    for c in clips:
        dup.setdefault(c['key'], []).append(c['stem'])
    dup = {k: v for k, v in dup.items() if len(v) > 1}
    if dup:
        w('## 🚨 clip key 重複（%d）' % len(dup))
        w('')
        for k, v in dup.items():
            w('- `%s` ← %s' % (k, '、'.join(v)))
        w('')

    w('## clip 一覽')
    w('')
    w('| key | 檔案 | loop | 音樂 | 強度 | volume | 秒 | 場景 |')
    w('|---|---|---|---|---|---|---|---|')
    for c in clips:
        w('| `%s` | %s | %s | %s | %s | %s | %s | %s |'
          % (c['key'], c['file'] or '**缺**', 'O' if c['loop'] else '',
             ('O' if c['music'] else '') + ('?' if c.get('music_by') == 'unsure' else ''),
             c['power'], c['volume'],
             '%.2f' % c['real_sec'] if c['real_sec'] else '-', c['scene']))
    w('')
    return '\n'.join(out)


def legacy_names(root: Path, manifest) -> str:
    """這台不是用本 skill 接的（還沒有 manifest）時，比對既有 clipName 與新 key。

    既有專案的程式／場景早就用某套名字在播，新 key 換了一套的話，步驟 4 重建清單
    會讓那些播放點全部變啞巴。這裡先列出來，讓人決定沿用舊名（alias）還是改程式。
    """
    if L.manifest_path(root).is_file():
        return ''
    prefab = L.bundle_dir(root) / 'Prefab' / 'AudioClipList.prefab'
    old = set(L.prefab_clip_names(prefab))
    if not old:
        return ''
    # 步驟 4 預設也會把「音檔資產名」掛成 clipName，所以那些也算新清單有
    new = {c['key'] for c in manifest['clips']} | {c['stem'] for c in manifest['clips']}
    gone = sorted(n for n in old - new if n not in L.RESERVED_KEYS)
    used = L.find_name_refs(root, gone)
    if not used:
        return ''
    out = ['## 🧭 既有專案：程式／場景還在用、但新 key 裡沒有的 clipName（%d）' % len(used), '',
           '這台的 `AudioClipList.prefab` 已經有 %d 筆、但還沒用本 skill 接過。下面這些名字'
           '有被用到，步驟 4 重建清單後會**沒有聲音**（只印 warn）。先跟使用者決定：'
           '用 `aliases` 讓舊名指到新音檔、改程式改用新 key，或確認已不再使用。' % len(old), '']
    for n in sorted(used):
        out.append('- `%s` ← %s' % (n, '、'.join(used[n][:3]) + ('…' if len(used[n]) > 3 else '')))
    out.append('')
    return '\n'.join(out)


def main():
    L.utf8_stdout()
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=None, help='專案根（預設自動往上找）')
    ap.add_argument('--source', default=None,
                    help='交付來源資料夾（可用 {game}/{code} 樣板；預設依 audio_source.json → '
                         'SLOT_AUDIO_SOURCE → skill config.json → audio_data/ 找）')
    ap.add_argument('--spec', default=None, help='規格表 .xlsx/.csv')
    ap.add_argument('--audio', default=None, help='交付音檔資料夾')
    ap.add_argument('--prefix', default=None, help='遊戲代號前綴（預設自動偵測，如 1024）')
    ap.add_argument('--short-keys', action='store_true', help='clip key 用短名（去掉 MG_SFX_）')
    ap.add_argument('--report', default=None, help='報告輸出路徑（預設 audio_data/audio_report.md）')
    ap.add_argument('--apply', action='store_true', help='寫出 manifest 與報告')
    args = ap.parse_args()

    root = Path(args.root) if args.root else L.find_project_root(Path.cwd())
    probs = L.preflight(root)
    if probs:
        print('## ⚠️ 開工前檢查\n')
        for p in probs:
            print('- ' + p)
        print('')
    data_dir = root / 'audio_data'
    spec = Path(args.spec) if args.spec else None
    audio = Path(args.audio) if args.audio else None
    src, how = None, '--spec / --audio'
    if spec is None or audio is None:
        src, how = L.resolve_audio_source(root, args.source)
        if src is not None:
            auto_spec, auto_audio = L.find_spec_and_audio(src)
            spec = spec or auto_spec
            audio = audio or auto_audio
    if src is None and (spec is None or audio is None):
        raise SystemExit('[audio_manifest] 找不到交付來源。請把規格表與音檔資料夾放到 %s'
                         '（或用 --source / --spec / --audio 指定）' % L.default_audio_source(root))
    if spec is None or audio is None:
        raise SystemExit('[audio_manifest] 來源 %s（%s）下不是剛好一個規格表與一個音檔資料夾，'
                         '請用 --spec / --audio 指定' % (src, how))

    manifest, stats = build(root, spec, audio, args.short_keys, args.prefix)
    text = report(manifest, stats)
    print('來源：%s\n- 規格表：%s\n- 音檔：%s\n' % (how, spec, audio))
    legacy = legacy_names(root, manifest)
    if legacy:
        print(legacy)
    print(text)

    rp = Path(args.report) if args.report else data_dir / 'audio_report.md'
    mp = L.manifest_path(root)
    if args.apply:
        mp.parent.mkdir(parents=True, exist_ok=True)
        mp.write_text(L.dump_json(manifest), encoding='utf-8')
        rp.write_text(text, encoding='utf-8')
        print('\n[apply] 寫出 %s' % mp)
        print('[apply] 寫出 %s' % rp)
    else:
        print('\n[乾跑] 加 --apply 才會寫出 %s 與 %s' % (mp.name, rp.name))


if __name__ == '__main__':
    main()
