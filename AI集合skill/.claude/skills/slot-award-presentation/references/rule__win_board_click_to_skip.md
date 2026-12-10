---
id: rule__win_board_click_to_skip
title: 報獎/結算面板「點擊畫面快速結束」實作模式
type: rule
source_files:
  - assets/Game/Script/G1028_WinEffectCtrlSpineAccu.ts
  - assets/Game/Script/G1028_TotalWin_Board.ts
  - assets/SlotModule/Award/WinEffectManager.ts
  - assets/SlotModule/Define/SlotGDK.ts
  - assets/CommonModule/Script/Award/WinEffectCtrl.ts
  - assets/Common/Script/InputController.ts
  - assets/SlotCommon/Components/SlotDownBar/Scripts/InputControllerBase.ts
source_cocos:
  - mcp:cocos-creator:node_find_nodes(WinEffect)
  - mcp:cocos-creator:project_find_asset_by_name(Common_Big_Win)
  - 讀取 assets/Game/Prefab/WinEffect/{BigWin,MegaWin,SuperWin}.prefab、assets/Game/Prefab/FG_TotalWin_Board.prefab 節點結構
last_verified: 2026-09-18
confidence: high
tags: [rule, win-effect, skip, click, touch, gdk, game-layer]
status: verified
---

## Facts

### 現有「略過」機制本來只綁在底部 Skip/Take 鈕
- `SlotGDK.eventClickSkipButton`（`SlotModule/Define/SlotGDK.ts`）是平台按下略過鈕的 GDK 事件匯流排。
- 觸發來源只有底部列按鈕：`InputController.onClickSkipButton()`、`InputControllerBase.onClickTakeButton()`。
- `WinEffectManager.playEffect()` 在 `BigWin/MegaWin/SuperWin/SpecialWin` 才會呼叫 `activeSkipBtn(true, skipBtnDelay)`，延遲 `skipBtnShowDelay` 秒後才 `eventClickSkipButton.insert(onSkipBtnClick)`；`onSkipBtnClick` 直接呼叫 `winEffectCtrl.forceSkipEffect()`。
- 也就是說「略過」有**內建門檻**：面板剛出現的頭幾秒，就算按 Skip/Take 鈕也不會生效（`WinEffectManager` 還沒註冊監聽）。

### `WinEffectCtrl.forceSkipEffect()` 是共用模組已開放的方法
- `CommonModule/Script/Award/WinEffectCtrl.ts` 基底：`forceSkipEffect()` 讓 `winLabel.setNumberToStop()` 直接跳到終值，觸發 `finishDelegate` → `onLabelFinished()` → `stopEffect()` → 外部傳入的 `finishCallback`（即 `WinEffectManager.stopEffect`），走完正常收尾流程。
- `MegaWin/SuperWin`（舊版 Animation 版本，`assets/Common/Script/WinEffect/`）各自 override 這個方法，額外做 `changeToFinalState()` 把畫面瞬間切到最終視覺狀態。
- **本專案（G1028 狂野邊境）BigWin/MegaWin/SuperWin 實際上不是用上面那套舊版共用元件**，而是共用同一支「已經在遊戲層」的 `G1028_WinEffectCtrlSpineAccu.ts`（繼承 `SlotModule/Award/WinEffectCtrlSpineAccu`），三個 prefab（`BigWin.prefab`/`MegaWin.prefab`/`SuperWin.prefab`）結構完全相同、只是 Spine 資源不同。診斷「這個遊戲的 BigWin 用哪個類別」務必先用 Cocos MCP 或讀 `.scene`/`.prefab` 內的元件 uuid 對照，不要只看共用模組裡有哪些子類別。

### 點擊「新增的觸發點」要走哪條路，取兩種情境分開處理
1. **本身就是 `WinEffectCtrl` 家族（BigWin/MegaWin/SuperWin）**：新增的點擊監聽應該 `notify SlotGDK.eventClickSkipButton`，而不是直接呼叫 `forceSkipEffect()`。
   - 原因：直接呼叫會跳過 `WinEffectManager` 的 `skipBtnShowDelay` 門檻，變成一開場就能點畫面跳過，破壞原本「至少要看一下演出」的設計；走同一條 GDK 事件可以完全沿用既有門檻，不必在遊戲層另外複製一份判斷。
2. **完全自訂、不繼承 `WinEffectCtrl` 的結算面板（例如 `G1028_TotalWin_Board`，FG 結束總贏分板）**：沒有 `WinEffectManager` 幫忙管理略過門檻，必須在該元件內部自建一套「可被提前結束的等待」機制（見下）。

### ⚠️ 命中判定看「掛監聽那個節點自己的 UITransform」，不是看子節點（2026-09-18 修正）
- 之前本卡寫「掛在根節點靠冒泡接住」是**錯的**，並因此造成 `G1028_TotalWin_Board` 的點擊略過只有面板正中央一小塊有效（根節點 UITransform 只有 100x100，面板本體 1556x1868），表現就是玩家回報的「有時有用有時沒用」。
- 引擎實證（`Creator/3.8.8/.../cocos/scene-graph/node-event-processor.ts`）：
  - `PointerEventDispatcher.dispatchEventTouch()` 只會走訪「**自己掛了觸控監聽**」的節點（`_pointerEventProcessorList`）。
  - `_handleTouchStart()` / `_handleTouchEnd()` 都先做 `node._getUITransformComp().hitTest(pos)`——測的是**該監聽節點自己的矩形**。沒命中就完全不派送。
  - 冒泡確實存在，但它的前提是「被點到的那個子節點自己也在 processor 清單裡（有掛監聽）」，才會 `node.dispatchEvent()` 往上帶到父節點。子節點沒掛監聽 = 根本沒有人發事件，父節點再大也收不到。
  - 這跟 Cocos Button 的可點範圍只看 Button 節點自己的 size、與子圖大小無關，是同一套規則。
- 因此：**要「點畫面任何地方」，就要把監聽掛在那個涵蓋全畫面的節點上**（prefab 裡的 `TouchBtn`，2000x2000，設計解析度 720x1280 綽綽有餘，且放在子節點清單最後＝最上層）。`G1028_YouWonBoard` 一開始就是這樣做的，`G1028_TotalWin_Board` 已於 2026-09-18 改成同一套（`bindSkipTouch()`，Inspector 沒拖引用時用 `getChildByName('TouchBtn')` 兜底）。
- 另一個容易漏掉的點：`_handleTouchEnd()` 會**再做一次 hitTest**，按下時在範圍內、放開時已經移出範圍的話，送出的是 `TOUCH_CANCEL` 而不是 `TOUCH_END`。觸控區夠大（2000x2000）時可忽略，觸控區小的話就會變成另一種「有時沒反應」。
- `assets/Common/Res/Prefab/Common_Big_Win.prefab` 裡有一個現成的 `BlackNode`（20000x20000 全螢幕黑幕），本專案三個 WinEffect prefab 也都有同名節點，可作為「涵蓋全螢幕」的視覺依據，但監聽依然要掛在根節點上靠冒泡接住，不要直接掛在 `BlackNode` 本身。
- `FG_TotalWin_Board.prefab` 現況（2026-09-18 實測）：子節點為 `TotalWin_Board`（Spine，1556x1868）、`TotalWin_Num`（Label，715x150）、`TouchBtn`（2000x2000，alpha=0 的 Sprite，最後一個子節點）；根節點 UITransform 只有 100x100。`DarkBG` 在 prefab 裡是 `null`，但**場景實例有 override** 指到 `GameRoot/DarkBG`（2000x2000，Sprite，無觸控監聽，排在面板之前＝在面板下層）。prefab 上的 `touchBtn` 屬性沒有指定，靠腳本 `getChildByName('TouchBtn')` 兜底。

### 自訂面板（非 `WinEffectCtrl`）的可略過等待模式
`G1028_TotalWin_Board.ts` 的作法可作為範本：
- 用 `_skipRequested` 旗標記錄「是否已按過快速結束」，`playAnimation()` 開始時重置。
- 把所有 `await waitForSeconds(x)` 換成自製的 `waitUnlessSkipped(duration)`：呼叫當下若 `_skipRequested` 已成立就直接 resolve；否則建立 Promise 並把它的 `resolve` 存進 `_skipWaitResolvers` 陣列，同時掛一個 `scheduleOnce(resolve, duration)` 當正常結束路徑。
- 跑分（`ShowRunScore` 的 `setTimeout` tick 迴圈）額外用一個 `_runScoreResolve` 存住當次的 `resolve`，`forceSkipEffect()` 呼叫時 `clearTimeout` 並直接呼叫它，讓數字瞬間跳到終值。
- `forceSkipEffect()` 本體：設定旗標 → 清跑分計時器＋補上終值 → resolve `_runScoreResolve`（若有）→ 把 `_skipWaitResolvers` 全部清空並逐一 resolve。**不要**在方法開頭 `if (this._skipRequested) return;` 擋掉重複呼叫，因為同一次播放流程裡可能有多個階段（In動畫→跑分→ShowTime停留→Out動畫）依序建立新的等待，例如玩家在 Out 動畫播放中又點了一次畫面，也要能再次生效提前收尾。

## Inference
- 任何「先播小段進場動畫 → 跑分/計數 → 停留一段時間 → 播退場動畫」這種多階段流程，只要沒有共用的 `WinEffectCtrl`/`WinEffectManager` 幫忙管理略過，都應該套用 `_skipRequested` + 可提前 resolve 的等待陣列這個模式，而不是把 `waitForSeconds` 直接寫死。
- 新增「點擊面板」這種輸入行為時，先確認該元件是否已經處在某個既有的 GDK 事件/門檻管控之下（如 `eventClickSkipButton`）；如果有，優先轉發到那條事件，不要繞過既有節奏控制直接呼叫底層方法。
- 診斷「這個效果實際上是哪個類別」時，共用模組裡的類別名稱（`WinEffectCtrlBigWin`/`WinEffectCtrlMegaWin`/`WinEffectCtrlSuperWin`）不一定是本專案實際掛在 prefab 上的元件；務必用 Cocos MCP 或直接讀 `.prefab`/`.scene` 裡的元件 uuid 對照 `.ts.meta` 才能確定。

## Related
- `07_rules/rule__spine_animation_callback_binding.md`
- `05_events/event__gdk_core_channels.md`
- `04_components/component__winEffectmanager.md`（若尚未建卡，可日後補）

## Open Questions
- `FG_TotalWin_Board.prefab` 上的 `touchBtn` @property 仍未在 Inspector 指定（目前靠腳本用名稱兜底）；日後若有人改了 `TouchBtn` 的節點名稱，會退回「只有中央 100x100 可點」並印 warn。要根治可用 Cocos MCP 把引用拖上去。
- 舊版 Animation 版共用元件（`assets/Common/Script/WinEffect/WinEffectCtrl_BigWin.ts` 等）是否仍被本專案任何場景使用尚未逐一排查；若之後發現有場景真的用到它，需要另外確認其 `skipButton`/`confirmButton` 欄位的走線方式（目前在 `Common_Big_Win.prefab` 裡是 `null`，未串接）。
