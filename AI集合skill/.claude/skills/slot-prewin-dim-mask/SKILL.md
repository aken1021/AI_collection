---
name: slot-prewin-dim-mask
description: 老虎機「聽牌時壓暗非聽牌輪＋墊黑張底」的製作與調整 —— 聽牌期間只有正在聽的那一輪是亮的，其他輪的 symbol（已停輪的非 Scatter、還在轉的整輪）用顏色壓暗、停輪動畫一起壓暗，並借用場景 WheelMaskController 的 mask prefab 在壓暗的格子底下墊一張黑張；最後一個聽牌輪停穩時全部還原；同一套也用於 cascade 消牌時把沒中獎的格子打暗。當使用者提到「聽牌時其他輪打暗／壓暗／變暗／打黑」「消牌時不消的打黑」「只有聽的那一輪亮」「WheelMaskController」「symbol 黑張底／黑底／底版」「Mask.prefab 尺寸或圓角」「聽牌 mask」「壓暗顏色太深太淺」「黑張重疊或有縫」時一定要使用，即使只是要改一個顏色或黑張尺寸也要先讀 —— 這裡記錄了物件池帶暗色、停輪動畫順序、黑張位置偏移、MCP 改 prefab 不寫檔等多個陷阱。適用所有使用本套 SlotModule 底層的 Slot_Client_* 專案。
---

# 聽牌壓暗＋黑張底

聽牌（Prewin）演出的第 ⑤ 層。前四層（變速、場景縮放、聽牌特效、Scatter Loop）在 `slot-prewin-effect` skill；本功能要接進同一組 `showPrewin`/`hidePrewin`，動手前若遊戲層還沒有那四層的基礎（`_prewinPlaying`、`hasPrewinAfter`），先看那個 skill。

修正一律寫在遊戲層 `assets/Game/Script/GXXXX_*.ts`。共用模組（`SlotModule`、`SlotCommon`、`0_Common`、`Common`、`CommonModule`）只讀不改。

## 完成後的行為（WildFrontier 使用者驗收版）

| 輪 | 聽牌期間 |
|------|------|
| 已停的輪 | 非 Scatter：真身與停輪動畫壓暗，底下墊黑張；**Scatter 維持亮、不墊黑張**（它在播聽牌 Loop） |
| **正在聽的那一輪** | 全亮、無黑張 |
| 還在轉的輪 | 整輪壓暗（含上方緩衝格），可視格墊黑張 |

- 每次 `showPrewin(w)` 重套一次：聽牌換到下一輪時，上一個聽牌輪改用「已停輪」規則，新聽牌輪還原成亮的。
- `hidePrewin` 且後面沒有聽牌輪（最後一個聽牌輪停穩）時，全部還原、黑張收掉。
- `spinAll` 起轉時若還有沒還原的，強制還原並印 error（保險）。

### 延伸：cascade 消牌時壓暗（2026-10-12 加入）

同一套壓暗＋黑張也用在 cascade「準備消牌」時：

| 格子 | 消牌演出期間 |
|------|------|
| 要消除的格子（RemovePos = 1） | 亮（在播 Bingo／消除） |
| 中獎但不消除的格子（WildFrontier：轉 Wild 的金框 PostWinChanges） | 亮 |
| Scatter | 亮 |
| 其他（沒中獎） | 壓暗＋黑張 |

- 開始：`G1028_Combo.playCombo` 呼叫 `startClear` 之前 → `controller.dimForClear(removePos, keepBright)`。
- 結束：**消除的 Bingo 播到 2/3**（`getBingoAnimDuration(removePos) × CLEAR_DIM_RESTORE_RATIO`，常數在 `GXXXX_Combo.ts` 檔頭，取最長那支；runtime data 未載入時用 fallback 秒數）→ `controller.restoreDimmedSymbols()`。掉落前再呼叫一次當保險（正常是空操作）。
- 兩次還原都要先確認世代（`isStaleEpoch`）：被新的一手接手時**不能**還原 —— 新的一手可能已經在聽牌壓暗，`restoreDimmedSymbols` 會把它清掉；舊那手的壓暗已由 `spinAll` 保險還原。
- 使用者確認過的選擇：金框保持亮、樣式跟聽牌一樣（共用 `prewinDimColor` 與黑張）。還原時機原本是「消牌演出結束、掉落前」，使用者反映「黑張太晚消失」後改成「Bingo 到一半」，試過後再改成「2/3 後再消失」。使用者會來回微調這個比例，改 `CLEAR_DIM_RESTORE_RATIO` 即可。

## 步驟 0：先看現況（每次都做）

在專案根目錄跑：

```bash
node .claude/skills/slot-prewin-dim-mask/scripts/inspect_dim_mask_setup.js
```

它會列出：
1. 場景上的 `WheelMaskController`：有沒有、`mask`／`maskPool` 有沒有接、被哪個 `ShowFrameObj` 參照、節點排在 WheelBlock **之前**（黑張在圖騰底下）還是之後（蓋住圖騰）。
2. `bingo.useWheelMask` 的值。
3. 黑張 prefab 的尺寸、圖（`default_sprite` 會標 ✘：圓角）、顏色、透明度、sizeMode。
4. 每輪實際格距，以及目前尺寸、最小格距、最大格距的**接縫表**（正數重疊、負數縫隙）。加 `--sizes "120x90,124x91"` 可額外試算。
5. 哪些符號有 offClipping 上層複本、哪些有停輪動畫。
6. 遊戲層是否已經有 `showPrewin` 覆寫、壓暗程式、聽牌黑張、`SymbolShowPrefabController` 子類。

第 6 段若顯示已經有壓暗程式，就是「調整」而不是「新做」：直接改既有程式／數值，不要再加一套。

## 步驟 1：把需求講清楚

這類需求的用語有多種解讀，不同解讀會做出不同東西。能從程式確定的自己確定；不能的，挑最可能的做並**在回覆裡明講採用的解讀**。

| 使用者說 | 可能的意思 | WildFrontier 最後確認的說法 |
|---------|-----------|------------------|
| 「把不要的 symbol 打黑」 | ① 已停輪 ② 已停＋還在轉 ③ 全盤除了中獎的 | 「只有聽的那一輪是不打暗，其他打暗」= ② |
| 「打暗」 | ① 改顏色 ② 疊黑色遮罩 ③ 兩者 | 先 setColor 壓暗，再要求底下墊黑張 = ③ |
| 「停輪動畫呢」 | 動畫在播時是亮的、播完才露出暗的底圖 | 「停輪動畫也一起壓暗」 |
| 「Scatter」 | 要不要一起壓 | 已停輪 Scatter 維持亮（自己決定的，明講後使用者沒反對） |
| 「什麼時候收」 | ① 每輪聽牌停下 ② 最後一個聽牌輪停穩 ③ 報獎後 | `hidePrewin` 且後面沒有聽牌輪 = ② |
| 「底版也有一張黑張」 | 黑張在圖騰下方還是上方 | 下方（WheelMaskController 節點排在 WheelBlock 前） |

## 步驟 2：實作

完整程式見 `references/reference-impl.md`（換掉 `GXXXX` 即可用）。結構：

**Controller（`GXXXX_WheelBlockController`）**
- `prewinDimColor`（@property，預設 100,100,100）
- `applyPrewinDim(listeningWheel)`：依上表壓暗／還原／開關黑張。在 `showPrewin` 裡、`_prewinPlaying = true` 之後、**任何提早 return 之前**呼叫。
- `restoreDimmedSymbols()`：在 `hidePrewin` 的「後面沒有聽牌輪」分支呼叫；`spinAll` 保險呼叫。
- `onStopAnimSpawned(wheelIndex)`、`undimNode(node)`：給 Show 套呼叫的 public 掛勾。

**SymbolShowPrefabController 子類（`GXXXX_SymbolShowPrefabController`）**
- `getStopAnimNode(w, visibleRow)`：回傳該格的停輪動畫節點。
- `spawnWheelStopAnimaPrefab` 跑完 → `onStopAnimSpawned(wheelIndex)`（停輪動畫可能比下一輪的 showPrewin 晚生）。
- `hideStopAnimaPrefab` 與任何自己 despawn 的路徑 → 先 `undimNode`（物件池節點不能帶著暗色被重用）。

設計上的三個關鍵決定，理由要讓後來的人知道：
1. **只改顏色、不動 active**。這樣完全不會碰到 Scatter 的靜態張開關（同一格五種顯示物件、兩套系統，見 `llm-wiki/llmwiki/07_rules/rule__scatter_layers_and_owners.md`），也不會跟停輪／Loop／Bingo 的 Owner 打架。
2. **用 `getComponentsInChildren(UIRenderer)` 改 color，而不是 `setColor`**。`setColor` 只改節點本身第一個元件，停輪動畫的 spine 常在子節點上。效果相同。
3. **黑張只借 WheelMaskController 的 prefab／pool／節點，不走它的 `spawnMask`/`showMask`、不開 `useWheelMask`**。那套是報獎用的全域開關；`spawnMask` 取當下位置，還在轉的輪會偏。黑張位置一律用格子的**靜止位置**（`originWheelPos + symbol.position × wheel.scale`）。

場景上沒有 WheelMaskController 時（步驟 0 第 1 段），先跟使用者確認再用 Cocos MCP 建：GameRoot 下、WheelBlock 之前建節點，掛 `WheelMaskController` + `SpawnPool`，接 `mask`、`maskPool`，並接到 `AwardController.showFrameObj[0].wheelMaskControllerEx`。程式找不到它時只會 warn 一次、照樣壓暗，不會卡流程。

## 步驟 3：黑張 prefab

- 圖用 `default_sprite_splash`（直角純白）。`default_sprite` 是圓角佔位圖，拉伸後四角透明。
- sizeMode 要是 Custom，換圖才不會改尺寸。
- 尺寸 ≈ 格距。各輪左右間距常常不一致，單一尺寸無法每個接縫都剛好；半透明黑張重疊處會更深。每次改尺寸都附步驟 0 的接縫表回報，並提一次「可以改成依每輪間距在程式裡設寬度」。
- 改 prefab 用 MCP 的**prefab 編輯模式**（`scene_open_scene` 打開 .prefab → 改根節點 → `scene_save_scene` → 讀檔驗證 → 打開回遊戲場景）。`prefab_update_prefab` 回 success 但不寫檔。細節見 `references/pitfalls.md` 第 10 點。

## 步驟 4：驗證

1. 編譯：`npx tsc --noEmit -p . --pretty false | grep 'error TS' | grep '^assets/Game/'`（不加 `--pretty false` 色碼會讓 grep 永遠 0）。
2. `mcp__cocos-creator__project_refresh_assets`，再查 `temp/logs/project.log` 有沒有新的 `is missing or invalid`／`__unresolved`（腳本打包失敗時 tsc 抓不到）。
3. 重跑步驟 0 腳本確認 prefab／接線。
4. 請使用者**重新整理預覽頁**，用**會連續聽兩輪以上**的封包測（才看得到換輪時亮暗交換）。可用 `/slot-fake-data` 產生。
5. 確認點：聽牌輪全亮；已停輪 Scatter 亮且 Loop 正常；停輪動畫播放中也是暗的；最後一輪停穩後全部恢復；**下一手**起轉時沒有殘留暗格（物件池重用）。

## 回報格式

每次改完用表格回報實際行為與數值（壓暗顏色、黑張尺寸、接縫），標出值來自程式預設還是場景，並寫明：改了哪些檔、tsc 結果、prefab／場景是否讀檔確認過、要使用者重新整理預覽。沒在預覽實測過就直接說沒測。

## 參考檔

- `references/reference-impl.md`：完整程式（Controller、Show 套掛勾、prefab 設定表）
- `references/pitfalls.md`：實際踩過的 11 個坑
- `scripts/inspect_dim_mask_setup.js`：步驟 0 的檢查腳本（只讀）
- 指導書（給人看的版本）：`llm-wiki/llmwiki/07_rules/rule__prewin_dim_and_mask.md`
