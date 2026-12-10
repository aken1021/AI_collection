#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""列出各營運平台 GameSetting.json 的 useCustomDownBar / useSpinButtonAnim 現況（步驟 8）。

`Plugin/` 底下每個資料夾是一個營運平台，**分別由不同人負責**，
所以這支腳本只讀不寫 —— 把清單給使用者看，問清楚要改哪幾個平台再動手。

    python list_platform_flags.py
    python list_platform_flags.py --set Macross --apply     # 只改點名的平台
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import downbar_lib as lib  # noqa: E402

FLAGS = ('useCustomDownBar', 'useSpinButtonAnim')


def find_settings(root: Path):
    return sorted(root.glob('Plugin/*/*/Plugin/GameSetting.json'))


def main():
    ap = argparse.ArgumentParser(description='列出/設定各平台的下 bar 旗標（步驟 8）')
    ap.add_argument('--set', nargs='*', default=[], metavar='平台',
                    help='要開旗標的平台資料夾名（例如 Macross）。沒給就只列現況')
    ap.add_argument('--flags', nargs='*', default=list(FLAGS),
                    help=f'要設成 true 的旗標（預設兩個都設：{" ".join(FLAGS)}）')
    ap.add_argument('--project-root')
    ap.add_argument('--apply', action='store_true', help='實際寫入。不加就是乾跑')
    args = ap.parse_args()

    root = Path(args.project_root).resolve() if args.project_root \
        else lib.find_project_root(Path.cwd().resolve())
    files = find_settings(root)
    if not files:
        raise SystemExit('找不到任何 Plugin/*/*/Plugin/GameSetting.json')

    targets = {t.lower() for t in args.set}
    print(f'{"平台":<12}{"遊戲":<22}' + ''.join(f'{f:<22}' for f in FLAGS))
    changed = []
    for f in files:
        platform = f.parts[-4]
        game = f.parts[-3]
        try:
            data = json.loads(f.read_text(encoding='utf-8'))
        except Exception as e:  # noqa: BLE001
            print(f'{platform:<12}{game:<22}讀取失敗：{e}')
            continue
        cur = ['(無此欄位)' if k not in data else str(data[k]) for k in FLAGS]
        mark = ' ←' if platform.lower() in targets else ''
        print(f'{platform:<12}{game:<22}' + ''.join(f'{c:<22}' for c in cur) + mark)

        if platform.lower() in targets:
            for k in args.flags:
                if data.get(k) is not True:
                    data[k] = True
                    changed.append(f'{platform}/{game}：{k} -> true')
            if args.apply:
                f.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n',
                             encoding='utf-8')

    if targets:
        print('\n== 變更 ==' if args.apply else '\n== 變更（乾跑，未寫入）==')
        for c in changed or ['（沒有需要改的）']:
            print('  ' + c)
        if args.apply and changed:
            print('\n改完了，用 git diff 檢查。沒被點名的平台維持原樣。')
        elif not args.apply:
            print('\n（乾跑）確認後加 --apply。')
    else:
        print('\n只列現況。要改的話：--set <平台> [--apply]')
        print('⚠️ 每個平台是不同人負責的，只改使用者點名的那幾個。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
