#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""建立 GameDownBar/Prefab/SlotUI.prefab（步驟 5），不必在編輯器裡手拖。

原理
----
這顆 prefab 是 SlotCommon 那顆 SlotUI.prefab 的**巢狀實例**。它的內容其實不是
「整棵樹的副本」——從外層節點可達的節點只有 2 個（外層 SlotUI ＋ 實例 stub）；
檔案裡的一大堆物件是 override 記帳（propertyOverrides / targetOverrides /
cc.TargetInfo）加上被 mount 進來的子樹。這些記帳只跟「SlotCommon 來源 prefab」
有關，跟哪一台機無關 —— 所以可以做成樣板，複製給任何專案用。

三種用法
--------
1. 產生（常用）：從樣板產生目標 prefab
     python make_nested_prefab.py --apply
     python make_nested_prefab.py --name SlotUI_playgd --apply     # logo 變體
2. 驗證：檢查某顆 prefab 是不是合法的巢狀實例、override 有沒有因為
   SlotCommon 升版而失效
     python make_nested_prefab.py --verify
     python make_nested_prefab.py --verify assets/GameDownBar/Prefab/SlotUI.prefab
3. 收樣板：把「使用者在編輯器手拖出來的成品」清乾淨，存成這個 skill 的樣板
     python make_nested_prefab.py --seed <手拖出來的.prefab> --apply

樣板長怎樣、什麼時候要重做，看 templates/README.md。
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import downbar_lib as lib  # noqa: E402

SKILL_DIR = Path(__file__).resolve().parent.parent
DEFAULT_TEMPLATE = SKILL_DIR / 'templates' / 'SlotUI.nested.prefab'
SPIN_LOADER_PROPS = {'bonePath', 'bundleName', 'skeletonPath'}


def source_fingerprint(root: Path):
    """樣板是綁 SlotCommon 版本的，所以記下來源 prefab 的指紋，
    對不上時才能直接告訴使用者「樣板取自哪一版」。"""
    import hashlib
    import subprocess
    src = root / lib.SRC_PREFAB_REL
    md5 = hashlib.md5(src.read_bytes()).hexdigest() if src.is_file() else None
    commit = None
    try:
        commit = subprocess.run(
            ['git', '-C', str(root / 'assets' / 'SlotCommon'), 'rev-parse', 'HEAD'],
            capture_output=True, text=True, timeout=10).stdout.strip() or None
    except Exception:  # noqa: BLE001
        pass
    return {'source_prefab_md5': md5, 'slotcommon_commit': commit}


def sidecar_path(template: Path):
    return template.with_name(template.stem + '.source.json')


# --------------------------------------------------------------------------- #
# 驗證
# --------------------------------------------------------------------------- #
def verify(data, root: Path, label: str):
    """回傳 {'ok', 'struct', 'missing', 'valid_ids'}。檢查四件事：
       1. cc.PrefabInstance 剛好 1 個（不是被攤平的獨立 prefab）
       2. PrefabInfo.asset 指到 SlotCommon 的來源 prefab
       3. 找得到展開的 SpinButtonLoader（步驟 7 要改它）
       4. 所有 override 的 localID 都還能在 SlotCommon 對得上
          （SlotCommon 升版時 fileId 會變，這是 override 靜悄悄失效的主因）
    """
    msgs = []
    ok = True
    struct = True

    insts = [o for o in data if isinstance(o, dict) and o.get('__type__') == 'cc.PrefabInstance']
    msgs.append(f'cc.PrefabInstance = {len(insts)}（要 1）')
    struct &= len(insts) == 1

    src_uuid = lib.find_source_uuid(root)
    linked = any(isinstance(o, dict) and isinstance(o.get('asset'), dict)
                 and o['asset'].get('__uuid__') == src_uuid for o in data)
    msgs.append(f'指向 SlotCommon 來源 {src_uuid} = {linked}（要 True）')
    struct &= linked

    loader = [o for o in data if isinstance(o, dict) and 'bonePath' in o]
    msgs.append(f'展開的 SpinButtonLoader = {len(loader)} 個（要 1，沒有的話步驟 7 只寫 override）')

    used = lib.used_local_ids(data)
    have, n_files = lib.source_file_ids(root)
    missing = sorted(used - have)
    msgs.append(f'override 目標 localID {len(used)} 個，本專案來源 prefab 群'
                f'（{n_files} 個檔）對得上 {len(used) - len(missing)} 個')
    if missing:
        ok = False
        msgs.append(f'! 對不上的 {len(missing)} 個：{missing[:8]}{" …" if len(missing) > 8 else ""}')
        msgs.append('  → 這些 override 不會生效。多半是 SlotCommon 版本跟樣板/當初建檔時不同，'
                    '要重做樣板（--seed）或重跑步驟 6、7。')

    ok = struct and not missing
    print(f'== 驗證 {label} ==')
    for m in msgs:
        print('  ' + m)
    print('  => ' + ('OK' if ok else '有問題，見上面'))
    return {'ok': ok, 'struct': struct, 'missing': missing, 'valid_ids': have}


# --------------------------------------------------------------------------- #
# 清乾淨（收樣板用）
# --------------------------------------------------------------------------- #
def prune(data, drop: set):
    """移除指定 index 的物件，並把所有 {"__id__": n} 參照重新編號。"""
    keep = [i for i in range(len(data)) if i not in drop]
    remap = {old: new for new, old in enumerate(keep)}

    def fix(o):
        if isinstance(o, dict):
            if set(o.keys()) == {'__id__'}:
                return {'__id__': remap[o['__id__']]} if o['__id__'] in remap else None
            out = {}
            for k, v in o.items():
                nv = fix(v)
                if nv is None and isinstance(v, dict) and set(v.keys()) == {'__id__'}:
                    continue  # 指向被移除物件的參照，整個欄位丟掉
                out[k] = nv
            return out
        if isinstance(o, list):
            res = []
            for v in o:
                nv = fix(v)
                if nv is None and isinstance(v, dict) and set(v.keys()) == {'__id__'}:
                    continue
                res.append(nv)
            return res
        return o

    return [fix(data[i]) for i in keep]


def sanitize(data, log, valid_ids):
    """把某一台機的客製痕跡從巢狀 prefab 拿掉，變成通用樣板：
       * 值是 SpriteFrame 的 propertyOverride（換圖結果）
       * SpinButtonLoader 的 bonePath / bundleName / skeletonPath
       * 展開的 SpinButtonLoader 三個欄位清空
       * localID 已經對不上來源 prefab 的死 override（SlotCommon 升版留下的）
    其餘 override（_active / _lpos / _contentSize …）保留但列出來給人看。
    參照的移除交給 prune()：陣列裡指向被刪物件的 {"__id__": n} 會自動消失。
    """
    insts = [i for i, o in enumerate(data)
             if isinstance(o, dict) and o.get('__type__') == 'cc.PrefabInstance']
    if len(insts) != 1:
        raise SystemExit(f'預期 1 個 cc.PrefabInstance，實際 {len(insts)} 個 —— 這不是巢狀實例')

    def local_id(ref):
        if isinstance(ref, dict) and '__id__' in ref:
            o = data[ref['__id__']]
            ids = o.get('localID') or []
            return ids[0] if ids else None
        return None

    drop = set()
    kept = []
    for i, o in enumerate(data):
        if not isinstance(o, dict):
            continue
        t = o.get('__type__')
        if t == 'CCPropertyOverrideInfo':
            pp = o.get('propertyPath') or []
            v = o.get('value')
            is_sf = isinstance(v, dict) and v.get('__expectedType__') == 'cc.SpriteFrame'
            is_spin = len(pp) == 1 and pp[0] in SPIN_LOADER_PROPS
            stale = local_id(o.get('targetInfo')) not in valid_ids
            if is_sf or is_spin or stale:
                drop.add(i)
                why = '換過的圖' if is_sf else ('spin 參數' if is_spin else 'localID 已失效')
                log.append(f'[移除] override {".".join(pp)}（{why}）')
            else:
                kept.append('.'.join(pp))
        elif t == 'cc.TargetOverrideInfo':
            bad = [local_id(o.get(k)) for k in ('sourceInfo', 'targetInfo')]
            if any(b is not None and b not in valid_ids for b in bad):
                drop.add(i)
                log.append(f'[移除] targetOverride {".".join(o.get("propertyPath") or [])}'
                           '（localID 已失效）')

    for o in data:
        if isinstance(o, dict) and 'bonePath' in o:
            for k in SPIN_LOADER_PROPS:
                if o.get(k):
                    log.append(f'[清空] 展開的 SpinButtonLoader.{k}（原 {o[k]!r}）')
                    o[k] = ''

    # 沒人再用的 cc.TargetInfo 一起清掉
    still_used = set()
    for i, o in enumerate(data):
        if i in drop or not isinstance(o, dict):
            continue
        if o.get('__type__') in ('CCPropertyOverrideInfo', 'cc.TargetOverrideInfo'):
            for k in ('targetInfo', 'sourceInfo'):
                r = o.get(k)
                if isinstance(r, dict) and '__id__' in r:
                    still_used.add(r['__id__'])
    for i, o in enumerate(data):
        if isinstance(o, dict) and o.get('__type__') == 'cc.TargetInfo' and i not in still_used:
            drop.add(i)

    if kept:
        log.append(f'[保留] 其他 override {len(kept)} 個：{sorted(set(kept))}')
    return prune(data, drop), len(drop)


# --------------------------------------------------------------------------- #
# 產生
# --------------------------------------------------------------------------- #
def rename(data, name: str, log):
    """外層節點名 = 檔名（logo 變體如 SlotUI_playgd 就是這樣做的）；
    實例 root 的 _name override 一律維持 'SlotUI'。"""
    if data[1].get('_name') != name:
        log.append(f'[設定] 外層節點名 {data[1].get("_name")!r} -> {name!r}')
        data[1]['_name'] = name
    return data


def main():
    ap = argparse.ArgumentParser(description='建立/驗證 GameDownBar 的巢狀 SlotUI.prefab（步驟 5）')
    ap.add_argument('--name', default='SlotUI',
                    help='輸出檔名（不含 .prefab）。logo 變體：SlotUI_playgd / SlotUI_joya')
    ap.add_argument('--out', help='輸出路徑（預設 <bundle>/Prefab/<name>.prefab）')
    ap.add_argument('--template', help=f'樣板（預設 {DEFAULT_TEMPLATE}）')
    ap.add_argument('--verify', nargs='?', const='', metavar='PREFAB',
                    help='只驗證。不給路徑就驗 <bundle>/Prefab/SlotUI.prefab')
    ap.add_argument('--seed', help='把手拖出來的 prefab 清乾淨、存成樣板')
    ap.add_argument('--project-root', help='Cocos 專案根（預設從 cwd 往上找）')
    ap.add_argument('--apply', action='store_true', help='實際寫入。不加就是乾跑')
    args = ap.parse_args()

    root = Path(args.project_root).resolve() if args.project_root \
        else lib.find_project_root(Path.cwd().resolve())
    bundle = lib.bundle_dir(root)
    template = Path(args.template).resolve() if args.template else DEFAULT_TEMPLATE

    # --- 驗證模式 ---
    if args.verify is not None:
        target = Path(args.verify).resolve() if args.verify else bundle / 'Prefab' / 'SlotUI.prefab'
        if not target.is_file():
            raise SystemExit(f'要驗證的 prefab 不存在：{target}')
        return 0 if verify(lib.load_json(target), root, target.name)['ok'] else 1

    # --- 收樣板模式 ---
    if args.seed:
        seed = Path(args.seed).resolve()
        if not seed.is_file():
            raise SystemExit(f'--seed 的檔案不存在：{seed}')
        data = lib.load_json(seed)
        print(f'來源：{seed}')
        res = verify(data, root, seed.name)
        if not res['struct']:
            print('\n! 來源不是巢狀實例（結構就不對）—— 先確認它真的是「拖出來的」再收成樣板。')
            return 1
        if res['missing']:
            print('\n（上面對不上的 localID 會在清理時一起移除 —— 那是死 override，'
                  '留著也不會生效。）')
        log = []
        data, n = sanitize(data, log, res['valid_ids'])
        print('\n== 清理 ==' if args.apply else '\n== 清理（乾跑，未寫入）==')
        for m in log:
            print('  ' + m)
        print(f'  共移除 {n} 個物件，剩 {len(data)} 個')
        if not verify(data, root, '清理後')['ok']:
            print('\n! 清理後反而不合法，這是 bug，請不要寫入。')
            return 1
        info = source_fingerprint(root)
        info.update({'seeded_from': str(seed), 'objects': len(data)})
        if args.apply:
            template.parent.mkdir(parents=True, exist_ok=True)
            template.write_text(lib.dump_json(data), encoding='utf-8')
            sidecar_path(template).write_text(lib.dump_json(info), encoding='utf-8')
            print(f'\n已寫入樣板：{template}')
            print(f'      來源資訊：{sidecar_path(template).name}')
            print(f'      SlotCommon commit = {info["slotcommon_commit"]}')
        else:
            print('\n（乾跑）加 --apply 才會寫入樣板。')
        return 0

    # --- 產生模式 ---
    if not template.is_file():
        raise SystemExit(
            f'找不到樣板：{template}\n'
            '這個專案還沒有樣板 → 照 SKILL.md 步驟 5 在編輯器手拖一次，\n'
            '再用 --seed 把它收成樣板，之後就不必再手拖。')

    data = lib.load_json(template)
    if not verify(data, root, f'樣板 {template.name}')['ok']:
        print('\n! 樣板跟本專案的 SlotCommon 對不上 —— 不要用它產生 prefab。')
        side = sidecar_path(template)
        if side.is_file():
            old = lib.load_json(side)
            now = source_fingerprint(root)
            print(f'  樣板取自 SlotCommon {old.get("slotcommon_commit")}'
                  f'（來源 prefab md5 {str(old.get("source_prefab_md5"))[:8]}…）')
            print(f'  本專案現在是   {now.get("slotcommon_commit")}'
                  f'（md5 {str(now.get("source_prefab_md5"))[:8]}…）')
        print('  → 照 SKILL.md 步驟 5 手拖一份新的，再用 --seed 更新樣板（一次就好）。')
        return 1

    out = Path(args.out).resolve() if args.out else bundle / 'Prefab' / f'{args.name}.prefab'
    meta = out.with_name(out.name + '.meta')
    log = []
    data = rename(data, args.name, log)

    if out.is_file():
        log.append(f'[覆蓋] {out.name} 已存在 —— 裡面的 override（換過的圖、spin 參數）會被清掉，'
                   '請確認要重來')
    keep_uuid = lib.load_json(meta)['uuid'] if meta.is_file() else None
    mdata = lib.prefab_meta(keep_uuid)
    mdata['userData']['syncNodeName'] = args.name
    log.append(f'[{"沿用" if keep_uuid else "新配"}] {meta.name} uuid = {mdata["uuid"]}')

    print('\n== 動作 ==' if args.apply else '\n== 動作（乾跑，未寫入）==')
    print(f'  輸出：{out}')
    for m in log:
        print('  ' + m)
    if args.apply:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(lib.dump_json(data), encoding='utf-8')
        meta.write_text(lib.dump_json(mdata), encoding='utf-8')
        print(f'\n已寫入 {out}')
        print('下一步：步驟 6（replace-atlas-sprites）換圖、步驟 7（set_spin_button.py）設 spine。')
    else:
        print('\n（乾跑）確認以上沒問題後，加 --apply 實際執行。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
