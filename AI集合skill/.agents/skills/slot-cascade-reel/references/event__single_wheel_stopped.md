---
id: event__single_wheel_stopped
title: Single Wheel Stopped Event（單軸停輪）
type: event
source_files:
  - assets/SlotModule/Wheel/WheelRotation.ts
  - assets/SlotModule/Wheel/WheelBlockSpin.ts
  - assets/SlotModule/Wheel/WheelBlockStop.ts
  - assets/SlotModule/Wheel/WheelBlockController.ts
  - assets/SlotModule/Wheel/SymbolShowPrefabController.ts
source_cocos:
  - mcp:cocos-creator:node_find_node_by_name(SymbolShowPrefab)
  - mcp:cocos-creator:component_get_components(qUGDfh1pT11wOVOL1bkLCQ)
  - mcp:cocos-creator:debug_search_project_logs(pattern=stopAnim)
last_verified: 2026-08-22
confidence: high
tags: [event, wheel, stop, symbol, animation]
status: verified
---

## Facts

### 觸發鏈（Rotate 模式）
1. `WheelRotation.rotateImpl()` 在 `resultQueue` 清空後把 `status` 設為 `BreakToBound`，關掉 `rotateFlag` 並呼叫 `breakAndBound()`。
2. `breakAndBoundImpl()` 跑完回彈 tween，於 tween 的 `.call()` 內呼叫 `Wheel.stopped()`。
3. `stoppedImpl()` 設 `status = Status.Stop`，notify `Wheel.eventWheelStopped(wheelIndex, symbolAry)`。
4. `WheelBlockController.onSingleWheelStopped`（在 `WheelBlockSpin.spinSingleImpl` 每次 spin 重新 insert）接手，執行 `onSingleWheelStoppedImpl`。
5. 該 impl 依序：`hidePrewin` → `playSingleEndFeature`(FeatureType.SingleEnd) → notify `eventFirstWheelStopped` → notify **`eventSingleWheelStopped(wheelCtrlIndex, wheelIndex, sortedSymbolAry)`** → 全部停完則 `allStopped()`。

> Drop 模式下停輪走 `Wheel.drop()`，一樣在 tween 的 `.call()` 內呼叫 `stopped()`，之後鏈路相同。

### 參數
`notify(wheelCtrlIndex: number, wheelIndex: number, sortedSymbolAry: Symbol[])`
- `sortedSymbolAry` 就是 `Wheel.symbolAry`，含 `outOfTop` / `outOfBottom` 緩衝格；可視格為 `[outOfTopSymbolAmount, outOfTopSymbolAmount + visibleSymbolAmount)`。

### 執行時機（除錯時很重要）
- `stopped()` 是從**回彈 tween 的 `.call()`** 進來的，不是從 component `update()`。
- 該軸的 `passTheSymbol()`（會依相鄰格 active 狀態呼叫 `Symbol.show()/hide()`）在此之前就已停止：`rotateImpl()` 進 `BreakToBound` 時先把 `rotateFlag = false` 才呼叫 `breakAndBound()`，之後 `wheelBlockUpdate()` 不再進 `rotate()`。
- 因此「本軸停輪後靜態張又被打開」**不會**是 `passTheSymbol` 造成的；其他軸的 `passTheSymbol` 只動自己 `symbolAry` 上的 `Symbol`，也影響不到本軸。

### 訂閱者與「靜態張」歸屬
本事件是**停輪動畫的觸發點**，而停輪動畫的表演模式是「關靜態張 → 播動畫 → 開靜態張」。底層有兩套控制器都能訂閱它且行為重疊，**同時掛就會互相打架**。詳見 `07_rules/rule__wheel_stop_animation_single_owner.md`。

### 已知非訂閱者（排查時可先排除）
- `Wheel.shutterStopEvent`（掛在 `eventWheelStopped`，早於本事件）只改 `wheel.node` 的 opacity，不動 `Symbol.active`。
- `stopFakeRotAll()` 會把整軸 `symbolAry[i].node.active = true`，但它在 `breakAndBound()` **之前**跑，且只有場景掛了 `WheelFakeRotController`（`fakeRotSpriteCtrl`）才會走假轉路徑。

## Inference
- 需要在「某一軸剛停下」做客製表演（feature value、套色、額外音效）時，本事件是正確錨點；若只是要在每顆 symbol 停下時加工，優先 override `SymbolShowPrefabController.onSymbolStopAnimSpawned()` 這個 hook，不必整支 `spawnWheelStopAnimaPrefab` 重寫。
- 若看到「停輪表演相關的顯示狀態被莫名改掉」，先列出本事件的所有訂閱者，再往下追。

## Related
- `07_rules/rule__wheel_stop_animation_single_owner.md`
- `07_rules/rule__spine_animation_callback_binding.md`
- `03_flows/flow__rotating_singleend_end_order.md`
- `05_events/event__wheel_stop.md`

## Open Questions
- `eventFirstWheelStopped` 與 `eventSingleWheelStopped` 在急停（`doQuickStop`）下的實際發送順序尚未逐幀驗證。
