---
id: rule__scatter_layers_and_owners
title: Scatter 的三層顯示物件、兩套系統與各流程的唯一 Owner（改任何 Scatter 相關流程前必讀）
type: rule
source_files:
  - assets/SlotModule/Wheel/SymbolShowPrefabController.ts
  - assets/SlotModule/Wheel/DropSymbolPrefabController.ts
  - assets/SlotModule/Award/AwardController.ts
  - assets/Game/Script/G1028_SymbolShowPrefabController.ts
  - assets/Game/Script/G1028_DropSymbolPrefabController.ts
  - assets/Game/Script/G1028_AwardController.ts
  - assets/Game/Script/G1028_WheelBlockController.ts
  - assets/Game/Script/Feature/G1028_Combo.ts
  - assets/Game/Script/FreeGame/G1028_Drop.ts
source_cocos:
  - mcp:cocos-creator:component_get_component_info(SymbolShowPrefab, 7ee124rPNlDpJXIBLzq8Nh8).wheelBlockControllerEx
  - mcp:cocos-creator:debug_get_project_logs(ERROR)
last_verified: 2026-09-30
confidence: high
tags: [rule, scatter, offclipping, bingo, cascade, owner, static-symbol, checklist]
status: verified
---

> **一句話**：Scatter 同一格上最多同時存在「下層真身、兩套各自的上層複本、兩套各自的動畫節點」五種東西，
> 而且有兩套互不知道對方存在的系統都在管它。**任何時刻畫面上只能看到其中一個**；
> 改 Scatter 相關流程時，一定要逐一問「這五樣在這段期間是誰在開、誰在關」。

## Facts

### 1. 為什麼 Scatter 特別容易出事
Scatter（本專案 ID 10）是全盤唯一同時具備以下性質的 symbol：
- 兩套系統的設定都是**需要上層複本**：`SymbolShowSetting.offClipping = true`、`DropSymbolShowSetting.isOffClipping = true`（Scatter 跨越轉輪遮罩邊界時不能被裁切）。
- 三種動畫都有：停輪 `Stop`、聽牌 `Loop`、中獎 `Bingo`，兩套用的是**同一個 prefab**（`WildFrontier_Symbol_Scatter_Drop.prefab`）、同一支動畫名、同一個音效 → **兩套疊在一起播時肉眼看不出是兩份**，只會從「靜態張沒關」浮現。
- 不參與 Ways、不會被消除，但**會隨 cascade 重力往下掉**；只在整手連消結束後檢查數量（協定 §2.3：可視盤面 0～3 顆，恰好 3 顆觸發／再觸發）。

### 2. 同一格上的顯示物件（五種）
| 物件 | 屬於 | 在哪一層 | 誰建立 | 誰開關 |
|---|---|---|---|---|
| 下層真身 `Symbol.node` | 轉輪 | 遮罩內 | 轉輪 | 兩套都會 `show()/hide()`（= `node.active`） |
| 上層複本 `offClippingTform` | **Show 套** `SymbolShowPrefabController` | `symbolShowSetting.offClippingLayer`（`GameRoot/OffClippingRoot`） | `createOffClippingTform()`；遊戲層**延後**到 `showSymbol()` 才建（`_pendingOffClipping`） | `showSymbol()` 開、`showAnima()` 關、`showOffClippingSymbol()` 全開 |
| 上層複本 `info.offClipping`（`cc.Sprite`） | **Drop 套** `DropSymbolPrefabController` | `offClippingRoot`（`GameRoot/DropOffClippingRoot`） | `createOffClipping()`：`onDropEnd()`、`hideOffClipping(rebuild=true)`、落地動畫 `finishStop` | `hideOffClipping()` 收（**會把真身 `node.active=true`**）、`showOffClipping()` 重建 |
| Show 套動畫 `wheelStop/StopLoop/bingoAnimaPrefabTform` | Show 套 | `animaLayer` | `spawnWheelStopAnimaPrefab`／`spawnBingoAnimaPrefab`（eventShowBingo） | `hideXXXAnimaPrefab(showSymbol)`，`showSymbol=true` 時收尾會開靜態張 |
| Drop 套動畫 `info.anim` ＋單發 `playOneShot`（不登記 info） | Drop 套 | `animaLayer` | `ShowAnimation(EnumXXX)`／`playBingoOnce`／`playFrameIn`／`playWildIn` | complete + 秒數保險；`hideStatic=true` 時播完會 `showStaticSymbol()` 開真身 |

**不變式（修改後必須仍成立）**
1. 任一時刻，一格只能看得到一樣：某支動畫、或某套的上層複本、或下層真身。
2. 某套的上層複本存在時，下層真身必須是關的（複本就是用來取代真身的）。
3. 一段表演只能有一個 Owner 負責「播完之後開哪一層」；其他系統在這段期間不能碰這格的靜態張。

### 3. 兩套系統都是活的（別被舊註解騙）
- `Canvas/MainGameHost/SymbolShowPrefab` 的 `wheelBlockControllerEx` 在 `.scene` 的元件欄位是 `null`，但**透過 `cc.TargetOverrideInfo` 接上**（場景檔 index 1066）。live 值用 MCP `component_get_component_info` 查才準。
- 專案裡曾有多處註解寫「那套沒接、onLoad 拋錯、是死的」——2026-09-30 已確認**不成立**並改正。
- 判斷一套是不是活的，看 runtime：`[DIAG]` 快照裡 `show_stop` / `show_bingo` 有值、或 `project.log` 有它的 log，不要看註解。

### 4. 每條 Scatter 流程的 Owner 與進入點
| 流程 | 動畫 Owner | 靜態張收尾 | 關鍵進入點 |
|---|---|---|---|
| MG / FG 一般 spin **停輪** | Show 套（`Stop`） | Show 套 `showSymbol()` 時才建上層複本 | `SymbolShowPrefabController.spawnWheelStopAnimaPrefab`、遊戲層 `createOffClippingTform` / `_flushOffClipping` 延後建立 |
| **聽牌 Loop** | Drop 套（`EnumWheelStopLoop`） | 等 Show 套停輪動畫播完才開 Loop | `G1028_WheelBlockController.showPrewin / startScatterLoopFor`（輪詢 `isStopAnimPlaying`） |
| cascade **消除前** | —（Scatter 不消除） | 只 hide 不 rebuild | `G1028_Combo.startClear` → `HideOffClipping(bingoPos, false)` |
| cascade **掉落**（Scatter 往下移） | Drop 套（`EnumWheelStop`） | 落地動畫 `finishStop` 才建 Drop 上層複本 | `closeScatterOnReel`（會移動的 Scatter 先收複本與動畫）、`markReelDropping`、`onDropEnd`、`hideOffClipping(rebuild=true)` 的 `landingAnimPlaying` / `droppingReels` 守衛 |
| **MG 中 Scatter 報獎**（觸發 FG） | Drop 套 `playBingoOnce(..., hideStaticOverride=false)` | Show 套 `holdForExternalBingo` → 播完 `releaseExternalBingo` | `G1028_AwardController.spSymbolWinProcess`：`showSpecialSymbol`（→ Drop `hideOffClipping`）→ `holdSpSymbolCells` → `showSymbolAnimation`（eventShowBingo，被 hold 的格子會被濾掉）→ `playSpSymbolBingo`；2 秒後 `hideSpecialSymbol`（→ Drop `showOffClipping`） |
| **FG 再觸發**（加次數） | Drop 套 `playBingoOnce` ×2 輪 | Drop `hideOffClipping(null,false)` 前、`hideOffClipping(null,true)` 後（`finally`） | `G1028_Drop.playScatterBingo` |
| 每手重置 | — | 兩套都要清暫存 | Show `clearAllPrefab`（清 `_pendingOffClipping`、`_externalHold`）、Drop `clearAllPrefab`（清 `droppingReels`） |

### 5. 歷次事故（同一類問題反覆發生）
| 日期 | 症狀 | 根因 | 修法 |
|---|---|---|---|
| 2026-08-22 | 停輪動畫在播，底下疊靜態張 | 兩套都訂閱 `eventSingleWheelStopped`，先收尾的那套開靜態張 | 停輪只留 Show 套（`rule__wheel_stop_animation_single_owner`） |
| 2026-09-03 | cascade 落地動畫被上層靜態張蓋住；Scatter 被釘在畫面外 | Drop 上層複本在落地動畫播完前、或在**還在掉落的輪**上建立 | `finishStop` 才建；`onDropEnd`／`hideOffClipping(rebuild)` 加守衛；`markReelDropping`（`rule__offclipping_race_before_landing_anim_ends`） |
| 2026-09 | 一般 spin 停輪就出現上層靜態張 | 共用層 `spawnWheelStopAnimaPrefab` 先建複本才播動畫 | 遊戲層延後到 `showSymbol()` 才建 |
| 2026-09-30 | MG 中 Scatter 播 Bingo 時，OffClippingRoot 靜態張沒關、之後真身也開 | **Bingo 兩個 Owner**：eventShowBingo（Show 套）與 `playSpSymbolBingo`（Drop 套）同時播；Show 那份 0.3 秒收掉時開上層複本，Drop 那份 1 秒播完時又開真身 | Show 套新增 `holdForExternalBingo` / `releaseExternalBingo`；`playBingoOnce` 傳 `hideStaticOverride=false` |

共同模式：**有第二個系統在同一格做同一件事，而且它的收尾時間點不同步**。每次都不是邏輯寫錯，而是漏看了另一套。

## 修改檢查清單（碰到 Scatter 之前逐項確認）
1. **列出這段期間所有會碰這格的東西**：上表 5 種物件 × 兩套系統。不確定就先埋 log 拍時間軸快照（見下方「診斷方法」），不要純讀程式推理。
2. **決定唯一 Owner**：這段表演由哪一套播、播完由誰決定開哪一層。另一套要**讓出**（Show 套用 `holdForExternalBingo`；Drop 套對應做法是先 `hideOffClipping(null,false)`、結束 `hideOffClipping(null,true)`）。
3. **播動畫的 API 不要自己開靜態張**：`playBingoOnce` / `playOneShot` 的 `hideStatic` 設 `false`（或 `hideStaticOverride=false`），由 Owner 在完成回呼裡還原。
4. **還原時開「該開的那一層」**：有上層複本就開複本、真身維持關；沒有複本才開真身。Show 套走 `showSymbol(info)`（它會自己判斷），不要直接 `symbol.show()`。
5. **不要用 `ShowAnimation(EnumBingo)` 播 Scatter 中獎**：那是消除流程的語意（登記進 `info[][]`、被 `EndAnimation` 收掉、`endBingoAnimation` 會把格子當成被消掉而持續隱藏真身）。單純表演用 `playBingoOnce`。
6. **Scatter 會移動時**（cascade 掉落）：動畫節點與上層複本不會跟著盤面移動，移動前要收（`closeScatterOnReel`），落定後才重建；別輪掉完時的全盤 rebuild 要跳過還在掉的輪。
7. **完成訊號**：spine 用 `complete` + 秒數保險（`rule__spine_animation_callback_binding`）；等不到也要放行並還原靜態張，否則該格留白。
8. **跨手殘留**：新增的任何暫存（Set／Map）都要在 `clearAllPrefab` 清掉。
9. **驗證要涵蓋的情境**（`assets/resources/Game/LocalGameData/`，由 `doc/fake-data-gen/build.js` 產生）：
   - `MG_Scatter6_Illegal`：停輪就有 Scatter、MG 觸發 FG 報獎（違反協定 §2.3，只看演出）
   - `FG_Retrigger_LastCascade`：FG 中 Scatter 在 cascade 最後一輪才補齊、再觸發
   - `MG_Win_Cascade`：Scatter 隨掉落往下移
   - `FG_Retrigger`：FG 停輪即 3 Scatter 再觸發
10. 編譯驗證：`npx tsc --noEmit -p . --pretty false | grep 'error TS' | grep '^assets/Game/'`（不加 `--pretty false` 時色碼會讓 grep 永遠 0）。

## 做「類似的 Scatter 表演」時可照抄的模式
例：新增 Scatter 收集飛行、Scatter 升級、FG 結束時 Scatter 再播一次等。
```ts
// 1. 讓出：兩套都不准在這段期間開這格的靜態張
dropCtrl.hideOffClipping(null, false);                 // Drop 套的上層複本（會把真身打開）
showCtrl.holdForExternalBingo(wheelIndex, visibleRow); // Show 套：收動畫、關上下兩層（要在 hideOffClipping 之後）
// 2. 播：單發表演、不自己管靜態張
dropCtrl.playBingoOnce(SCATTER_SYMBOL_ID, symbol, onDone, false);
// 3. 還原（onDone 裡）：Show 套自己判斷開複本或真身；Drop 套需要時重建複本
showCtrl.releaseExternalBingo(wheelIndex, visibleRow);
dropCtrl.hideOffClipping(null, true);                  // 只有 Drop 套本來有複本（cascade 落下的 Scatter）時才需要
```
- 範本實作：`G1028_AwardController.spSymbolWinProcess / playSpSymbolBingo / holdSpSymbolCells`（MG）、`G1028_Drop.playScatterBingo`（FG）。
- 要換成其他動畫（非 Bingo）：`holdForExternalBingo` 本身只負責「讓出」，不限 Bingo，可直接沿用；若新表演需要 Show 套在 eventShowBingo 以外的事件也讓出，要在 `G1028_SymbolShowPrefabController` 對應的 spawn 方法補同樣的過濾。

## 診斷方法（這類問題最有效的一招）
在表演開始與之後幾個時間點（例：0、0.3、1、2.1、3 秒）對每顆 Scatter 拍快照，欄位：
`lower_active`（真身）、`show_offClip`／`drop_offClip`（兩套上層複本在不在、開沒開）、`show_stop/loop/bingo`、`drop_anim`、`show_pendingOffClip`（延後建立中），
再加上「兩套真的建立上層複本的當下」各印一行呼叫堆疊（`new Error().stack`）。
2026-09-30 靠這張時間軸一次看出「t=0.30 Show 套 Bingo 收掉→複本開；t=1.00 Drop 套 Bingo 播完→真身開」。
診斷程式用完要刪（本次的 `G1028_ScatterDiag.ts` 已刪除），寫字串時注意 `'\n'` 不要被腳本寫成真的換行（會讓 Cocos 打包失敗、依賴它的元件全變 Missing Script）。

## Inference
- 只要場景同時接著 Show 套與 Drop 套，任何「共用層事件＋遊戲層自己補播」的組合都要假設會重複播；新增表演前先確認共用層事件（eventShowBingo、eventSingleWheelStopped、ShowAnimation…）有沒有活著的訂閱者。
- 「看起來一樣的兩份動畫」是這類 bug 最大的掩護：疊在一起時畫面正常，只有收尾時間不同才露餡，所以要看靜態張的開關時間點，不要看動畫本身。

## Related
- `07_rules/rule__wheel_stop_animation_single_owner.md`
- `07_rules/rule__offclipping_race_before_landing_anim_ends.md`
- `07_rules/rule__spine_animation_callback_binding.md`
- `05_events/event__single_wheel_stopped.md`
- `03_flows/flow__awardcontroller_state_machine.md`

## Open Questions
- FG 再觸發（`G1028_Drop.playScatterBingo`）目前沒有呼叫 Show 套的 `holdForExternalBingo`。FG 轉輪若也由同一個 Show 套負責停輪（`wheelBlockControllerEx` 是否同時涵蓋 FG 盤面），停輪就在盤面上的 Scatter 可能有同樣的延後複本在 Bingo 中途被放出來。2026-09-30 使用者回報流程正常，但未取得 FG 路徑的時間軸快照；再出現症狀時優先檢查這裡。
- 共用層 `DropSymbolPrefabController.showOffClipping()`（`hideSpecialSymbol` 觸發）沒檢查 `haveAnima()` 就重建複本；目前 MG 報獎流程的 Drop 套 Bingo 用的是不登記的 `playBingoOnce`，所以不受影響，但若改用登記型動畫就會踩到。
