---
id: rule__wheel_stop_animation_single_owner
title: 旋轉停輪動畫只能有一個 Owner
type: rule
source_files:
  - assets/SlotModule/Wheel/WheelBlockStop.ts
  - assets/SlotModule/Wheel/SymbolShowPrefabController.ts
  - assets/SlotModule/Wheel/DropSymbolPrefabController.ts
  - assets/Game/Script/G1028_DropSymbolPrefabController.ts
source_cocos:
  - mcp:cocos-creator:node_find_node_by_name(SymbolShowPrefab)
  - mcp:cocos-creator:component_get_components(qUGDfh1pT11wOVOL1bkLCQ)
  - mcp:cocos-creator:debug_search_project_logs(pattern=stopAnim)
last_verified: 2026-08-22
confidence: high
tags: [rule, wheel, stop, symbol, animation, boundary]
status: verified
---

## Facts

### 同一個事件有兩個可能的訂閱者
`WheelBlockController.eventSingleWheelStopped` 每一軸停輪各 notify 一次，底層有兩套控制器都能訂閱它，而且**做的事情完全重疊**：

| 控制器 | 訂閱點 | 前提 |
|--------|--------|------|
| `SymbolShowPrefabController` | `onLoad()` 內 `wheelBlockControllerEx.eventSingleWheelStopped.insert(spawnWheelStopAnimaPrefab)` | 場景上 `wheelBlockControllerEx` **有指定**（留空則 `onLoad` 直接拋錯中斷，整個元件形同停用） |
| `DropSymbolPrefabController` 的遊戲層子類 | 子類 `init()` 自行 `insert` | 由遊戲決定掛不掛 |

### 兩者的表演模式相同，操作的是同一顆 Symbol
都是「生動畫 prefab → 關靜態張 → 動畫播完 → 開靜態張」，而靜態張就是 `Wheel.symbolAry` 上的那顆 `Symbol` 節點（`Symbol.show()` / `hide()` = `node.active`）。

### 兩套同時掛 → 必壞
同一格會生出兩份動畫、兩套靜態張開關互相打架：**先收尾的那套把靜態張打開，另一套還在播** → 畫面就是「停輪動畫在播，但底下疊著一張靜態圖」。

### 判斷「目前是誰在負責」的方法
1. 場景上 `SymbolShowPrefab` 節點的 `SymbolShowPrefabController.wheelBlockControllerEx` 有沒有接。
   - 這個值可能**只存在編輯器記憶體、尚未存檔**；用 MCP `component_get_components` 查 live 值，不要只信 `.scene` 檔。
2. 遊戲層 `DropSymbolPrefabController` 子類的 `init()` 有沒有 `eventSingleWheelStopped.insert`。

### 兩套的能力差異（選 owner 時的判準）
| | `SymbolShowPrefabController` | `DropSymbolPrefabController` 子類 |
|---|---|---|
| 設定來源 | `symbolShowSettingList`（`SymbolShowSetting`） | `setting`（`DropSymbolShowSetting`） |
| 停輪 Loop 動畫 | 有 | 有（`EnumWheelStopLoop`） |
| 閃白張（急停用） | 有 | 無 |
| 停輪音效、防爆音彙整 | 有 | 無 |
| 聽牌 / Scatter 規則（`SymbolShowPrefabRule`、`isLastScatter`、`eventOnLastScatterStopCompleted`） | 有 | 無 |
| Cascade 消除 / 掉落（`EnumBingo`、`EnumSplit`） | 無 | 有 |

→ **旋轉停輪交給 `SymbolShowPrefabController`；cascade 掉落交給 `DropSymbolPrefabController` 子類**，是能力對得最齊的分工。

### Cascade 那條路不經過 eventSingleWheelStopped
`DropSymbolPrefabController` 子類處理掉落靠的是 `DropModuleDroping` 的 `SlotGDK.event(DropSymbolPrefab.ShowAnimation)` 與 `dropModule.eventDropEnd`。把子類的 `eventSingleWheelStopped` 掛載拿掉**不會**影響 cascade。

## Inference
- 新遊戲若同時用到「旋轉停輪 + cascade 掉落」，開場檢查清單應包含這一項：確認 `eventSingleWheelStopped` 只有一個訂閱者。
- 兩套動畫常常指向**同一批 prefab、同一支動畫名**，所以疊起來視覺上幾乎看不出是兩份；症狀只會從「靜態張沒關」浮現，不要被表象誤導成單純的顯示層 bug。

## Related
- `07_rules/rule__scatter_layers_and_owners.md`（Scatter 各流程的 Owner 總表；Bingo 也有同樣的雙 Owner 問題）
- `07_rules/rule__spine_animation_callback_binding.md`
- `07_rules/rule__offclipping_race_before_landing_anim_ends.md`
- `05_events/event__single_wheel_stopped.md`
- `03_flows/flow__rotating_singleend_end_order.md`
- `04_components/component__wheel_scene_structure.md`

## Open Questions
- 底層是否該在 `SymbolShowPrefabController` / `DropSymbolPrefabController` 加一道 assert（同一個 `WheelBlockController` 上偵測到兩個停輪動畫訂閱者就警告），把這個組態錯誤在啟動時就講出來。
