---
name: flow-diagram-builder
description: 製作可編輯、彩色分層的互動式程式流程圖（單一離線 HTML）。當使用者要為某專案的程式流程 / 架構 / 狀態機 / 資料流畫圖，或要在現有流程圖加子圖 / 節點 / 📋 註記時使用。產出多分頁可編輯 HTML；先讀真實程式碼，依固定配色與線段語義繪製，並以 node 驗證。
---

# 流程圖製作 agent — 互動式可編輯流程圖

## 何時用
- 為任何專案的「程式流程 / 架構 / 狀態機 / 資料流」畫一張**可編輯、彩色分層**的流程圖。
- 在既有流程圖(`flow-diagram.html`)新增子圖、節點、或 📋 規格 / 行為註記。

## 產出
**單一自包含 HTML**(離線、免安裝、免網路):多分頁子圖、拖曳 / 雙擊改字 / 換線色 / 虛線 / 連線、localStorage 自動存、匯出 JSON、下載可編輯 HTML。
引擎範本:同資料夾的 **`flow-diagram-template.html`**(直接複製即用)。配色與資料格式規範見 **`RULES.md`**。

## 鐵則（務必遵守）
1. **先讀真實程式碼** — 節點 / 箭頭只反映實際存在的檔案、函式、事件、狀態轉換。**嚴禁憑印象捏造**。
   - 狀態機:用 `grep -rn "setState\|\.notify\|onEnterState" <目標目錄>` 抓**真正的**轉換,每條箭頭都要對得上一行程式。
   - 節點 `sub` 盡量帶**真實 `檔案:行號`** 或函式名,方便回查。
2. **節點顏色 = 架構層級;線段顏色 = 關係語義** — 一律照 `RULES.md` 的表,不憑感覺上色。
3. **一張子圖一個主題**(主流程 / 某段細節 / 某台狀態機),用分頁區隔;細節用 **📋 註記節點**旁註,不塞進流程。
4. **完成後跑驗證腳本**(見下),確認無重複 id、無斷頭箭頭。
5. 規模隨需求:小需求幾個節點即可;大架構才多子圖。

## 製作流程
1. 複製 `flow-diagram-template.html` → 目標位置(例:`docs/flow-diagram.html`)。改 `<title>` 與 `LS_KEY`(每專案給不同字串,避免 localStorage 衝突)。
2. 讀程式碼,列出要畫的節點(模組 / 狀態)與它們的關係(誰呼叫誰、什麼事件、狀態怎麼轉)。
3. 編輯 HTML 內 `/*DATA_START*/ … /*DATA_END*/` 的 `diagrams` 陣列(schema 見 RULES.md);或直接在瀏覽器拖拉編輯後「下載可編輯 HTML」。
4. 配色照 RULES.md:節點看層級、線段看語義;**主流程實線、次要虛線**;每張圖填 `desc`(顯示在分頁下方說明列,寫該圖線色語義)。
5. 規格 / 數值 / 行為說明 → 加 **📋 註記節點**(`layer:"external"` 灰、title 以 `📋` 開頭),以 **dashed 灰線**連到相關節點,內容取自真實程式碼。
6. 跑驗證腳本。

## 驗證腳本（必跑）
```bash
node -e '
const fs=require("fs");
const html=fs.readFileSync("docs/flow-diagram.html","utf8");   // 改成你的路徑
const data=eval("("+html.match(/\/\*DATA_START\*\/([\s\S]*?)\/\*DATA_END\*\//)[1]+")");
data.diagrams.forEach(dg=>{
  const ids=new Set(dg.nodes.map(n=>n.id));
  const bad=dg.edges.filter(e=>!ids.has(e.from)||!ids.has(e.to));
  console.log(`[${dg.id}] 節點:${dg.nodes.length}(重複:${dg.nodes.length-ids.size}) 箭頭:${dg.edges.length} 斷頭:${bad.length?bad.map(e=>e.from+"->"+e.to).join(","):"無"}`);
});'
```
通過標準:**無重複 id、無斷頭箭頭**(from/to 都存在)。

## 新增子圖 / 註記節點
- 在 `diagrams` 陣列**尾端 append** `{id,name,desc,nodes,edges}`(`id` 唯一)。
- 引擎的 `load()` 會**依 id 自動對齊** INITIAL_DATA 與使用者本機檔:補新子圖、**既有圖的新節點 / 新箭頭**、缺少的 `desc`(保留使用者既有位置)。
- 所以加完內容後,使用者只要**重新整理**就會看到(`file://` 建議 Ctrl+Shift+R),**不必清快取 / 重設**。

## 排版建議
- 由上而下流動;主幹置中;旁支 / 註記放兩側。
- **避免直線穿過其他節點**(引擎畫直線,會重疊)— 必要時加中繼節點或走對角。
- 節點寬約 `212`,垂直間距約 `110–130`;世界尺寸預設 `1620×1160`(可在 CSS / svg width-height 調)。

## 跨專案使用
見 `README.md`。整個資料夾可複製到任何專案的 `.claude/skills/`,或 `~/.claude/skills/`(全域可用)。
