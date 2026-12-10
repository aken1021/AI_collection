# -*- coding: utf-8 -*-
"""檢查 spec data.json 結構是否正確、可被 spec_gen.py 安全產出。
用法： python validate.py <data.json>
檢查：sheets/blocks 結構、table 每列長度=headers、steps 欄位、未知區塊型別；
並提醒可能未標記的數值（裸數字賠率/獎金，建議改成『由企劃/數值團隊提供』）。"""
import sys, json, re

VALID = {"title","sub","bullets","table","steps","image","note","spacer"}
NUMHINT = re.compile(r"(賠率|odds|RTP|機率|獎金|彩金|倍|級距|門檻)", re.I)
# 特色關鍵字：出現在分頁名/標題時，提醒先做「存在性查證」(避免把框架支援誤當本遊戲有)
FEATURE_KEYS = re.compile(r"(特殊遊戲|免費遊戲|特色遊戲|FEATURE\s*GAME|FREE\s*GAME|FREE\s*SPIN|BONUS|JP|JACKPOT|彩金|收集|COLLECT|RE-?SPIN|PICK)", re.I)
# 已據實標註「未實作/待確認」的字眼 → 視為已查證，不再提醒
SETTLED = re.compile(r"(未實作|現況|查證|待企劃|待確認|框架支援)")
# 演出/表演相關分頁（用來提醒「停輪後表演」是否盤點完整）
PERF_SHEET = re.compile(r"(演出|表演|中獎|動畫|MAIN\s*GAME|主遊戲)", re.I)
def has_bare_number(s):
    return bool(re.search(r"\d", str(s)))

def main():
    if len(sys.argv) < 2:
        print("用法: python validate.py <data.json>"); sys.exit(1)
    try:
        spec = json.load(open(sys.argv[1], "r", encoding="utf-8"))
    except Exception as e:
        print("FAIL: JSON 無法解析 -", e); sys.exit(1)
    errs=[]; warns=[]; feats=[]; nsheet=0; nblk=0; has_perf=False
    sheets = spec.get("sheets")
    if not isinstance(sheets, list) or not sheets:
        print("FAIL: 缺少 sheets 陣列"); sys.exit(1)
    for si, sh in enumerate(sheets):
        nsheet+=1
        name = sh.get("name","?")
        if not sh.get("name"): errs.append("[sheet %d] 缺 name"%si)
        blocks = sh.get("blocks")
        if not isinstance(blocks, list) or not blocks:
            errs.append("[%s] 缺 blocks"%name); continue
        has_title = any(b.get("t")=="title" for b in blocks)
        if not has_title: warns.append("[%s] 沒有 title 區塊（建議每頁第一塊為 title）"%name)
        # 特色存在性查證提醒：分頁談到某特色，但未標『未實作/待確認』→ 提醒先確認本遊戲真有此特色
        sheet_txt = name + " " + " ".join(str(b.get("text","")) for b in blocks if b.get("t") in ("title","sub"))
        body_txt = " ".join(str(b.get("text","")) for b in blocks)
        if FEATURE_KEYS.search(sheet_txt) and not SETTLED.search(body_txt):
            feats.append(name)
        if PERF_SHEET.search(name) or PERF_SHEET.search(sheet_txt):
            has_perf = True
        for bi, b in enumerate(blocks):
            nblk+=1
            t=b.get("t")
            if t not in VALID:
                errs.append("[%s#%d] 未知區塊型別: %r"%(name,bi,t)); continue
            if t=="table":
                heads=b.get("headers",[])
                if not heads: errs.append("[%s#%d] table 缺 headers"%(name,bi))
                for ri,row in enumerate(b.get("rows",[])):
                    if len(row)!=len(heads):
                        errs.append("[%s#%d] table 第%d列長度 %d ≠ headers %d"%(name,bi,ri,len(row),len(heads)))
            if t=="bullets":
                for ri,it in enumerate(b.get("items",[])):
                    if not isinstance(it,str) or not it.strip():
                        errs.append("[%s#%d] bullets 第%d項應為非空字串"%(name,bi,ri))
            if t=="steps":
                for ri,it in enumerate(b.get("items",[])):
                    if "step" not in it: errs.append("[%s#%d] steps 第%d項缺 step"%(name,bi,ri))
                    if "desc" not in it: errs.append("[%s#%d] steps 第%d項缺 desc"%(name,bi,ri))
            # 數值提醒：bullets / table 內含『賠率/獎金…』關鍵字又有裸數字、且未標『由企劃』
            texts=[]
            if t=="bullets": texts=b.get("items",[])
            if t=="table": texts=[c for row in b.get("rows",[]) for c in row]
            for tx in texts:
                if NUMHINT.search(str(tx)) and has_bare_number(tx) and ("企劃" not in str(tx)) and ("數值團隊" not in str(tx)):
                    warns.append("[%s] 疑似未標記的數值：%s"%(name, str(tx)[:40]))
    print("結構：%d 分頁 / %d 區塊"%(nsheet,nblk))
    for w in warns[:40]: print("  ⚠", w)
    if len(warns)>40: print("  …(另有 %d 則提醒)"%(len(warns)-40))
    if feats:
        print("特色存在性查證（請逐頁確認對『本遊戲』有正面證據，而非僅框架/引擎支援）：")
        for f in feats:
            print("  ⚑ [%s] 需≥1 正面證據：①遊戲端有對應客製碼(extends FGBase/專屬資料夾·State)  ②場景特殊遊戲清單非空 或 有專屬場景·prefab·BGM  ③實際遊戲資料出現非零特殊遊戲狀態(sg_state≠0/sg_id 指向真實特色/開局宣告)。三者皆無 → 改標『框架支援，本遊戲未實作，待企劃確認』。"%f)
            print("     ✗ 不算證據：submodule 內有 FGBase/SpecialGameAgent/FreeGameTimeCtrl 等框架檔(每款都有)；設定檔殘留路徑(指向不存在的檔)。")
    # 停輪後表演盤點提醒
    if has_perf:
        print("停輪後表演盤點（對照程式，勿漏）：")
        print("  ⚐ 逐項確認『主遊戲停輪後表演』都已寫入：中獎連線/燈號、分級演出+滾分、中獎音效、特殊符號演出、")
        print("     飛行物/收集(銅錢→聚寶盆/鞭炮)、計量器/彩金累積與升級(分階段)、進特色/JP 前置轉場、押注門檻表演。")
        print("     找法：grep eventSingleWheelStopped|eventWheelStopped|WheelsAllStopped + fly|coin|collect|pot|GoldenPot|SymbolShow（別只搜主檔/別只搜 \"wild\"）。")
    else:
        print("  ⚠ 沒有〔演出/表演/中獎〕類分頁 → 建議補『演出說明』並盤點停輪後表演（見 RULES.md）。")
    for e in errs: print("  ✗", e)
    print("---")
    print("PASS：結構正確" if not errs else "FAIL：有 %d 個結構錯誤"%len(errs))
    sys.exit(0 if not errs else 1)

if __name__ == "__main__":
    main()
