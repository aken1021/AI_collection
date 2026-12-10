---
id: rule__cascade_watchdog_must_be_idle_based
title: Cascade 的卡住保護要用「閒置逾時」，而且逾時後必須能中止舊的演出
type: rule
source_files:
  - assets/Game/Script/FreeGame/G1028_Drop.ts
  - assets/Game/Script/Feature/G1028_Combo.ts
  - assets/Game/Script/EventSystem/G1028_Events.ts
source_cocos: []
last_verified: 2026-09-03
confidence: high
tags: [rule, freegame, cascade, fsm, timeout, async, race-condition]
status: verified
---

## Facts

### 症狀
FreeGame 跑幾手之後流程愈來愈亂：有的手演出只播一半、有的手完全不播消除掉落、掉落次數跟封包對不上。**畫面亂掉的那一手本身資料是正確的**，問題出在前面某一手的演出還沒結束。

### 從 log 認出這個問題的方法
console 會出現這行（唯一的線索，而且**沒有任何 exception**）：
```
[G1028_Drop] ComboFinished timeout, forcing transition.
```
用 log 內 `GET_ASSET` 的 `cmd_sn`（13 位 epoch ms，約每秒一筆）當時間軸對一下，會看到逾時的時間點**剛好**是「進入 Drop state 之後 15 秒」，而不是「某個動作卡住很久」。

各 combo 的掉落次數可以用 `SetRowSymbolPos:0` 的數量對帳（`setSingleDropSymbolPos` 每次 `dropReel` 印一組），跟封包每個 combo 的 `RemovePos` 有幾輪含 1 比對：
```
combo0 SetClearEffect → 3 次 ✓
combo1 SetClearEffect → 6 次 ✓
combo2 SetClearEffect → 4 次 ✓
combo3 SetClearEffect → 3 次 ✓
combo4 SetClearEffect → 0 次 ✗  ← 這裡被逾時打斷
```

### 根因（兩個問題疊在一起）
1. **逾時是「總時長」而不是「閒置時間」**：`G1028_Drop.onEnterState()` 進場就 `setTimeout(..., 15s)`。但一手 6 個 combo 的消除掉落演出本來就會跑 20 秒以上（實測：combo0~3 就用掉 13 秒），所以**每次長 cascade 都會被誤判成卡住**。
2. **逾時後沒有中止還在跑的演出**：`onComboFinished()` 只是把 FSM 往前推，`G1028_Combo.playCombo()` 那條很長的 async 鏈**還在繼續跑**（await 鏈沒有任何取消管道）。於是上一手的 cascade 會跟下一手的 Spin/Drop 疊在一起操作同一組轉輪、同一個物件池 —— 而且會**一手比一手嚴重**，因為每逾時一次就多疊一條殘留的鏈。

### 修法
**(1) 心跳式看門狗**：新增 `G1028_Events.ComboProgress`，`playCombo` 在每個 combo 開頭 notify 一次；`G1028_Drop` 收到就 `_armTimeout()` 把計時器重推。逾時語意從「整段 cascade 的總時長上限」改成「**完全沒有進度**超過 15 秒」，長 cascade 不會再被誤殺，真的卡死仍然救得回來。

**(2) 世代（epoch）中止機制**：`G1028_Combo` 用 `_comboEpoch`，`startFeature()`（＝收到新一手 server 資料）就 `++`。`playCombo()` 進場記下 epoch，在**每個 await 邊界**用 `isStaleEpoch(epoch)` 確認自己還是最新世代，不是就立刻 `return` 收手。`Drop()` 也要檢查：舊世代跑完不能再 notify `ComboFinished`，否則會把新那手的 Drop state 提前結束。

## Inference
- 只要是「一條長 async 演出鏈」＋「上層有逾時/強制轉場」的組合，就一定要有取消管道。單純把逾時調長只是把問題推遲，斷線重連、玩家快速結束等情境還是會踩到。
- 演出用的逾時保護，語意應該一律是「閒置多久」而不是「總共多久」；總時長會隨資料（combo 數、輪數）變動，寫死一定會誤判。
- 這種問題在 log 裡**不會有 exception**，只會看到流程提早往前跑。查「幾手後才亂」的問題時，先找強制轉場/逾時的 warning，再用時間軸確認它是不是準時觸發（準時＝設計問題，不準時＝真的卡住）。

## Related
- `07_rules/rule__offclipping_race_before_landing_anim_ends.md`
- `03_flows/flow__specialgame_lifecycle.md`

## Open Questions
- `G1028_Combo` 其他長流程（`UpSymbolToWild`、`showAward`、`ChanceSymbol`）目前只在 `playCombo` 這層被 epoch 擋住，內部仍會把自己那段跑完。目前看不出有害（它們只動自己的表演節點），但若之後發現殘留，需要把 epoch 檢查往下帶。
