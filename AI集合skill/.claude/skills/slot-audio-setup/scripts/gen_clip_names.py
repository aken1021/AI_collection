# -*- coding: utf-8 -*-
"""manifest -> assets/Game/Script/<G####>_AudioClipNames.ts

播放點一律透過這個類別取名，不要在程式裡寫字串字面值：
打錯字的話 SoundManager 只會印 warn，畫面照跑，很難發現。

    import G1028_Audio from './G1028_AudioClipNames';
    SlotGameMediator.instance.audioManager.play(G1028_Audio.Clips.MG_SFX_SpinStart);

用法：
    python gen_clip_names.py
    python gen_clip_names.py --apply
    python gen_clip_names.py --apply --include-missing   # 未交付的也產生（標 TODO）
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_lib as L  # noqa: E402

HEADER = """/**
 * 這個檔案由 slot-audio-setup skill 產生，請不要手改。
 * 規格表或音檔更新後重跑：
 *   audio_manifest.py --apply -> gen_clip_names.py --apply（slot-audio-setup/scripts）
 *
 * 音量 / loop / 群組寫在 %s，不要傳給 play()。
 */
"""


def build(man, include_missing=False, mixer=None) -> str:
    code = man.get('game_code') or 'Game'
    mixer = mixer or 'assets/Game/game/Sound/AudioMixer_%s.json' % (man.get('game_name') or 'Game')
    clips = man['clips']
    order = {'MAIN GAME': 0, 'FREE GAME': 1}

    def sort_key(c):
        return (order.get(c['section'].strip().upper(), 2),
                int(c['no']) if str(c['no']).isdigit() else 999, c['key'])

    lines = [HEADER % mixer, 'export default class %s_Audio {' % code,
             '  static Clips = {']
    section = None
    for c in sorted(clips, key=sort_key):
        if not c['has_file'] and not include_missing:
            continue
        if c['section'] and c['section'] != section:
            section = c['section']
            lines.append('    // ==== %s ====' % section.strip())
        note = []
        if c['scene']:
            note.append(c['scene'])
        if c['real_sec']:
            note.append('%.2fs' % c['real_sec'])
        if c['loop']:
            note.append('LOOP')
        if not c['has_file']:
            note.append('TODO 音檔未交付')
        comment = '  // %s' % '，'.join(note) if note else ''
        # clip key 不是合法 JS 識別字時（開頭數字、帶符號）要加引號
        name = c['key'] if re.match(r'^[A-Za-z_$][\w$]*$', c['key']) else "'%s'" % c['key']
        lines.append("    %s: '%s',%s" % (name, c['key'], comment))
    lines += ['  };', '}', '']
    return '\n'.join(lines)


def main():
    L.utf8_stdout()
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=None)
    ap.add_argument('--out', default=None)
    ap.add_argument('--include-missing', action='store_true')
    ap.add_argument('--apply', action='store_true')
    args = ap.parse_args()

    root = Path(args.root) if args.root else L.find_project_root(Path.cwd())
    man = L.load_manifest(root)
    code = man.get('game_code') or 'Game'
    out = Path(args.out) if args.out else \
        root / 'assets' / 'Game' / 'Script' / ('%s_AudioClipNames.ts' % code)

    mixer, _how = L.mixer_json(root, man.get('game_name'))
    text = build(man, args.include_missing, mixer.relative_to(root).as_posix())
    n = text.count(": '")
    print('# clip 名稱常數')
    print('')
    print('- 輸出：%s' % out.relative_to(root))
    print('- clip：%d 個%s' % (n, '（含未交付）' if args.include_missing else ''))
    print('')
    if out.is_file() and out.read_text(encoding='utf-8') == text:
        print('內容與現有檔案相同，不需要更新。')
    else:
        print('```ts')
        print('\n'.join(text.splitlines()[:24]))
        print('...')
        print('```')

    if args.apply:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text, encoding='utf-8')
        print('')
        print('[apply] 已寫出 %s' % out)
        print('[apply] 記得跑 npx tsc --noEmit 確認沒有語法問題')
    else:
        print('')
        print('[乾跑] 加 --apply 才會寫檔')


if __name__ == '__main__':
    main()
