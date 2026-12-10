# 流程圖製作 agent

一套**可攜、可重用**的「互動式可編輯流程圖」製作工具包。丟到任何專案,就能快速產出彩色分層、可在瀏覽器拖拉編輯的程式流程圖。

## 資料夾內容
| 檔案 | 用途 |
|---|---|
| `SKILL.md` | 給 AI 的技能:何時用、製作流程、鐵則、驗證。Claude Code 會依其 `description` 自動參考。 |
| `RULES.md` | 規範:節點顏色 / 線段語義 / 註記節點 / JSON schema / 驗證標準。 |
| `flow-diagram-template.html` | **引擎範本**:自包含、離線、多分頁、可視覺編輯。複製即用,內含一張示範圖。 |
| `README.md` | 本檔。 |

## 怎麼用（本專案 / 任何專案通用）
1. **複製範本**:`flow-diagram-template.html` → 目標專案(例:`docs/flow-diagram.html`)。
2. 改 `<title>` 與程式裡的 `LS_KEY`(每專案給不同字串,避免瀏覽器 localStorage 互相覆蓋)。
3. **請 AI 畫**:把這個 skill 帶進該專案(見下),然後說「幫我畫 XXX 的流程圖」。AI 會先讀真實程式碼,依 `RULES.md` 配色繪製,寫進範本的 `/*DATA_START*/ … /*DATA_END*/`。
4. 或**自己編**:瀏覽器打開 → 拖曳 / 雙擊改字 / 換線色 / 連線 → 「📄 下載可編輯 HTML」存檔。也可直接用文字編輯器改 DATA 區塊。

## 帶到別的專案（三選一）
- **全域**(最方便):整個資料夾複製到 `~/.claude/skills/flow-diagram-builder/` → 所有專案的 Claude Code 都能用。
- **單一專案**:複製到該專案的 `.claude/skills/flow-diagram-builder/`。
- **純手動**:只複製 `flow-diagram-template.html` + `RULES.md`,自己照規範編(不依賴 AI / skill 機制)。

## 編輯功能速覽（瀏覽器內）
拖曳移動(箭頭跟著走)· 雙擊節點 / 箭頭文字改字 · 單擊選取 · 🔗 連線模式 · 線色下拉 · ┄ 虛線切換 · ➕ 新增節點 · 🗑️ 刪除 · ⬇️ 匯出 / 匯入 JSON · 📄 下載可編輯 HTML · ♻️ 重設。所有編輯**自動存在瀏覽器**(localStorage)。

## 設計重點
- **離線單檔**:無 CDN、無建置,雙擊就開。
- **多分頁子圖**:一張圖一個主題;`load()` 會依 id 自動補進新子圖 / 新節點(更新後重新整理即見,不必重設)。
- **顏色即資訊**:節點色=架構層級、線段色=關係語義(見 `RULES.md`)。
- **📋 註記節點**:用灰色 external 層標規格 / 行為,與流程狀態區分。

## 注意
- 範本的層名固定為 `game/slot/common/external`(對應 4 個顏色槽),**語義由你的專案定義**,在圖例與每張圖 `desc` 寫清楚即可。
- 本資料夾為 **ASCII 版**（`name: flow-diagram-builder`），可用斜線指令 `/flow-diagram-builder`。中文版副本 `流程圖製作agent/` 內容相同，擇一保留即可（避免兩個相同 skill 同時觸發）。
