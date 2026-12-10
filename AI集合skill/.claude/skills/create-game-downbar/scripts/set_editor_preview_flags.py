#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""在編輯器預覽時也走客製下 bar 的**臨時** code（步驟 9，選配）。

`useCustomDownBar` / `useSpinButtonAnim` 平常來自
`Plugin/<平台>/<GameName>/Plugin/GameSetting.json`（步驟 8），
但那份設定只在正式 build 才會被讀到。用 Cocos Editor 預覽時，
`gameSetting` 是 `RemotePlugin.onLoad()` 當場組出來的，沒有這兩個旗標
→ 預覽看到的還是 SlotCommon 的預設下 bar。

這支腳本在那個物件字面值裡插入兩行，讓預覽也吃客製下 bar：

    // [create-game-downbar] 臨時：讓編輯器預覽走客製下 bar（勿 commit 進 0_Common）
    useCustomDownBar: true,
    useSpinButtonAnim: true,

⚠️ **這是臨時 code，而且改的是 `assets/0_Common` submodule**（跨遊戲共用）。
驗完就用 `--remove` 收回去，不要 commit 進 submodule。

    python set_editor_preview_flags.py                 # 看現況
    python set_editor_preview_flags.py --add --apply    # 加入
    python set_editor_preview_flags.py --remove --apply # 收回
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import downbar_lib as lib  # noqa: E402

TARGET_REL = 'assets/0_Common/Script/Editor/RemotePlugin.ts'
ANCHOR = 'PlatformData.gameSetting = {'
MARKER = '// [create-game-downbar] 臨時：讓編輯器預覽走客製下 bar（勿 commit 進 0_Common）'
FLAGS = ('useCustomDownBar: true,', 'useSpinButtonAnim: true,')


def find_block(text: str):
    """回傳 (物件字面值開頭 index, 結尾大括號 index)。用大括號配對，
    所以裡面的 SupportLang: { ... } 不會誤判。"""
    start = text.find(ANCHOR)
    if start < 0:
        raise SystemExit(f'在 {TARGET_REL} 找不到 `{ANCHOR}`（檔案可能改過，請人工處理）')
    i = text.index('{', start)
    depth = 0
    while i < len(text):
        if text[i] == '{':
            depth += 1
        elif text[i] == '}':
            depth -= 1
            if depth == 0:
                return start, i
        i += 1
    raise SystemExit('大括號沒有配對成功，請人工處理')


def main():
    ap = argparse.ArgumentParser(description='編輯器預覽用的臨時旗標（步驟 9）')
    ap.add_argument('--add', action='store_true', help='加入兩個旗標')
    ap.add_argument('--remove', action='store_true', help='把加入的旗標收回')
    ap.add_argument('--project-root')
    ap.add_argument('--apply', action='store_true', help='實際寫入。不加就是乾跑')
    args = ap.parse_args()
    if args.add and args.remove:
        raise SystemExit('--add 和 --remove 只能選一個')

    root = Path(args.project_root).resolve() if args.project_root \
        else lib.find_project_root(Path.cwd().resolve())
    path = root / TARGET_REL
    if not path.is_file():
        raise SystemExit(f'找不到檔案：{path}')

    raw = path.read_bytes().decode('utf-8')
    newline = '\r\n' if '\r\n' in raw else '\n'
    text = raw.replace('\r\n', '\n')
    start, end = find_block(text)
    block = text[start:end]
    present = [f for f in FLAGS if f.split(':')[0] in block]

    print(f'檔案：{TARGET_REL}')
    print(f'gameSetting 物件字面值：第 {text[:start].count(chr(10)) + 1}'
          f' ~ {text[:end].count(chr(10)) + 1} 行')
    print(f'目前狀態：{"已有 " + "、".join(f.split(":")[0] for f in present) if present else "兩個旗標都沒有"}')

    if not args.add and not args.remove:
        print('\n只看現況。要改的話：--add --apply 或 --remove --apply')
        print('⚠️ 這是臨時 code，改的是 0_Common submodule（跨遊戲共用），驗完請 --remove 收回。')
        return 0

    if args.add:
        if len(present) == len(FLAGS):
            print('\n[已是正確值] 兩個旗標都在，不動。')
            return 0
        # 插在結尾大括號前，縮排跟著結尾大括號那一行的 `}` 對齊 +2
        line_start = text.rfind('\n', 0, end) + 1
        close_indent = text[line_start:end]
        indent = close_indent + '  '
        ins = ''.join(f'{indent}{s}\n' for s in [MARKER, *FLAGS])
        new = text[:line_start] + ins + text[line_start:]
        actions = [f'[新增] {MARKER}'] + [f'[新增] {f}' for f in FLAGS if f.split(':')[0] not in block]
    else:
        lines = text.split('\n')
        keep, dropped = [], []
        for ln in lines:
            s = ln.strip()
            if s == MARKER or s in FLAGS:
                dropped.append(s)
                continue
            keep.append(ln)
        if not dropped:
            print('\n沒有找到這支腳本加的那幾行，不動'
                  '（如果是手動加的、格式不同，請人工移除）。')
            return 0
        new = '\n'.join(keep)
        actions = [f'[移除] {s}' for s in dropped]

    print('\n== 動作 ==' if args.apply else '\n== 動作（乾跑，未寫入）==')
    for a in actions:
        print('  ' + a)

    if args.apply:
        path.write_bytes(new.replace('\n', newline).encode('utf-8'))
        print(f'\n已寫入 {path}')
        if args.add:
            print('⚠️ 臨時 code，改的是 0_Common submodule。驗完請跑 --remove --apply 收回，'
                  '不要 commit 進 submodule。')
        print(f'檢查：git -C {root / "assets/0_Common"} diff -- Script/Editor/RemotePlugin.ts')
    else:
        print('\n（乾跑）確認以上沒問題後，加 --apply 實際執行。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
