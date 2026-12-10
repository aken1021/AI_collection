---
id: flow__awardcontroller_state_machine
title: AwardController State Machine
type: flow
source_files:
  - assets/SlotModule/Award/AwardController.ts
source_cocos:
  - mcp:user-cocos-creator:scene_get_current_scene(Scene_G1036_LuckyIreland)
  - mcp:user-cocos-creator:node_get_all_nodes(path=/AwardController)
last_verified: 2026-04-09
confidence: high
tags: [award, state-machine, win]
status: verified
---

## Facts
- `AwardController` 狀態依序含 `Start`、`ShowBingoFrame`、`ShowWin`、`CheckBingoFrameAndWinEnd`、`PlayBingoAlarmSound`、`ShowSpecialSymbolWin`、`End`。
- `doStart()` 會依狀態推進，並在開始階段通知 `eventShowAwardStart`。
- 流程完成時會通知 `eventShowAwardFinished`，同時可透過 `startShowBingoEvent`、`startWinEffectEvent` 插入演出節點。

## Inference
- 報獎流程採分段式狀態機，`eventShowAwardStart`/`eventShowAwardFinished` 是主流程銜接與外部監聽的關鍵界面。

## Related
- `03_flows/flow__maingamehost_state_machine.md`
- `04_components/component__awardcontroller.md`
- `05_events/event__show_award_start_finish.md`

## Open Questions
- `PlayBingoAlarmSound` 在不同 `WinType` 的進入條件是否有專案客製差異。
