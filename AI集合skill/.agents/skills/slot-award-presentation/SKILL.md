---
name: slot-award-presentation
description: 老虎機「報獎」的建立、移植與除錯 — 下 bar 滾分、Big／Mega／Super Win 大獎彈窗（WinEffectManager／WinEffectCtrlSpineAccu）、中獎框、AwardController 狀態機、Scatter 中獎 Bingo、FreeGame 每手報獎與 FG 總贏分面板、點擊畫面略過、分數顯示倍率。當使用者說「報獎」「贏分」「滾分」「大獎／BigWin／MegaWin／SuperWin」「TotalWin」「結算面板」「點畫面跳過」「報獎卡住／重播／被砍掉」「分數多了 100 倍」「FG 報獎」時一定要使用。適用於所有使用本套 SlotModule 底層的 Slot_Client_* 專案；遊戲 ID、類別名、節點與數值於執行時從專案推導。
---

# 老虎機報獎（Award／Win Presentation）

知識來自 **Slot_Client_WildFrontier（G1028）**。底層是 `assets/SlotModule/Award/`（AwardController、AwardStateMachine、WinEffectManager、WinEffectCtrlSpineAccu），遊戲層寫在 `assets/Game/Script/<G####>_*.ts`。

## 先問清楚：「報獎」指的是哪一個？

| 使用者說「報獎」 | 實際可能是 | 負責元件 |
|---|---|---|
| ① 下方 bar 數字滾動 | 下 bar 滾分 | `GameWinCtrl`（訂閱 `SlotGDK.eventShowWinAnimCount`）＋ `AwardController.showWinNumAni` |
| ② 大獎彈窗 | Big／Mega／Super Win | `WinEffectManager` → `<G>_WinEffectCtrlSpineAccu`（prefab） |
| ③ 中獎框／Bingo | 中獎 symbol 演出 | `AwardBingoFrame`、SymbolShow／DropSymbol 動畫 |
| ④ 整段流程 | AwardController 狀態機 | `AwardController` + `AwardStateMachine` |
| （cascade 遊戲）轉輪上方的逐輪贏分 | Feature 層自己滾 | 遊戲自製（G1028：`WinBoardCtrl`），不經過 AwardController |

不能確定、而且不同解讀會做出不同東西時才問；否則寫出採用的假設再動手。

## 鐵則

1. **共用模組絕對不改**，修正寫在遊戲層子類別（override `protected`／`public`）。
2. **寫了子類別，要確認它真的掛在場景上**：G1028 寫了 `G1028_WinEffectManager`，但場景上的元件仍是底層類別，覆寫從來沒生效。用 MCP 查元件的 type uuid，再對照 `.ts.meta`。
3. **秒數不要寫死**。滾分時長在 HostSetting JSON 裡，而且**分地區兩份**：`saHostSettingJson`（HostSettingJson.json）與 `naHostSettingJson`（SSHostSettingJson.json）。同一份設定從 0.5 秒到 23 秒都有，寫死的逾時只要小於實際時長，就會把還在播的演出硬砍掉。
4. **分數一律經過顯示倍率**：自製 Label 不要直接 `toLocaleString()` server 的原始分數。要乘 `PlatformData.displayRatio`，並對齊平台小數位數（G1028：`Utils.formatScore()`／`getScoreDecimalPlaces()`）。否則會出現「分數多 100 倍」。
5. 編譯驗證：`npx tsc --noEmit -p . --pretty false | grep 'error TS' | grep '^assets/Game/'`。

## AwardController 流程速覽（細節見 references/g1028-reference-impl.md §2）

- **MG**：按 Spin 時 `reset()` → 封包回來 `init(ResultArgs)`，只有 `thisWinType>0` 或要進 SG 時才建 `AwardData` → 停輪與 Feature 跑完 → `flowShowAward`（先 `eventCheckMaxWin`）→ `doStart()`。
- `awardData == null` 時 `doStart` 直接送 `finishEvent` 並 return，**不會送 `eventShowAwardFinished`** → 外部等完成一律聽 **`AwardController.finishEvent`**。
- 7 個 State：Start → ShowBingoFrame → ShowWin（`showDelay` 後播彈窗＋下 bar 滾分）→ CheckBingoFrameAndWinEnd（等彈窗播完）→ PlayBingoAlarmSound → ShowSpecialSymbolWin（Scatter）→ End。
- **大獎分級由 server 的 `win_type` 決定**（0 NoWin … 4 Big、5 Mega、6 Super、7 Special），client 沒有倍數門檻。`WinEffectManager.winEffectDicionary` 沒設的 tier 會直接略過彈窗。
- **cascade 遊戲**：逐輪滾分在 Feature 層做，AwardController 只在整手結束後跑一次（封包常常沒有 `bingo` 欄位，線獎框是空的）。

## 常見任務做法

### 新增／調整大獎彈窗
1. Prefab 掛 `<G>_WinEffectCtrlSpineAccu`（繼承 `SlotModule/Award/WinEffectCtrlSpineAccu`）。`spineDataArray[]` 各段 `playTime` 要和 JSON 的 `winEffect.<tier>.duration` 對齊（第 0 段 Start、中間 loop、最後 End）。
2. 場景 `WinEffectManager.winEffectDicionary.winSoundList[]` 加一筆 winType → prefab。
3. 改時長時，**兩份地區 JSON 和 spine playTime 一起改**。G1028 的 NA 版沒對齊，label 先滾完，演出被截短。
4. 大獎時下 bar 不要同時跑分：override `showWinNumAni`，`winType >= BigWin` 時 duration 傳 0。

### 點擊畫面略過
- **WinEffectCtrl 家族（大獎彈窗）**：新增的點擊轉發成 `SlotGDK.eventClickSkipButton.notify()`，**不要直接呼叫 `forceSkipEffect()`**，才能沿用 Manager 的門檻與收尾。場景沒有 `InputControllerBase` 子類時，訂閱 `CustomSlotUIBtnEvent.TakeClicked` 再轉發。
- **自製面板（TotalWin 等）**：用 `_skipRequested` 加「可提前 resolve 的等待陣列」，取代 `waitForSeconds`。`forceSkipEffect()` 不要擋重複呼叫。Out 動畫一律播完。
- **觸控要掛在涵蓋全畫面的節點上**（如 2000x2000 的 `TouchBtn`）。Cocos 是用「掛監聽那個節點自己的 UITransform」做 hitTest，掛在 100x100 的根節點就只有中央一小塊能點。
- 詳見 `references/rule__win_board_click_to_skip.md`。

### FreeGame 每手報獎（範本：G1028_Drop.playAward）
1. **先 `award.reset()`**，再 `initCustomized(thisWin, totalWin, winType ?? NormalWin, null)`，然後 `doStart()`。
2. 聽 `AwardController.finishEvent` 判斷完成。
3. 逾時 = `winEffect.<tier>.duration + 15` 秒（從 HostSetting 推算），逾時時印 error 並放行。
4. 報完在 finish 裡**再 `reset()`**。AwardController 是 singleton：MG 每手 reset，FG 只在進場 reset 一次。不清的話舊資料會被重播，症狀是「TotalWin 之後又報一次獎」。
5. 每個 await 後檢查 token；離開 state 時 cancel，只放行、不 reset。

### Scatter 中獎（觸發 FG）的 Bingo
- 不要用 `ShowAnimation(EnumBingo)`，那是消除的語意，格子會被當成消掉而持續隱藏。
- 做法：先讓出格子（`holdForExternalBingo`），用 `playBingoOnce(…, hideStatic=false)` 播，播完 `releaseExternalBingo` 還原。
- 改之前先讀 `slot-cascade-reel` skill 的 `references/rule__scatter_layers_and_owners.md`。

### 面板期間隱藏 Spin 鈕
`hideWhileShowing` 要拖 `Spin` **父節點**。拖 `SharedUI_Button_Spin` 會被 `SlotButtonCtrl` 改回來。

## 陷阱速查

| 症狀 | 原因 |
|---|---|
| 分數多 100 倍 | 自製 Label 沒乘 `displayRatio` |
| 大獎彈窗播一半被拔掉 | 外部逾時寫死，小於 tier duration → `reset()` → `despawnAll` |
| FG 結束 TotalWin 後又報一次獎 | FG 每手沒 reset AwardController |
| 報獎流程卡住不往下 | 等的是 `eventShowAwardFinished`，但 awardData 為 null 時只會送 `finishEvent` |
| 點畫面跳過「有時有用有時沒用」 | 觸控監聽掛在小的根節點上 |
| 面板 Out 動畫卡住或沒等到 | 聽 spine `end`；或用 `findAnimation().duration` 拿到 0 → 改用 `complete` 加上限保險 |
| 改了子類別完全沒變 | 子類別沒掛在場景上（查元件 type uuid） |
| NA 環境大獎演出被截短 | 兩份 JSON 時長不同步，與 spine playTime 不一致 |
| `skipDelay` 設了沒用 | `AwardData.skipBtnShowDelay` 寫死 return 0 |
| 跑馬燈太早換成 FG 文字 | 綁在 `isFG` 上；應綁「面板全開」事件 |
| 只中 Scatter 時一停輪就立刻進 FG | 補一段無報獎緩衝（`eventBeforeAfterShowAward`，G1028 用 0.8 秒） |

## 參考檔

- `references/g1028-reference-impl.md`：G1028 報獎完整實作，含類別對照、狀態機實況、時長來源、FG 流程、場景接線，以及通用部分與專屬部分的區分。
- `references/flow__awardcontroller_state_machine.md`：AwardController 狀態機流程卡。
- `references/rule__win_board_click_to_skip.md`：點擊略過的實作模式。
- `references/rule__spine_animation_callback_binding.md`：spine 完成回呼的正確寫法。
- 轉輪、消除掉落、Scatter 分層：改用 **`slot-cascade-reel`** skill。
