#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""下 bar 的固定屬性微調（步驟 5c）。

每台機都要做、但跟圖或 spine 無關的小設定就放這裡。目前的預設清單：

    SlotUI/SlotUI/DownBar/Buttons/Take   SlotUIBtn.setGray = false
        Take（收分）按鈕不要變灰。SlotCommon 來源是 true。

元件的定位方式是「節點路徑 ＋ 誰擁有這個欄位」，不寫死 script 的 class id
（class id 是壓縮 uuid，換 script 檔位置就會變）。localID 一樣是
**每次從本專案的 SlotCommon 來源 prefab 現讀**，所以 SlotCommon 升版也不會指錯。

override 與展開值都會寫：override 才是實際生效的（Cocos 依「來源 + override」還原），
展開值一起改是為了在編輯器裡看起來一致。

冪等：已經設對的只回報 `[已是正確值]`。預設乾跑，加 `--apply` 才寫入。

用法：
    python set_downbar_tweaks.py                       # 乾跑預設清單
    python set_downbar_tweaks.py --apply
    python set_downbar_tweaks.py --set 'SlotUI/SlotUI/DownBar/Buttons/Take:setGray=false' --apply
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import downbar_lib as lib  # noqa: E402

# (節點路徑, 欄位, 值, 說明)
TWEAKS_DEFAULT = [
    ('SlotUI/SlotUI/DownBar/Buttons/Take', 'setGray', False,
     'Take（收分）按鈕不要變灰'),
]

B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'


def _compress_uuid(u: str):
    """Cocos 把 script 的 uuid 壓成 23 字元當 __type__ 用。這裡只為了報告好讀。"""
    u = u.replace('-', '')
    if len(u) != 32:
        return None
    try:
        out = u[:5]
        for i in range(5, 32, 3):
            h = int(u[i:i + 3], 16)
            out += B64[h >> 6] + B64[h & 0x3F]
        return out
    except ValueError:
        return None


def script_name_of(root: Path, class_id: str):
    """class id -> script 檔名（找不到就回 None，不影響功能）。"""
    for meta in root.glob('assets/**/*.ts.meta'):
        try:
            d = lib.load_json(meta)
        except Exception:
            continue
        u = d.get('uuid')
        if u and _compress_uuid(u) == class_id:
            return meta.name[:-len('.ts.meta')]
    return None


def parse_value(s: str):
    low = s.strip().lower()
    if low == 'false':
        return False
    if low == 'true':
        return True
    if low == 'null':
        return None
    try:
        return int(s)
    except ValueError:
        pass
    try:
        return float(s)
    except ValueError:
        pass
    return s


def parse_set(spec: str):
    """'節點路徑:欄位=值' -> (路徑, 欄位, 值, 說明)"""
    if ':' not in spec or '=' not in spec.split(':', 1)[1]:
        raise argparse.ArgumentTypeError(
            f'格式應該是 <節點路徑>:<欄位>=<值>，收到 {spec!r}')
    path, rest = spec.split(':', 1)
    field, raw = rest.split('=', 1)
    return (path.strip(), field.strip(), parse_value(raw), '（--set 指定）')


def find_owner(src_data, entry, field):
    """在該節點上找擁有 field 的元件。回傳 [(class_id, fileId, 物件 index, 目前值)]。"""
    hits = []
    for t, oid in (entry.get('comp_ids') or {}).items():
        comp = src_data[oid]
        if isinstance(comp, dict) and field in comp:
            hits.append((t, (entry.get('comps') or {}).get(t), oid, comp.get(field)))
    return hits


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--prefab', help='預設 <bundle>/Prefab/SlotUI.prefab')
    ap.add_argument('--set', dest='sets', nargs='*', type=parse_set,
                    help="覆蓋預設清單：'<節點路徑>:<欄位>=<值>'，可給多組")
    ap.add_argument('--source-prefab', default=lib.SRC_PREFAB_REL,
                    help=f'SlotCommon 來源 prefab（預設 {lib.SRC_PREFAB_REL}）')
    ap.add_argument('--project-root')
    ap.add_argument('--apply', action='store_true', help='實際寫入。不加就是乾跑')
    args = ap.parse_args()

    root = Path(args.project_root).resolve() if args.project_root \
        else lib.find_project_root(Path(__file__).resolve())
    bundle = lib.bundle_dir(root)
    prefab = Path(args.prefab) if args.prefab else bundle / 'Prefab' / 'SlotUI.prefab'
    if not prefab.is_file():
        print(f'找不到 prefab：{prefab}', file=sys.stderr)
        return 1

    tweaks = args.sets if args.sets else TWEAKS_DEFAULT

    data = lib.load_json(prefab)
    inst_id, _stub_id, _outer_id = lib.find_prefab_instance(data)
    inst = data[inst_id]
    src_data, index = lib.source_tree_index(root, args.source_prefab)

    print(f'prefab：{prefab}')
    print(f'來源  ：{args.source_prefab}（{len(index)} 個節點）')

    log, warns = [], []
    for path, field, value, note in tweaks:
        norm = lib.normalize_node_path(path)
        entry = index.get(norm)
        if entry is None:
            warns.append(f'來源找不到節點 {norm} —— SlotCommon 可能改過結構，請人工確認')
            continue
        hits = find_owner(src_data, entry, field)
        if not hits:
            warns.append(f'{norm} 上沒有任何元件有 {field} 欄位 —— 請人工確認')
            continue
        if len(hits) > 1:
            warns.append(f'{norm} 上有 {len(hits)} 個元件都有 {field} 欄位，無法判斷該改哪個：'
                         f'{[h[0] for h in hits]}')
            continue
        class_id, fid, _oid, src_val = hits[0]
        if not fid:
            warns.append(f'{norm} 的元件沒有 fileId，無法寫 override')
            continue

        sname = script_name_of(root, class_id) or class_id
        log.append(f'{norm}')
        log.append(f'    {sname}.{field}：來源 = {src_val!r}，目標 = {value!r}   ← {note}')
        if src_val == value:
            log.append(f'    [注意] 來源本來就是 {value!r}，這筆 override 其實可以不用寫'
                       f'（仍寫入，SlotCommon 之後改了也不會被影響）')

        log.append('    ' + lib.upsert_override(data, inst, fid, [field], value))

        # 展開值（若本檔有展開這顆元件）—— 只為編輯器顯示一致，override 才是生效的那個
        for o in data:
            if not isinstance(o, dict) or o.get('__type__') != class_id:
                continue
            pf = o.get('__prefab')
            ofid = data[pf['__id__']].get('fileId') if isinstance(pf, dict) and '__id__' in pf else None
            if ofid != fid:
                continue
            if o.get(field) == value:
                log.append(f'    [展開值] 已是 {value!r}')
            else:
                log.append(f'    [展開值] {o.get(field)!r} -> {value!r}')
                o[field] = value

    print()
    print('== 動作 ==' if args.apply else '== 動作（乾跑，未寫入）==')
    for m in log:
        print('  ' + m)
    if warns:
        print()
        print('== 提醒 ==')
        for w in warns:
            print(f'  ! {w}')

    if not log:
        print('  沒有可做的項目。')
        return 1 if warns else 0

    if args.apply:
        out = lib.dump_json(data)
        json.loads(out)  # 驗證合法
        prefab.write_text(out, encoding='utf-8')
        print(f'\n已寫入 {prefab}')
        print('建議接著跑 make_nested_prefab.py --verify 確認 override 都指得到。')
    else:
        print('\n（乾跑）確認以上沒問題後，加 --apply 實際執行。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
