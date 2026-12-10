# -*- coding: utf-8 -*-
"""通用 slot 規格書產生引擎：讀『區塊式 JSON』→ 產出 house 風格多分頁 Excel。
與遊戲無關，任何 slot 皆可用。用法：
    python spec_gen.py <data.json> [out.xlsx]
data.json 結構：
{
  "meta": {"game": "...", "ncol": 9},                 # 可省略
  "sheets": [
    {"name": "JP GAME", "blocks": [
        {"t":"title",   "text": "JP GAME - 聚寶盆"},
        {"t":"note",    "text": "..."},                # ※ 灰字小註（含『參考圖』會上藍底）
        {"t":"sub",     "text": "玩法規則"},            # ■ 小標
        {"t":"bullets", "items": ["...","..."]},        # ◎ 條列（含數值關鍵字→黃底）
        {"t":"table",   "headers":[...], "rows":[[...]]},
        {"t":"steps",   "items":[{"step":"步驟1","desc":"..."}]},  # 分鏡：步驟|內容|參考圖
        {"t":"image",   "text": "主遊戲畫面"},          # 🖼【需編導提供參考圖】
        {"t":"spacer"}
    ]}
  ]
}
規則：數值（賠率/機率/獎金/次數/押注）一律寫『由企劃/數值團隊提供』(黃底)；
      畫面一律用 image 或在備註寫『需編導提供參考圖』(藍底)。
"""
import os, sys, json
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

CJK = "Microsoft JhengHei"
NAVY="0F172A"; SUBBG="E2E8F0"; HEAD="2563EB"; ALT="F8FAFC"; YEL="FEF3C7"; BLUE="DBEAFE"; WHITE="FFFFFF"
thin = Side(style="thin", color="C7D0DD")
BORD = Border(left=thin,right=thin,top=thin,bottom=thin)
def F(sz=10,b=False,c="1E293B"): return Font(name=CJK,size=sz,bold=b,color=c)
def FILL(h): return PatternFill("solid",fgColor=h)
def AL(h="left",v="center",wrap=True): return Alignment(horizontal=h,vertical=v,wrap_text=wrap)
def needimg(s): return isinstance(s,str) and (("編導" in s) or ("參考圖" in s))
def needval(s): return isinstance(s,str) and (("企劃" in s) or ("數值團隊" in s) or ("TBD" in s) or ("待確認" in s) or ("待補" in s))
def _wlen(s): return sum(2 if ord(ch)>127 else 1 for ch in str(s))

def render(ws, blocks, NCOL=9):
    ws.sheet_view.showGridLines = False
    r = 1
    for blk in blocks:
        t = blk.get("t")
        if t == "title":
            ws.cell(r,1,blk.get("text","")).font=F(15,True,WHITE)
            ws.merge_cells(start_row=r,start_column=1,end_row=r,end_column=NCOL)
            for c in range(1,NCOL+1): ws.cell(r,c).fill=FILL(NAVY); ws.cell(r,c).alignment=AL()
            ws.row_dimensions[r].height=28; r+=1
        elif t == "sub":
            ws.cell(r,1,"■ "+blk.get("text","")).font=F(12,True,NAVY)
            ws.merge_cells(start_row=r,start_column=1,end_row=r,end_column=NCOL)
            for c in range(1,NCOL+1): ws.cell(r,c).fill=FILL(SUBBG); ws.cell(r,c).alignment=AL()
            ws.row_dimensions[r].height=22; r+=1
        elif t == "bullets":
            for it in blk.get("items",[]):
                it = "" if it is None else str(it)
                if not it.strip(): continue
                txt = it if it[:1] in "◎◆-˙•※" else "◎ "+it
                cell=ws.cell(r,1,txt); cell.font=F(10.5); cell.alignment=AL(v="top")
                ws.merge_cells(start_row=r,start_column=1,end_row=r,end_column=NCOL)
                if needval(it): cell.fill=FILL(YEL)
                ws.row_dimensions[r].height=max(18, 16*(1+_wlen(txt)//(NCOL*7)))
                r+=1
        elif t == "note":
            txt=blk.get("text",""); cell=ws.cell(r,1,"※ "+txt); cell.font=F(9,False,"64748B"); cell.alignment=AL(v="top")
            ws.merge_cells(start_row=r,start_column=1,end_row=r,end_column=NCOL)
            if needimg(txt): cell.fill=FILL(BLUE)
            ws.row_dimensions[r].height=max(16,16*(1+_wlen(txt)//(NCOL*8))); r+=1
        elif t == "image":
            cell=ws.cell(r,1,"🖼 【需編導提供參考圖】 "+blk.get("text","")); cell.font=F(10,False,"1D4ED8")
            ws.merge_cells(start_row=r,start_column=1,end_row=r,end_column=NCOL)
            cell.fill=FILL(BLUE); cell.alignment=AL(v="center"); ws.row_dimensions[r].height=24; r+=1
        elif t == "table":
            heads=blk.get("headers",[]); nc=max(len(heads),1)
            for c,h in enumerate(heads,1):
                cell=ws.cell(r,c,h); cell.font=F(10.5,True,WHITE); cell.fill=FILL(HEAD); cell.alignment=AL("center"); cell.border=BORD
            ws.row_dimensions[r].height=20; r+=1
            for i,row in enumerate(blk.get("rows",[])):
                for c in range(nc):
                    v = row[c] if c<len(row) else ""
                    cell=ws.cell(r,c+1,v); cell.font=F(10); cell.alignment=AL(v="top"); cell.border=BORD
                    if i%2==1: cell.fill=FILL(ALT)
                    if needval(v): cell.fill=FILL(YEL)
                    if needimg(v): cell.fill=FILL(BLUE)
                maxw=max((_wlen(row[c] if c<len(row) else "") for c in range(nc)), default=10)
                ws.row_dimensions[r].height=max(18,16*(1+maxw//40)); r+=1
        elif t == "steps":
            for c,h in enumerate(["步驟","內容","參考圖"],1):
                cell=ws.cell(r,c,h); cell.font=F(10.5,True,WHITE); cell.fill=FILL(HEAD); cell.alignment=AL("center"); cell.border=BORD
            r+=1
            for i,it in enumerate(blk.get("items",[])):
                ws.cell(r,1,it.get("step","")).font=F(10,True); ws.cell(r,1).alignment=AL("center","top"); ws.cell(r,1).border=BORD
                cdesc=ws.cell(r,2,it.get("desc","")); cdesc.font=F(10); cdesc.alignment=AL(v="top")
                ws.merge_cells(start_row=r,start_column=2,end_row=r,end_column=NCOL-1)
                for c in range(2,NCOL): ws.cell(r,c).border=BORD
                cimg=ws.cell(r,NCOL, it.get("img","需編導提供參考圖")); cimg.font=F(9,False,"1D4ED8"); cimg.fill=FILL(BLUE); cimg.alignment=AL("center","center"); cimg.border=BORD
                if i%2==1 and not needval(it.get("desc","")): cdesc.fill=FILL(ALT)
                if needval(it.get("desc","")): cdesc.fill=FILL(YEL)
                ws.row_dimensions[r].height=max(20,16*(1+_wlen(it.get("desc",""))//((NCOL-2)*7))); r+=1
        elif t == "spacer":
            ws.row_dimensions[r].height=6; r+=1
    ws.column_dimensions["A"].width=14
    for c in range(2,NCOL+1):
        ws.column_dimensions[get_column_letter(c)].width=16

def main():
    if len(sys.argv) < 2:
        print("用法: python spec_gen.py <data.json> [out.xlsx]"); sys.exit(1)
    data_path = sys.argv[1]
    out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.splitext(data_path)[0] + ".xlsx"
    with open(data_path, "r", encoding="utf-8") as f:
        spec = json.load(f)
    ncol = int(spec.get("meta", {}).get("ncol", 9))
    sheets = spec.get("sheets", [])
    if not sheets:
        print("錯誤: data 內無 sheets"); sys.exit(1)
    wb = Workbook(); first=True
    for sh in sheets:
        ws = wb.active if first else wb.create_sheet()
        ws.title = str(sh.get("name","Sheet"))[:31]; first=False
        render(ws, sh.get("blocks", []), ncol)
    wb.save(out_path)
    print("WROTE", out_path, "| sheets:", len(wb.sheetnames))

if __name__ == "__main__":
    main()
