---
inclusion: fileMatch
fileMatchPattern: ['docs/flow-diagram.html', 'docs/*flow*', 'docs/*diagram*']
---

# 流程圖製作規範（Flow Diagram Authoring Guide）

本檔規範本專案「程式流程圖」的**配色、線段語義、資料結構與製作流程**,讓日後新增的圖保持一致。
正式產物在 `docs/flow-diagram.html`(單一 HTML、離線可用、多分頁、可視覺編輯)。架構層級配色對應 [[structure]] 的三層;節點對應的程式請參 [[game]] / [[shared-modules]]。

## 工具一句話

`docs/flow-diagram.html` 是自包含的可編輯流程圖:單檔、免安裝、免網路。支援多張子圖(分頁切換)、拖曳/雙擊改字/單擊選取/連線/換線色/虛線切換/匯出 JSON/下載 HTML/重設;編輯自動存 localStorage。資料嵌在 `/*DATA_START*/ … /*DATA_END*/` 區塊,也可直接改原始碼。

## 節點顏色 = 架構層級(務必一致)

| layer | 顏色 | 邊框 / 底色 | 代表 |
|-------|------|-------------|------|
| `game` | 綠 | `#059669` / `#ecfdf5` | 遊戲 G1058(assets/Game,可改) |
| `slot` | 紫 | `#7c3aed` / `#f5f3ff` | 共用·Slot 框架(SlotModule/SlotCommon,禁改) |
| `common` | 藍 | `#2563eb` / `#eff6ff` | 共用·基礎設施(CommonModule/Common/0_Common,禁改) |
| `external` | 灰 | `#6b7280` / `#f3f4f6` | 外部(玩家 / 伺服器) |

> 節點顏色**只看它屬於哪一層**,不要按「感覺」上色。這樣一眼就能分出「綠=可改 / 紫藍=submodule 禁改」。

## 線段顏色 = 這條關係在做什麼

| 顏色 | hex | 語義 |
|------|-----|------|
| 橙 | `#ea580c` | 玩家請求 / 送出;**或**狀態機的循環、分支(語義隨圖,以線上文字為準) |
| 藍 | `#2563eb` | 資料流入 / 伺服器回應 |
| 紫 | `#7c3aed` | 框架引擎驅動 / 框架觸點(如 toShowAward、進特殊遊戲) |
| 綠 | `#059669` | 遊戲端邏輯 / 正常狀態流轉 |
| 紅 | `#dc2626` | 警示(備用) |
| 深灰(虛線) | `#64748b` | 次要關係:共享狀態讀寫、用工具、結構(extends)、斷線重連、退出 |
| (省略 color) | 線 `#94a3b8` / 字 `#475569` | 預設灰,未分類 |

選取高亮固定用 `#f59e0b`(金)。

## 線型規則

- **實線** = 主流程必經的一步。
- **虛線**(`dashed:true`) = 次要 / 旁支 / 讀寫共享狀態 / 結構關係 / 重連。
- **線與文字同色**(工具會自動套用),所以「換線色」即同時換字色。

## 規格 / 註記節點

要在圖旁標「數值規格 / 說明」而非流程狀態時,用**註記節點**:
- `layer: "external"`(灰色)以與流程狀態區分;`title` 前綴 `📋`。
- 用 **dashed 灰線**(`#64748b`)連到它所說明的節點,label 例如「規格 / 資料規格 / sg_map 欄位」。
- 內容取自真實程式碼(server 欄位 / 常數 / 時間),供回查。
- 已套用:`main`(總覽規格)、`anim`(數值規格)、`fgfsm`(小遊戲規格)、`wild`(數值規格)、`mggame`(sg_map 規格)。

## 資料結構(JSON Schema)

```jsonc
{ "diagrams": [
  { "id": "main",                    // 唯一,別重複
    "name": "主流程（按一次 Spin）",   // 顯示在分頁
    "desc": "本圖線色語義一句話",       // 顯示在分頁下方的說明列(可省略)
    "nodes": [
      { "id":"player", "x":60, "y":40,
        "layer":"external",          // game | slot | common | external
        "title":"👆 玩家按 Spin",
        "sub":"場景上的按鈕" }
    ],
    "edges": [
      { "from":"player", "to":"host",
        "label":"① 按下 Spin",
        "color":"#ea580c",           // 省略 = 預設灰
        "dashed":false }
    ] }
] }
```

## 製作流程(每次都照做)

1. **先讀真實程式碼**。節點/箭頭只能反映實際存在的檔案、函式、事件、轉換 —— **嚴禁憑印象捏造符號或流程**。
2. **node 的 `sub` 盡量帶真實 `file:line`** 或真實函式名(例:`receiveSpinData()` / `:167`),方便對照。
3. **狀態機要用 grep 抓真正的轉換**,不要猜:
   ```bash
   grep -rn "setState(FGState\.\|_fsm.setState\|eventXXX" assets/Game/Scripts/<目標>
   ```
   每條箭頭都應對得上一個真實 `setState()` / 事件。
4. **一張子圖一個主題**(主流程 / 某段動畫細節 / 某台狀態機),用分頁區隔,別全塞一張。
5. **配色照上表**;節點看層級、線段看語義 + 實線/虛線。同語義跨子圖盡量同色。
6. **版面**:由上而下流動;主幹置中;支援/旁支節點放兩側;**避免直線穿過其他節點**(straight line 會重疊)——必要時加中繼節點或走對角。節點寬約 `212`,垂直間距約 `110–130`,世界尺寸目前 `1620×1160`。
7. **完成後跑驗證腳本**(見下)。

## 驗證腳本(必跑)

```bash
node -e '
const fs=require("fs");
const html=fs.readFileSync("docs/flow-diagram.html","utf8");   // 用絕對路徑亦可
const m=html.match(/\/\*DATA_START\*\/([\s\S]*?)\/\*DATA_END\*\//);
const data=eval("("+m[1]+")");
data.diagrams.forEach(dg=>{
  const ids=new Set(dg.nodes.map(n=>n.id));
  const dup=dg.nodes.length-ids.size;
  const bad=dg.edges.filter(e=>!ids.has(e.from)||!ids.has(e.to));
  console.log(`[${dg.id}] 節點:${dg.nodes.length}(重複id:${dup}) 箭頭:${dg.edges.length} 斷頭:${bad.length?bad.map(e=>e.from+"->"+e.to).join(","):"無"}`);
});'
```

通過標準:**無重複 id、無斷頭箭頭**(from/to 都要存在)、每張圖節點/箭頭數與預期相符。

## 新增一張子圖

在 DATA 的 `diagrams` 陣列**尾端 append** 一個 `{id,name,desc,nodes,edges}`(`id` 唯一;`desc` 為該圖的線色語義說明,顯示在分頁下方說明列)。
工具的 `load()` 會**依 id 自動對齊** INITIAL_DATA 與使用者本機既有檔:補上新子圖、**既有圖裡的新節點 / 新箭頭**、缺少的 `desc`(保留使用者既有位置與編輯)——所以加新子圖**或在既有圖加註記節點**後,使用者只要**重新整理**就會看到,不必清快取 / 重設。

## 現有子圖

| id | 分頁名 | 內容 |
|----|--------|------|
| `main` | 主流程（按一次 Spin） | 開局 → Spin → 框架狀態機 → hook → 特殊遊戲 |
| `anim` | 動畫細節（第3站：金幣收集） | spinExtraInfo → 座標 → 物件池 → Tween → Spine/粒子 |
| `fgfsm` | 特殊遊戲狀態機（第4站：FreeGame） | ENTER→SPIN→FEATURE→AWARD→TRANSITION→…→QUIT + MoneyGong |
| `wild` | Wild 收集 | onBeforeShowAward 支線:scanWildCollects → checkWildCollect/Send → 左右聚寶盆 |
| `mggame` | MoneyGong 內部 | MG 子遊戲循環:MG_Enter→SPIN→MG_Feature→AWARD→MG_Transition→MG_Collect→MG_Quit→回 FG |

## 維護紀律

- 改動程式架構後,對應子圖要同步更新(尤其狀態機轉換、檔名)。
- 線色/層級語義若調整,**同步更新:本檔表格、HTML 內兩條圖例(legend)、以及各圖的 `desc` 說明列**,避免文件與圖不一致。
