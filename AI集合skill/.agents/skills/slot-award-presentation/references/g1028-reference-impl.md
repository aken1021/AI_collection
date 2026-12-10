# 參考實作：WildFrontier（G1028）報獎全貌

> 來源：`E:\Igaming\Slot_Client_WildFrontier`（2026-10-07 分析）。行號以當時版本為準，其他專案請用函式名搜尋。
> 移植時把 `G1028_` 換成目標遊戲前綴；**先確認目標遊戲有沒有同樣的元件／設定，不要照抄 G1028 專屬部分**（見第 6 節）。

主要檔案
- 遊戲層 `assets/Game/Script/`：`G1028_AwardController.ts`、`G1028_WinEffectManager.ts`、`G1028_WinEffectCtrlSpineAccu.ts`、`G1028_WinBoardCtrl.ts`、`G1028_TotalWin_Board.ts`、`G1028_YouWonBoard.ts`、`G1028_PanelHideNodes.ts`、`G1028_WinEffectDebugPanel.ts`、`G1028_Utils.ts`、`FreeGame/G1028_Drop.ts`、`G1028_Enter.ts`、`G1028_Quit.ts`、`G1028_ExtraSpin.ts`、`G1028_FreeGame.ts`、`Feature/G1028_Combo.ts`
- 共用層：`assets/SlotModule/Award/`（`AwardController.ts`、`AwardStateMachine.ts`、`AwardBingoFrame.ts`、`WinEffectManager.ts`、`WinEffectCtrlSpineAccu.ts`）、`assets/CommonModule/Script/Award/WinEffectCtrl.ts`、`assets/SlotModule/Define/Args/GameArgs.ts`（AwardData）、`assets/SlotModule/Host/MainGameHostFlow.ts`、`MainGameHostServer.ts`、`assets/SlotCommon/Components/SlotDownBar/Scripts/Controllers/GameWinCtrl.ts`
- 設定：`assets/Game/Setting/HostSettingJson.json`（SA／東南亞）、`SSHostSettingJson.json`（NA／SS）

---

## 1. 類別對照表

| 遊戲層類別 | 繼承自 | 覆寫／新增 |
|---|---|---|
| `G1028_AwardController`（場景 `Canvas/MainGameHost/AwardController`） | `SlotModule/Award/AwardController` | `onLoad()`（super 後 `ensureShowFrameWheelBlock()`）、`spSymbolWinProcess()`（整支覆寫）、`notifyScatterWin()`、`showWinNumAni()`；私有 `playSpSymbolBingo`、`holdSpSymbolCells`、`getSymbolShowCtrl`、`getDropSymbolPrefabCtrl` |
| `G1028_WinEffectManager` | `SlotModule/Award/WinEffectManager` | `stopSpecialWinSound()`。**⚠ 場景沒掛這個類別**（見陷阱 7） |
| `G1028_WinEffectCtrlSpineAccu`（BigWin／MegaWin／SuperWin prefab） | `SlotModule/Award/WinEffectCtrlSpineAccu` → `CommonModule/Award/WinEffectCtrl` | `playEffect()`、`onLoad()`、`onDestroy()`、`forceSkipEffect()`；私有 `onClickToSkip`、`onEndAnimStart`、`fadeOutLabels`、`syncExtraLabelsPlay`；新增 `@property extraWinLabels`、`labelFadeOutDelay` |
| `G1028_WinBoardCtrl`（轉輪上方贏分板 `Canvas/GameRoot/WheelWinBoard`） | `Component` | `WinRunScore()`、`WinShowScore()`、`WinEndScore()`、`WinTotalScore()`、`WinPlaySpine()`、`refreshTriggerText()` |
| `G1028_TotalWin_Board`（`FG_TotalWin_Board.prefab`） | `Component` | `playAnimation(total, showTime, onCovered)`、`forceSkipEffect()`、`waitUnlessSkipped()`、`ShowBoard`、`ShowRunScore`、`CloseBoard` |
| `G1028_YouWonBoard`（`YouWon_Board.prefab`，FG 宣告／Retrigger） | `Component` | `playAnimation(times, onSceneChange, onOutStart, loopDuration, isRetrigger)`、`forceHide()`、`_waitOrSkip()`、`waitOutComplete()` |
| `G1028_PanelHideNodes` | 工具 | `setPanelHideNodesActive()`，預設隱藏 `Canvas/UITop/Spin` |
| `G1028_WinEffectDebugPanel` | `Component` | `_onTestClick()`：直接組 `AwardData` 呼叫 `WinEffectManager.playEffect()` 測彈窗（場景節點 inactive） |
| `G1028_Utils` | 工具 | `formatScore()`、`getScoreDecimalPlaces()`：乘幣值比例、對齊平台小數位 |

FG 報獎相關狀態：`G1028_Drop.playAward()`（每手報獎）、`G1028_Enter.clearBingoData()`（進 FG reset 一次）、`G1028_Quit.onEnterState()`（TotalWin）、`G1028_ExtraSpin.onEnterState()`（Retrigger 面板）。

## 2. AwardController 狀態機的實際用法

### MG 每一手時間軸
1. **按 Spin**：`MainGameHostFlow` 呼叫 `awardController.reset()`（notify `eventClearBingoData`、`stopBingoAnimation`、`resetWinEffect` despawn 全部、`awardData=null`、`unscheduleAllCallbacks`）。
2. **封包回來**：`MainGameHostServer` 呼叫 `awardController.init(ResultArgs)`。
   - 只有 `thisWinType>0` 或 `isReadyToEnterSG()` 才 `new AwardData()`。
   - `bingoList` ← `wheel_blocks[].bingo`；`spSymbolBingoList` ← `win_special_symbols`。
   - cascade 遊戲的封包常常**沒有 `bingo` 欄位** → AwardController 的線獎框實際上是空的。
3. **cascade 期間逐輪報分在 Feature 層做**（`G1028_Combo.playCombo()` → `showAward()`）：
   - 轉輪上方板 `WinRunScore(baseWin, 0.5)`；有乘倍時等乘倍飛到位再 `WinRunScore(thisWin, 0.5, true)`。
   - 下 bar：`SlotGDK.eventShowWinAnimCount.notify(cumulativeTotal, 0.5)`。
   - 加錢：`PlatformGDK.addPlayerBalance`。
   - 中獎消除動畫走 DropSymbolPrefab 的 `EnumBingo`，**不經過 AwardController**。
   - 全部 combo 完：`eventShowWinAnimCount(total, 0)`，加上 `WinTotalScore(total)`。
   - → **結論：逐輪滾分在 Feature 層，AwardController 只在整手結束後跑一次。**
4. **flowShowAward**：先 `eventCheckMaxWin`（MaxWin 面板），在 callback 裡掛 `AwardController.finishEvent → host.onAwardProcessFinish`，再 `doStart()`。
5. **doStart**：`awardData==null` → 直接 notify `finishEvent` 並 return；否則 enqueue 7 個 State，`nextState()`。

### 各 State（`AwardStateMachine.ts`）
| State | 動作 | 注意 |
|---|---|---|
| Start | notify `eventShowAwardStart(winType)` | |
| ShowBingoFrame | `thisWin>0` 時 `showBingoFrame(0)` | bingo 為空時直接 `allBingoFrameShowEnd` → `isShowFirstBingoFrameEnd=true` |
| ShowWin | `showWinEffect()`（`showDelay` 秒後 `winEffectManager.playEffect`）＋ `showWinNumAni()` ＋ nextState | 可覆寫 `showWinNumAni`：BigWin 以上下 bar duration 傳 0 |
| CheckBingoFrameAndWinEnd | 等 `WinEffectManager.finishEvent`；`isSpecialGame`／`haveSpSymobolWin`／`needBingoAlarm` 時還要等 `isShowFirstBingoFrameEnd` | 大獎彈窗播完才往下 |
| PlayBingoAlarmSound | `needBingoAlarm` 時播 `trigger_alarm1`，播完或 3 秒保險 | |
| ShowSpecialSymbolWin | `haveSpSymobolWin` 時 `spSymbolWinProcess()` | 見下方 |
| End | notify `eventShowAwardFinished`、`AwardController.finishEvent` | |

**G1028 版 `spSymbolWinProcess`（Scatter 報獎，觸發 FG）**
1. showSpecialSymbol、ScatterWin 累加（`useScatterWin=false`）。
2. 每個 `spSymbolBingoList`：
   - `holdSpSymbolCells` 讓 `SymbolShowPrefabController` 讓出這些格子。
   - `showSymbolAnimation` + `showWheelMask`，**刻意不呼叫 `showBingoFrame`**。
   - 用 `DropSymbolPrefabController.playBingoOnce(symbolID, symbol, release, false)` 播 Bingo，播完 `releaseExternalBingo` 還原。
3. 固定等 2 秒 → `hideSpecialSymbol` + `nextState`。
4. `showFrameObj[idx]` 不存在時印 error 並跳過，避免狀態機卡死。

**afterShowAward**：`eventBeforeAfterShowAward` 被 `G1028_FreeGame.onBeforeEnterSpecialGame` 掛上；只中 Scatter（awardData null）要進 FG 時補 `enterSGGapWhenNoAwardSec=0.8` 秒停頓。

## 3. 大獎分級、時長、點擊略過

### 分級
- **哪一級由 server 決定**：封包 `win_type` → `WinType` 0~7（NoWin, Normal, Light, Small, Big, Mega, Super, Special；`GameArgs.ts`）。client 沒有倍數門檻設定。
- `WinEffectManager`：`winType<=3` 走小獎（dictionary 找不到 prefab 就直接 `stopEffect`）；4 以上 spawnPool 彈窗＋壓黑。
- 場景 `WinEffectManager.winEffectDicionary` 只設 4→BigWin、5→MegaWin、6→SuperWin。沒設的 tier 會走「No EffectObj, Skip Effect」。
- G1028 專屬：`WinBoardCtrl` 寫死「≥ 押分 128 倍」用 `*_high` 動畫。

### 時長從哪裡讀（不要寫死）
- `HostSetting`（`SlotModule/Define/HostSetting.ts`，掛在 `Canvas/iGaming_Setting`）依區域選 JSON：`isDaraEnv || isSSEnv` → `naHostSettingJson`（SSHostSettingJson.json），否則 → `saHostSettingJson`（HostSettingJson.json）。
- `winEffect.<tier>.duration`：彈窗滾分時長，經 `AwardData.winLabelAniTime` 傳入；`WinEffect.finishTime` 非 0 會覆蓋。
  - G1028 SA 版：small 0.5／big 5／mega 13／super 23／special 16；SS(NA) 版 0.65／5／8／10／5。
- `winEffect.<tier>.showDelay`：進 ShowWin 到彈窗出現的延遲。
- `winLabel.<tier>.duration`：下 bar 滾分時長（`AwardData.winLabelRollTime`）。
- `bingo.showDuation / hideDuration / showMode`：中獎框輪播。
- `winEffect.*.skipDelay` **沒作用**：`AwardData.skipBtnShowDelay` 寫死 return 0。
- **Spine 段落時間要跟 duration 對齊**：`WinEffectCtrlSpineAccu.spineDataArray[].playTime`（第 0 段 Start、中間 loop、最後 End）。G1028：Big = 5 + End 1.4；Mega = 5 + 8 + End；Super = 5 + 8 + 10 + End → 剛好等於 SA 版 duration。
- 彈窗結束鏈：label 滾完 → `onLabelFinished` → `stopEffect` → `playEnd`（播 End、notify `finishEventDelegate`）→ 等 End playTime → `WinEffectManager.stopEffect` → 等 `skipBigWinAnimDuration` → `despawnAll` → `finishEvent` → `AwardController.winEffectPlayFinish`。
- FG 每手報獎的逾時：`winEffect.<tier>.duration + 15` 秒（`G1028_Drop.getAwardTimeoutSec()`）。

### 點擊略過
- **大獎彈窗（WinEffectCtrl 家族）**：`WinEffectManager.activeSkipBtn` → `eventClickSkipButton.insert(onSkipBtnClick)`，並發 `eventActiveTakeBtn(true)`。場景若沒有 `InputControllerBase` 子類，就在 `WinEffectCtrlSpineAccu.onLoad` 訂閱 `CustomSlotUIBtnEvent.TakeClicked`，轉發成 `eventClickSkipButton.notify()`。**不要直接呼叫 `forceSkipEffect`**，才能沿用 Manager 的門檻與收尾。
- **自製面板（TotalWin_Board）**：`_skipRequested` + `_skipWaitResolvers` + `_runScoreResolve`；In 等待、跑分、ShowTime 可跳，Out 一律播完。觸控綁 2000x2000 的 `TouchBtn`，不能綁 100x100 的根節點。詳見 `rule__win_board_click_to_skip.md`。
- **YouWonBoard**：只有 Loop 停留期間能跳；TouchBtn **不能發 `StartClicked`**（會讓 SG 立刻開轉）。

## 4. FreeGame

- **重置規則**：AwardController 是 singleton；MG 每手在 Spin 時 reset，FG 狀態機自己沒有報獎 state。
  - 進 FG：`G1028_Enter.clearBingoData()` reset 一次。
  - 每手：`G1028_Drop.playAward()` **先 `reset()` 再 init**，報完在 finish 裡**再 `reset()`**。不清的話 `init()` 只在 `thisWinType>0` 才建新 AwardData，舊資料會被重播（症狀：TotalWin 之後又跑一次報獎）。
- **FG 每手報獎順序**（`G1028_Drop.onComboFinished()`）：等 0.5 秒 → `showMaxWinBoard()`（同 MG 的 `eventCheckMaxWin`）→ `playAward()` → 分流：MaxWin 或 FG 結束 → `quitFG`；`extra>0` → Scatter Bingo 兩次再進 `EXTRASPIN`；其他 → 回 `SPIN`。
- **`playAward` 模板**：
  - `initCustomized(thisWin, totalWin, winType ?? NormalWin, null)` + `doStart()`（FG 拿不到 `SpinResultExArgs`）。
  - 完成訊號聽 **`AwardController.finishEvent`**，不是 `eventShowAwardFinished`（awardData null 的提前 return 只送前者）。
  - 逾時保險 = tier duration + 15 秒，逾時印 error。
  - `_cancelAward`：`onQuitState` 時只放行、不 reset。
  - 每個 await 後用 `_enterToken` 檢查是否過期。
  - FG 中 `isSpecialGame=true` → CheckBingoFrameAndWinEnd 等兩個旗標。
  - 下 bar 收到 `awardData.totalWin` = FG 累計值。
- **Retrigger**：Scatter Bingo 由 `G1028_Drop.playScatterBingo()` 自己播（重觸發不一定有線獎，`playAward` 可能整段跳過）；前後 `hideOffClipping(null,false)`／finally `hideOffClipping(null,true)`；接 YouWonBoard（`isRetrigger=true`，音效用 SFX group，避免 PRIZE duck 壓掉 FG BGM）。
- **FG 總贏分**：`G1028_Quit` → `totalWinBoard.playAnimation(total, boardShowTime=2, onCovered)`；In 播完發 `TotalWinBoardInFinished`；收板後發 `ShowMainGame`，等 `MGTransFinished` → `fg.toEndGame(total)`、`FreeGameData.reset()` → `eventSGFinish` 觸發 `showWinMessage`。總贏分 ≤ 0 不播面板。

## 5. 場景／Prefab 接線需求

- `Canvas/iGaming_Setting` → **HostSetting**：`naHostSettingJson`、`saHostSettingJson` 兩份都要接。
- `Canvas/MainGameHost/AwardController` → **<G>_AwardController**：
  - `winEffectManager` → `Canvas/GameRoot/WinEffectManager`。
  - `showFrameObj[0]` 要接 `frameControllerEx`、`wheelMaskControllerEx`、`symbolShowPrefabController`、**`wheelBlockControllerEx`**（存在 `cc.TargetOverrideInfo`，曾整條掉線 → G1028 有 `ensureShowFrameWheelBlock()` 自動補救並印 error）。
- `Canvas/GameRoot/WinEffectManager` → **WinEffectManager**：`spawnPool`、`winEffectDicionary.winSoundList[]`（winType + rootObj prefab + finishTime + clipName）、`targetNode`、`blackMask`、`skipBigWinAnimDuration`。
- **WinEffect prefab**（Big/Mega/Super，結構 `BlackNode / Spine / NumberObj / WinNum`）→ `<G>_WinEffectCtrlSpineAccu`：`spine`、`winLabel`（NumberAnimation）、`spineDataArray[]`（animKey、playTime、needLoop、audioKey）、`loopDelay`、`stopDelay`、`extraWinLabels[]`、`labelFadeOutDelay`。
- 下 bar `GameWinCtrl`：訂閱 `eventShowWinAnimCount` 與 `rollGameWin`，不需另外接線。
- 自製面板（TotalWin／YouWon）：`touchBtn`（沒接就 `getChildByName('TouchBtn')` 兜底）、`DarkBG`、`hideWhileShowing`（要拖 `Spin` **父節點**，不要拖 `SharedUI_Button_Spin`，後者會被 `SlotButtonCtrl` 改回來）。

## 6. 通用 vs G1028 專屬

**可直接沿用（共用層＋設定）**：AwardController 狀態機、AwardBingoFrame、WinEffectManager、WinEffectCtrlSpineAccu、GameWinCtrl 下 bar、HostSetting 兩份 JSON。

**值得照抄的遊戲層模式**
- `showWinNumAni` 覆寫：大獎時下 bar 不跑分（避免跟彈窗數字重疊）。
- `ensureShowFrameWheelBlock` 保險＋`spSymbolWinProcess` 越界防呆。
- `<G>_WinEffectCtrlSpineAccu`：TakeClicked 轉發 `eventClickSkipButton`、label 淡出、多組 label 同步、pool 重用時的 playToken。
- `G1028_Drop.playAward()`：FG 每手報獎模板。
- `TotalWin_Board` 可略過等待、`PanelHideNodes`、`Utils.formatScore`。
- `onBeforeEnterSpecialGame` 的無報獎緩衝。

**G1028 專屬（不要照抄）**：WinBoardCtrl 的 128 倍分級、explode→out、Trigger FG 跑馬燈、語系文字圖；Combo 逐輪滾分與乘倍飛行；Scatter 雙套物件池 hold/release；YouWonBoard 拖尾與手數更新；G1028_Audio 音效名、G1028_Events。

## 7. 已知陷阱

1. **分數 100 倍**：自製 Label 用 `toLocaleString()` 直接顯示 server 原始分數，沒乘 `PlatformData.displayRatio`。一律走 `formatScore()`／`getScoreDecimalPlaces()`，跑分期間把小數位數鎖成終值位數。
2. **報獎逾時不能寫死**：原本 10 秒，Mega/Super/Special 每次都逾時 → `reset()` → `despawnAll`，大獎彈窗被硬拔。改成 tier duration + 15 秒。
3. **FG 沒 reset 會重播**：殘留 awardData → TotalWin 之後又報一次獎。
4. **完成訊號選錯會卡死**：聽 `AwardController.finishEvent`，不是 `eventShowAwardFinished`。
5. **spine 用 complete 不用 end**，加上限計時保險；`findAnimation()?.duration` 在 runtime data 未載入時可能是 0。
6. **點擊範圍**：綁 TouchBtn 不綁根節點；YouWonBoard 的 TouchBtn 不能發 `StartClicked`。
7. **遊戲層子類別沒掛上場景**：G1028 的 `WinEffectManager` 元件 type 仍是底層類別，`G1028_WinEffectManager` 的覆寫沒生效。寫了子類別一定要用 MCP 查場景實際掛的是哪個類別。
8. **兩份區域 JSON 不同步**：NA 版 mega 8／super 10，但 spine 段落合計 13／23 → NA 環境 label 先滾完，演出被截短。改時長要兩份 JSON 和 spine playTime 一起看。
9. **`winEffect.skipDelay` 沒作用**（`skipBtnShowDelay` 寫死 0）。
10. **TakeClicked 可能被多個 pool 實例轉發**（despawn 不會 onDestroy）；`forceSkipEffect` 要可重複呼叫。（推論，未實測）
11. **Scatter Bingo 擁有權**：不要用 `ShowAnimation(EnumBingo)`（那是消除語意）；先 hold、`playBingoOnce(…, false)`、播完 release。見 `rule__scatter_layers_and_owners.md`（在 slot-cascade-reel skill）。
12. **轉場文字時機**：跑馬燈換 FG 文字要綁「面板全開」事件，不要綁 `isFG`（太早）。
13. **0 combo 的手**：先清 `dropData`，否則下一手帶著上一手的贏分。
