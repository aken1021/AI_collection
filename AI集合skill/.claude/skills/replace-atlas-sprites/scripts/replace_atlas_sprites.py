#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
用 Atlas 資料夾裡的新圖，替換 Cocos prefab / scene 中「同名」舊圖的 SpriteFrame 引用。
會涵蓋 cc.Sprite 的 _spriteFrame，以及 script 元件上任何 SpriteFrame property
（例如 clickedSpriteFrame、originalSprietFrame）。

★ 重點：兩種資產結構要用不同做法 ★
  A. 「自己擁有節點」的 prefab / scene（沒有 cc.PrefabInstance）：
     直接把展開資料裡的 base UUID 換掉即可。
  B. 「巢狀 prefab 實例」（檔案裡有 cc.PrefabInstance，節點來自另一個來源 prefab）：
     直接改展開值【無效】，Cocos 存檔時會依「來源 prefab + override」還原。
     必須在該 PrefabInstance 的 propertyOverrides 裡新增
     CCPropertyOverrideInfo + cc.TargetInfo，才會真正生效。
  本腳本會自動偵測並對兩種結構分別處理；同一份檔案可同時存在兩種情況。

對照方式：以「檔名」對應。對 Atlas 內每張圖，找專案裡同名舊圖 .meta 取得舊 base UUID，
再對應到新圖 base UUID。只要新舊圖 subMeta id 一致（Cocos 依內容產生，通常一致），
換掉 36 碼 base UUID、保留 @<subId> 後綴即可。

★ 換圖後還要同步 cc.UITransform 的 contentSize ★
  cc.Sprite 的 _spriteFrame 是 @serializable 欄位，反序列化【不走 setter】，
  所以 _applySpriteFrame -> _applySpriteSize 在執行期從未被呼叫
  （engine/cocos/2d/components/sprite.ts：setter 在 215、_applySpriteSize 在 629/715）。
  而 _resized() 開頭就 `if (!EDITOR) return`（同檔 646）。因此：
    - build 後：sizeMode=RAW/TRIMMED 都【不會】自動套用新圖尺寸，
      contentSize 停在舊圖尺寸 -> 新圖被縮著畫。
    - 編輯器裡：__preload() 會呼叫 _resized()，一發現 contentSize 與期望不符，
      就把 _sizeMode 偷偷改成 CUSTOM（不慎存檔就固化）。
  原本沒問題是因為來源 prefab 的 contentSize 本來就等於舊圖尺寸；換圖破壞了這個不變式。
  所以換完圖必須依來源的 sizeMode 補上 contentSize：
    RAW     -> 新圖 .meta subMeta f9941 的 rawWidth/rawHeight（= spriteFrame.originalSize）
    TRIMMED -> 同處的 width/height（= spriteFrame.rect，trim 後）
    CUSTOM  -> 不動（那是刻意設計的尺寸）
  要關掉這段用 --no-content-size。

用法：
  # 先乾跑看看會改什麼
  python replace_atlas_sprites.py --atlas <新圖資料夾> --targets <a.prefab> [<b.scene> ...]
  # 確認無誤後實際寫入
  python replace_atlas_sprites.py --atlas <新圖資料夾> --targets <a.prefab> --apply

  [--search-root assets]  搜尋同名舊圖的根目錄，預設 assets

★ 執行前務必先關閉 Cocos Editor（或至少關掉該 prefab 分頁），
  否則編輯器存檔會覆蓋腳本的修改。改完再開編輯器並重新載入。
"""
import argparse, glob, json, os, sys

def load(p):  return json.load(open(p, encoding="utf-8"))
def base_uuid(meta): return load(meta)["uuid"]
def sub_ids(meta):   return set(load(meta).get("subMetas", {}).keys())

def sprite_frame_meta(meta):
    """新圖 .meta 的 spriteFrame 尺寸資訊（供 contentSize 用）。
    rawWidth/rawHeight 就是 spriteFrame.originalSize；width/height 是 trim 後的 rect。"""
    d = load(meta)
    f = (d.get("subMetas") or {}).get("f9941") or {}
    u = f.get("userData") or f
    raw = (u.get("rawWidth"), u.get("rawHeight"))
    trim = (u.get("width"), u.get("height"))
    return {"raw": raw if None not in raw else None,
            "trim": trim if None not in trim else None,
            "imported": bool(d.get("imported"))}

def build_name_map(atlas_dir, search_root):
    """回傳 {舊base: 新base}, {舊base: 檔名}, {新base: 尺寸資訊}, {舊base: 尺寸資訊}, warnings
    舊圖尺寸是用來判斷「CUSTOM 其實是不是該跟著圖」的依據，見 wanted_size()。"""
    old2new, names, new_size, old_size, warns = {}, {}, {}, {}, []
    for f in sorted(glob.glob(os.path.join(atlas_dir, "*.png.meta"))):
        name = os.path.basename(f)[:-len(".png.meta")]
        nb, nsub = base_uuid(f), sub_ids(f)
        info = sprite_frame_meta(f)
        info["name"] = name
        new_size[nb] = info
        olds = [m for m in glob.glob(os.path.join(search_root, "**", name + ".png.meta"), recursive=True)
                if os.path.abspath(os.path.dirname(m)) != os.path.abspath(atlas_dir)]
        if not olds:
            warns.append(f"[跳過] {name}：專案內找不到同名舊圖")
            continue
        for om in olds:
            ob, osub = base_uuid(om), sub_ids(om)
            if ob == nb:
                continue
            if osub != nsub:
                warns.append(f"[警告] {name}：新舊 subMeta id 不一致，仍以 base UUID 對應，請人工確認")
            old2new[ob] = nb
            names[ob] = name
            oi = sprite_frame_meta(om)
            oi["name"] = name
            old_size[ob] = oi
    return old2new, names, new_size, old_size, warns

# ---------------------------------------------------------------- contentSize

RAW, TRIMMED, CUSTOM = 2, 1, 0
SIZEMODE_NAME = {0: "CUSTOM", 1: "TRIMMED", 2: "RAW"}

def _prefab_uuid_index():
    """{prefab uuid: prefab 檔路徑}，用來從 cc.PrefabInfo.asset 找回來源檔。"""
    idx = {}
    for m in glob.glob(os.path.join("assets", "**", "*.prefab.meta"), recursive=True):
        try:
            idx[base_uuid(m)] = m[:-len(".meta")]
        except Exception:
            pass
    return idx

def build_sprite_index(arr, seen=None, idx=None):
    """遞迴走 cc.PrefabInfo.asset 指到的來源 prefab，
    建 {cc.Sprite 的 fileId: {sizeMode, ut(同節點 UITransform 的 fileId), name}}。
    支援多層巢狀（override 的 localID 可能有多段）。"""
    if idx is None:
        idx = _prefab_uuid_index()
    if seen is None:
        seen = set()
    out = {}
    srcs = set()
    for o in arr:
        if isinstance(o, dict) and o.get("__type__") == "cc.PrefabInfo":
            asset = o.get("asset")
            if isinstance(asset, dict) and asset.get("__uuid__"):
                srcs.add(asset["__uuid__"])
    for u in srcs:
        if u in seen:
            continue
        seen.add(u)
        p = idx.get(u)
        if not p or not os.path.exists(p):
            continue
        try:
            sub = load(p)
        except Exception:
            continue
        out.update(_sprite_index_of(sub))
        out.update(build_sprite_index(sub, seen, idx))
    return out

def _sprite_index_of(arr):
    """單一份 prefab/scene 裡的 cc.Sprite 索引。"""
    node_of = {}
    for i, o in enumerate(arr):
        if isinstance(o, dict) and o.get("__type__") == "cc.Node":
            for c in (o.get("_components") or []):
                if isinstance(c, dict) and "__id__" in c:
                    node_of[c["__id__"]] = i
    out = {}
    for i, o in enumerate(arr):
        if not isinstance(o, dict) or o.get("__type__") != "cc.Sprite":
            continue
        fid = comp_fileid(arr, o)
        if not fid:
            continue
        ni = node_of.get(i)
        ut, cs = None, None
        if ni is not None:
            for c in (arr[ni].get("_components") or []):
                comp = arr[c["__id__"]]
                if isinstance(comp, dict) and comp.get("__type__") == "cc.UITransform":
                    ut = comp_fileid(arr, comp)
                    s = comp.get("_contentSize") or {}
                    cs = (s.get("width"), s.get("height"))
        out[fid] = {"sizeMode": o.get("_sizeMode"), "ut": ut, "cs": cs,
                    "sf": (o.get("_spriteFrame") or {}).get("__uuid__")
                          if isinstance(o.get("_spriteFrame"), dict) else None,
                    "name": str(arr[ni].get("_name")) if ni is not None else "?"}
    return out

def _by_raw(info):
    return (info.get("raw"), None, "") if info.get("raw") else (None, "新圖 .meta 沒有 rawWidth/rawHeight", "")

def _by_trim(info):
    if not info.get("imported"):
        return None, "新圖 .meta 尚未匯入（imported:false），trim 值不可信，請先讓 Cocos 匯入再跑", ""
    return (info.get("trim"), None, "") if info.get("trim") else (None, "新圖 .meta 沒有 trim 後的 width/height", "")

def wanted_size(sizemode, info, old_info=None, base_cs=None, strict_custom=False):
    """依 sizeMode 決定 contentSize。回傳 ((w,h), None, 備註) 或 (None, 不能做的原因, "")。

    CUSTOM 的處理：SlotCommon 有些節點被設成 CUSTOM，但 contentSize 剛好等於舊圖的
    rawSize / trim rect —— 那表示它的意圖本來就是「跟著圖」，只是 sizeMode 沒設對
    （共用模組不方便改，所以在這裡補救）。反之，contentSize 與圖尺寸無關的才是
    真正刻意的 CUSTOM，一定不能動。判定條件很嚴格，誤判機率低；
    要完全不碰 CUSTOM 就加 --strict-custom。
    """
    if sizemode == RAW:
        return _by_raw(info)
    if sizemode == TRIMMED:
        wh, why, _ = _by_trim(info)
        return wh, (f"TRIMMED 但{why}" if why else None), ""
    if sizemode == CUSTOM:
        if strict_custom:
            return None, "CUSTOM", ""
        if not old_info or not base_cs or None in base_cs:
            return None, "CUSTOM", ""
        cs = tuple(base_cs)
        # raw 優先：舊圖 raw==trim 時無從區分意圖，而 raw（不裁切）才是按鈕類的慣例
        if old_info.get("raw") and cs == tuple(old_info["raw"]):
            wh, why, _ = _by_raw(info)
            return wh, why, "CUSTOM→raw"
        if old_info.get("trim") and cs == tuple(old_info["trim"]):
            wh, why, _ = _by_trim(info)
            return wh, (f"CUSTOM 疑似 TRIMMED 但{why}" if why else None), "CUSTOM→trim"
        return None, "CUSTOM", ""
    return None, f"sizeMode={sizemode} 非預期值", ""

def _size_val(wh):
    return {"__type__": "cc.Size", "width": wh[0], "height": wh[1]}

def comp_fileid(a, comp):
    pf = comp.get("__prefab")
    return a[pf["__id__"]].get("fileId") if isinstance(pf, dict) else None

def is_spriteframe_val(v):
    return isinstance(v, dict) and v.get("__expectedType__") == "cc.SpriteFrame" and v.get("__uuid__")

def process_file(path, old2new, names, apply, new_size=None, do_cs=True,
                 old_size=None, strict_custom=False):
    a = load(path)
    if not isinstance(a, list):
        return 0, [f"[跳過] {path} 不是資產陣列格式"]
    new_size = new_size or {}
    old_size = old_size or {}
    new2old = {nb: ob for ob, nb in old2new.items()}
    logs = []
    prefab_instances = [o for o in a if isinstance(o, dict) and o.get("__type__") == "cc.PrefabInstance"]

    # 每個 component 找出它所屬的 PrefabInstance（若有）。單層情況：整份檔通常只有一個實例。
    # 這裡以「檔案是否含 PrefabInstance」+「component 有 __prefab.fileId」判斷該 comp 是否來自巢狀來源。
    changed = 0

    # ---- 情況 B：巢狀 prefab 實例 → 產生 override ----
    for pi in prefab_instances:
        overrides = pi.setdefault("propertyOverrides", [])
        existing = set()
        for ref in overrides:
            ov = a[ref["__id__"]]
            ti = ov.get("targetInfo", {})
            tinfo = a[ti["__id__"]] if isinstance(ti, dict) and "__id__" in ti else None
            lid = tuple(tinfo.get("localID", [])) if isinstance(tinfo, dict) else ()
            existing.add((lid, tuple(ov.get("propertyPath", []))))

        for comp in list(a):
            if not isinstance(comp, dict):
                continue
            fid = comp_fileid(a, comp)
            if not fid:
                continue
            for prop, val in list(comp.items()):
                if not is_spriteframe_val(val):
                    continue
                b, _, suf = val["__uuid__"].partition("@")
                if b not in old2new:
                    continue
                key = ((fid,), (prop,))
                if key in existing:
                    continue
                newu = old2new[b] + ("@" + suf if suf else "")
                ti_idx = len(a); a.append({"__type__": "cc.TargetInfo", "localID": [fid]})
                ov_idx = len(a); a.append({
                    "__type__": "CCPropertyOverrideInfo",
                    "targetInfo": {"__id__": ti_idx},
                    "propertyPath": [prop],
                    "value": {"__uuid__": newu, "__expectedType__": "cc.SpriteFrame"},
                })
                overrides.append({"__id__": ov_idx})
                existing.add(key)
                changed += 1
                logs.append(f"  [override] {names[b]:28s} {prop:20s} -> {newu}")

    # ---- 情況 A：非實例（或實例外的一般節點）→ 直接替換展開 base UUID ----
    # 只有在【沒有 PrefabInstance】時才做全域 base UUID 取代，避免動到會被 override 機制還原的值。
    if not prefab_instances:
        txt = json.dumps(a, ensure_ascii=False, indent=2)
        for ob, nb in old2new.items():
            c = txt.count(ob)
            if c:
                txt = txt.replace(ob, nb)
                changed += c
                logs.append(f"  [直接替換] {names[ob]:28s} {ob} -> {nb}  ({c} 處)")
        a = json.loads(txt)

    # ---- 換圖後同步 contentSize（理由見檔頭）----
    if do_cs and new_size:
        # sizeMode 真值 = 來源 prefab + _sizeMode override。
        # 【不要】拿本檔展開值覆蓋：展開值只是快取（Cocos 依「來源 + override」還原），
        # 而且很容易被編輯器的 _resized() 汙染成 CUSTOM —— 那正是本段要修的 bug 留下的痕跡。
        # 展開值只用來補來源查不到的項，以及來源缺 ut 時當 fallback。
        smidx = build_sprite_index(a)
        for k, v in _sprite_index_of(a).items():
            if k not in smidx:
                smidx[k] = v
                continue
            if not smidx[k].get("ut"):
                smidx[k]["ut"] = v.get("ut")
            if not smidx[k].get("cs"):
                smidx[k]["cs"] = v.get("cs")
            if smidx[k].get("sizeMode") != v.get("sizeMode"):
                logs.append(
                    f"  [注意] {v['name']:24s} 展開值 sizeMode="
                    f"{SIZEMODE_NAME.get(v.get('sizeMode'), v.get('sizeMode'))}"
                    f" 與來源 {SIZEMODE_NAME.get(smidx[k].get('sizeMode'), smidx[k].get('sizeMode'))}"
                    f" 不符（展開值多半是被 _resized() 汙染的殘留），依來源處理")
        for pi in prefab_instances:
            for ref in pi.get("propertyOverrides", []):
                ov = a[ref["__id__"]]
                if ov.get("propertyPath") != ["_sizeMode"]:
                    continue
                ti = ov.get("targetInfo", {})
                tinfo = a[ti["__id__"]] if isinstance(ti, dict) and "__id__" in ti else None
                lid = (tinfo or {}).get("localID") or []
                if lid and lid[-1] in smidx:
                    smidx[lid[-1]]["sizeMode"] = ov.get("value")

        def target_for(newu):
            nb = (newu or "").split("@")[0]
            return new_size.get(nb)

        if prefab_instances:
            # 情況 B：contentSize 也要走 override
            for pi in prefab_instances:
                overrides = pi.setdefault("propertyOverrides", [])
                def cs_entries():
                    for ref in overrides:
                        ov = a[ref["__id__"]]
                        ti = ov.get("targetInfo", {})
                        tinfo = a[ti["__id__"]] if isinstance(ti, dict) and "__id__" in ti else None
                        yield ov, list((tinfo or {}).get("localID") or [])
                sf_targets = [(ov, lid) for ov, lid in cs_entries()
                              if lid and ov.get("propertyPath") == ["_spriteFrame"]]
                for ov, lid in sf_targets:
                    fid = lid[-1]
                    d = smidx.get(fid)
                    if not d:
                        continue                      # 不是 cc.Sprite（script 屬性等）
                    val = ov.get("value") or {}
                    info = target_for(val.get("__uuid__") if isinstance(val, dict) else None)
                    if not info:
                        continue
                    newu = val.get("__uuid__") if isinstance(val, dict) else None
                    old_info = old_size.get(new2old.get((newu or "").split("@")[0]))
                    wh, why, note = wanted_size(d.get("sizeMode"), info, old_info,
                                                d.get("cs"), strict_custom)
                    if wh is None:
                        if why != "CUSTOM":
                            logs.append(f"  [contentSize 略過] {d['name']:24s} {why}")
                        continue
                    if not d.get("ut"):
                        logs.append(f"  [contentSize 略過] {d['name']:24s} 同節點找不到 cc.UITransform")
                        continue
                    ut_lid = lid[:-1] + [d["ut"]]
                    hit = None
                    for ov2, lid2 in cs_entries():
                        if lid2 == ut_lid and ov2.get("propertyPath") == ["_contentSize"]:
                            hit = ov2
                    if hit is not None:
                        cur = hit.get("value") or {}
                        if (cur.get("width"), cur.get("height")) == tuple(wh):
                            continue
                        hit["value"] = _size_val(wh)
                    else:
                        ti_idx = len(a); a.append({"__type__": "cc.TargetInfo", "localID": ut_lid})
                        ov_idx = len(a); a.append({
                            "__type__": "CCPropertyOverrideInfo",
                            "targetInfo": {"__id__": ti_idx},
                            "propertyPath": ["_contentSize"],
                            "value": _size_val(wh),
                        })
                        overrides.append({"__id__": ov_idx})
                    changed += 1
                    mode = note or SIZEMODE_NAME.get(d.get("sizeMode"), "?")
                    logs.append(f"  [contentSize] {d['name']:24s} "
                                f"{mode:11s} -> {wh[0]}x{wh[1]}")
        else:
            # 情況 A：直接改同節點 cc.UITransform
            node_of = {}
            for i, o in enumerate(a):
                if isinstance(o, dict) and o.get("__type__") == "cc.Node":
                    for c in (o.get("_components") or []):
                        if isinstance(c, dict) and "__id__" in c:
                            node_of[c["__id__"]] = i
            for i, o in enumerate(a):
                if not isinstance(o, dict) or o.get("__type__") != "cc.Sprite":
                    continue
                sf = o.get("_spriteFrame")
                info = target_for(sf.get("__uuid__") if isinstance(sf, dict) else None)
                if not info:
                    continue
                name = str(a[node_of[i]].get("_name")) if i in node_of else "?"
                ut = None
                for c in (a[node_of[i]].get("_components") or []):
                    comp = a[c["__id__"]]
                    if isinstance(comp, dict) and comp.get("__type__") == "cc.UITransform":
                        ut = comp
                # 此時圖已換成新的，但 contentSize 還是舊值 —— 正好是判斷 CUSTOM 意圖的依據
                base_cs = None
                if ut is not None:
                    s = ut.get("_contentSize") or {}
                    base_cs = (s.get("width"), s.get("height"))
                newu = sf.get("__uuid__") if isinstance(sf, dict) else None
                old_info = old_size.get(new2old.get((newu or "").split("@")[0]))
                wh, why, note = wanted_size(o.get("_sizeMode"), info, old_info,
                                            base_cs, strict_custom)
                if wh is None:
                    if why != "CUSTOM":
                        logs.append(f"  [contentSize 略過] {name:24s} {why}")
                    continue
                if ut is None:
                    logs.append(f"  [contentSize 略過] {name:24s} 同節點找不到 cc.UITransform")
                    continue
                cur = ut.get("_contentSize") or {}
                if (cur.get("width"), cur.get("height")) == tuple(wh):
                    continue
                ut["_contentSize"] = _size_val(wh)
                changed += 1
                mode = note or SIZEMODE_NAME.get(o.get("_sizeMode"), "?")
                logs.append(f"  [contentSize] {name:24s} {mode:11s} -> {wh[0]}x{wh[1]}")

    if changed and apply:
        with open(path, "w", encoding="utf-8") as fp:
            json.dump(a, fp, ensure_ascii=False, indent=2)
    # 驗證 JSON（用 dumps 後可解析即可）
    if changed:
        json.loads(json.dumps(a, ensure_ascii=False))
    return changed, logs

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--atlas", required=True)
    ap.add_argument("--targets", required=True, nargs="+")
    ap.add_argument("--search-root", default="assets")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--no-content-size", action="store_true",
                    help="不要在換圖後同步 cc.UITransform 的 contentSize（預設會同步，理由見檔頭）")
    ap.add_argument("--strict-custom", action="store_true",
                    help="完全不碰 sizeMode=CUSTOM 的節點。預設會處理「contentSize 剛好等於舊圖尺寸」"
                         "的 CUSTOM（那種其實是該跟著圖、只是 sizeMode 沒設對），報告標為 CUSTOM→raw/trim")
    args = ap.parse_args()

    old2new, names, new_size, old_size, warns = build_name_map(args.atlas, args.search_root)
    print(f"名稱對照（舊→新）：{len(old2new)} 組")
    if args.no_content_size:
        print("※ --no-content-size：只換圖，不同步 contentSize")
    elif args.strict_custom:
        print("※ --strict-custom：sizeMode=CUSTOM 的節點一律不動")

    total = 0
    for t in args.targets:
        if not os.path.exists(t):
            warns.append(f"[跳過] 目標檔不存在：{t}")
            continue
        print(f"\n目標：{t}")
        c, logs = process_file(t, old2new, names, args.apply,
                               new_size=new_size, do_cs=not args.no_content_size,
                               old_size=old_size, strict_custom=args.strict_custom)
        for l in logs:
            print(l)
        print(f"  小計：{c} 處")
        total += c

    print(f"\n合計：{total} 處")
    if warns:
        print("\n訊息：")
        for w in warns:
            print("  " + w)
    if not args.apply:
        print("\n(乾跑模式，未寫入。確認無誤後加 --apply)")
    print("\n★ 記得先關閉 Cocos Editor 再執行；改完重開編輯器並重新載入 prefab。")

if __name__ == "__main__":
    sys.exit(main())
