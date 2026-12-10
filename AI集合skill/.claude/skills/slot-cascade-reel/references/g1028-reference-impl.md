# 參考實作：WildFrontier（G1028）Cascade 轉輪全貌

> 來源：`E:\Igaming\Slot_Client_WildFrontier`（2026-10-07 分析）。行號以當時版本為準，其他專案用函式名搜尋。
> 移植時把 `G1028_` 換成目標前綴。**G1028 專屬部分（第 5 節）不要照抄**。

## 0. 先知道的三件事
- **封包 key 以場景為準**：場景 `FeatureController.featureRemoteList` 的 key 是 `"Combo"`，FG 讀 `sg_map.SpinResult`；協定文件寫的 `End[0].Cascade`／`sg_map.result` 跟程式對不上。新專案的場景 key、封包 key、假資料三方要用同一個字串。
- **遊戲層 `GXXXX_Wheel` 可能根本沒掛上**：G1028 的 `WheelBlock.prefab` 6 個轉輪掛的都是底層 `Wheel`，所以 `G1028_Wheel` 的覆寫不會執行。每輪客製寫在 Controller 裡，或先用 MCP 確認掛的是哪支腳本。
- 規格書和程式有出入時，以程式為準。

## 1. 類別對照（路徑省略 `assets/Game/Script/`）

| 遊戲層類別 | 繼承自 | 重點 |
|---|---|---|
| `G1028_WheelBlockController` | `Wheel/WheelBlockController` | `fixedUpdate`（聽牌變速曲線）、`init`（設 `wheelSpinAudioName`）、`spinAll`（還原聽牌縮放）、`showPrewin`、`hidePrewin`、`doQuickStop`；新增 `isPrewinPlaying`、`startScatterLoopFor` |
| `G1028_Wheel` | `Wheel/Wheel` | **未掛上，不會跑** |
| `G1028_Symbol` | `Wheel/Symbol` | `changeSymbol`（與底層相同） |
| `Feature/G1028_Combo` | `Feature/FeatureRemote` | **Cascade 主迴圈**：`startFeature` → `Drop` → `playCombo`；`parseData`、`showAward`、`ChanceSymbol`、`playPostWinBingo`、`UpSymbolToWild`、`syncHiddenRowsOfStillReels`、`dropReel`、`startClear`、`startDropSingle` |
| `Feature/G1028_DropModule` | `Wheel/DropModule` | 空子類 |
| `G1028_DropSymbolPrefabController` | `Wheel/DropSymbolPrefabController` | 覆寫 `init`、`showAnimation`、`hideOffClipping(_, rebuild)`、`clearAllPrefab`、`endAnimation`、`onPrepareSpin`、`spawnAnimation`（Spine 版）；新增 `getBingoAnimDuration`、`playOneShot`、`countPlayingLandingAnim`、`waitForLandingAnimations`、`forceShowStaticForPositions`、`closeScatterOnReel`、`markReelDropping`、`playFrameIn`、`playBingoOnce`、`playWildIn`、`onDropEnd`、`endBingoAnimation` |
| `G1028_SymbolShowPrefabController` | `Wheel/SymbolShowPrefabController` | 覆寫 `createOffClippingTform`（延後建立）、`spawnWheelStopAnimaPrefab`、`showSymbol`、`spawnBingoAnimaPrefab`、`clearAllPrefab`、`hide*AnimaPrefab`、`onPrepareSpin`、`playSymbolStopAudio`、`spawnSymbolStopLoopAnimaPrefab`；新增 `isStopAnimPlaying`、`forceHideStopAnimForPrewin`、`holdForExternalBingo`、`releaseExternalBingo`、`forceRevealPositions` |
| `G1028_AwardController` | `Award/AwardController` | `ensureShowFrameWheelBlock` 自動補接線 |
| `G1028_PrewinController` | `Wheel/PrewinController` | 欄位 null 防呆、補播聽牌 spine |
| `FreeGame/G1028_Drop` | `SpecialGame/FSM/StateBase` | FG 的 cascade state：閒置看門狗、`onComboFinished`、`playScatterBingo`、`playAward` |
| `FreeGame/G1028_Spin`、`G1028_FreeGame` | StateBase／SpecialGame | `spinAll(SpecialGame)`；訂閱 `eventAllStopped` 切 DROP |

## 2. 一手 Spin 的完整順序（MG）

**① 起轉**：`SlotGDK.eventSpin` → `Combo.onSpin`；MainGameHost → `WheelBlockController.spinAll(Normal)` → `spinAllImpl`；`prepareSpin` 送 `eventPrepareSpin`（Show／Drop 兩套 `clearAllPrefab`）；依 `stopWheelSequenceAry` 各輪 `spinSingle`。

**② 收封包**：`WheelBlockResultArgs.parse`（`SlotModule/Define/Args/WheelArgs.ts`）讀 `result_wheels`、`pre_win_wheels`、`win_special_symbols`；`feature_wheels.End` → `FeatureData(key, value, End)`；`spinRequestImpl` → `setFeatureData` → `stopAll` → `doAllStop`。

**③ 停輪**（`SlotModule/Wheel/WheelBlockStop.ts`）：等 `readyToStopDelayTime` → 依 `sortIndex` 停，間隔 `wheelStopGapTime`（快轉除以 `fastSpinSpeedMultiple`）；聽牌輪先 `showPrewin(i)` 再延遲 Prewin 設定的 gap → `wheel.stop(result)` → `eventWheelStopped` → `onSingleWheelStoppedImpl`：`hidePrewin` → SingleEnd Feature → **`eventSingleWheelStopped`**（只能有一個訂閱者：SymbolShow 套）→ 全停 `allStopped()`。

**④ 派發 Feature**：`eventAllStopped`（FG 在此切 DROP）→ `featureController.playFeatureProcess(End)` → 用 key 找到 Combo → `startFeature` + `playFeature`（`isPlaying=true`）→ `doWaitFeatureFinishedImpl` 每個 FixedTimestep 輪詢 `isPlaying`。**MG 這段沒有逾時保護。**

**⑤ Combo 進場**（`startFeature`）：`_comboEpoch++`、`resetSpinData()`（0 combo 也要清）、呼叫 `Drop()`。

**⑥ `playCombo`：`for (const data of comboData)` 依序，每個 await 之後檢查 `isStaleEpoch`**
- a. 心跳：送 `ComboProgress`（給看門狗）。
- b. `parseData`。
- c. （G1028 專屬）圖騰換牌 `ChanceSymbol`。
- d. `dropModule.updateDropInfo(false)`。
- e. 掃 `RemovePos`，全 0（Terminal Cascade）→ 等 0.3 秒，跳過消除掉落。
- f. `showAward()` **不 await，與後面並行**：上方板滾分、乘倍、`addPlayerBalance`、下 bar `eventShowWinAnimCount`。
- g. 中獎與消除（`Promise.all`）：
  - **消除** `startClear(RemovePos)`：先 `HideOffClipping(bingo, rebuild=false)` → `dropModule.setClearEffect`（送 `eventStartClear` → `ShowAnimation(EnumBingo)` → 等 `bingoTime` → `EndAnimation(EnumBingo)`）；同時等實際 spine 長度（`getBingoAnimDuration`，拿不到用 1.5 秒），兩者取長。
  - （G1028 專屬）金框轉 Wild。
- h. （G1028 專屬）倍率跑道。
- i. **掉落補牌**：只對有消除的輪 `dropReel(bingo, reel)`，每輪間隔 0.15 秒（不 await，錯開重疊）。`dropReel`：
  1. `closeScatterOnReel`（收掉這輪會往下掉的 isOffClipping symbol 的動畫／複本／Loop）
  2. `markReelDropping(true)`
  3. `dropSingleWheel(bingo, i, prewin=true, resolve)`（`DropModule.ts`）：`setSingleDropSymbolPos` 把 symbol 往上推（消除格數 × 格高）→ `setWheelData` 只換這一輪成 `FallWheelExtra` → `resetSymbolSingle` 開靜態張
  4. `singleWheelDropingAsyncImpl`（`DropModuleDroping.ts`）由下往上逐顆 tween：落下 `dropTime` → 落地播 `wheelStopAudio` 並送 `ShowAnimation(EnumWheelStop)`（prewin=true 才逐顆播）→ 彈 `bounceUpTime`／`bounceDownTime` → 每顆間隔 `symbolGapTime` → 最上格完成：`EndAnimation(WheelStop)` → `eventDropEnd(i)` → `finishCallBack`
  5. finally `markReelDropping(false)`，再送 `HideOffClipping(bingo, rebuild=true)`
- j. 本輪收尾：等 0.5 秒 → `await Promise.all(dropPromise)` → `syncHiddenRowsOfStillReels`（沒消除的輪的上下緩衝格同步成 `FallWheelExtra`）→ `await awardDone` → `eventClearBingoData` → 下一筆。

**⑦ 全部跑完**：`eventShowWinAnimCount(total)`、總分板、`eventClearBingoData`、`updatePlayerBalance`。

**⑧ 交還主流程**：`await waitForLandingAnimations()`（掉落 Promise 只代表位移＋彈跳結束，不代表 spine 播完）→ 送 `ComboFinished` → `playEnding()`（`isPlaying=false`、`eventFinished`）→ `FeatureController.playFeatureEnding` → `WheelBlockController.finished()` → MainGameHost 進 ShowAward → AfterShowAward → 有 `win_special_symbols` 時進 FG。

**FG 差異**：`G1028_Spin` 進場 `spinAll(SpecialGame)` + `sendCommand`；`G1028_FreeGame.stopWheels` → `spinRequest` + `stopAll`；`eventAllStopped` → 切 DROP；同一個 Combo 跑，`ComboFinished` 由 `G1028_Drop.onComboFinished` 接：MaxWin → `playAward()` → END／EXTRASPIN／SPIN。

### 完成訊號
| 步驟 | 訊號 |
|---|---|
| 停輪 | `eventWheelStopped`／`eventAllStopped` |
| Feature | `FeatureRemote.isPlaying` + `eventFinished` |
| 消除 | `bingoTime` 與實際 spine 長度取長 |
| 單發表演 | 等函式回傳 duration；節點由 spine complete 或 `scheduleOnce(duration+0.1)` 收 |
| 掉落 | tween `.call` → `finishCallBack` |
| 落地動畫 | `countPlayingLandingAnim()==0`（0.05 秒輪詢，上限 1.5 秒） |
| 報獎滾分 | `await awardDone` |

### 時間參數位置
| 位置 | 參數（G1028 值） |
|---|---|
| `WheelBlock.prefab`（+ 場景 override）`WheelRotateSetting` | Normal：speed 30、`readyToStopDelayTime` 0.2、`wheelStopGapTime` 0.15、`breakAndBoundTime` 0.125；Prewin：speed 25、gap 1.0；可另加 SpecialGame 一筆 |
| 同上 `WheelDropSetting[0].normal/fastWheelDropInfo` | `dropTime` 0.2/0.1、`bounceHeigh` 7、`bounceUpTime` 0.1、`bounceDownTime` 0.3、`symbolGapTime` 0.03 |
| `DropModule` @property | `bingoTime` 1、`splitTime` 0.6、`wheelGapTime` 0.2（只有整盤 `drop()` 用）、`bingoAudioName`、`wheelStopAudioName` |
| `<G>_Combo` | `chanceSwapMinWait`；寫死的 0.15／0.5／0.3 |
| `<G>_DropSymbolPrefabController` 常數 | `FALLBACK_BINGO_DURATION` 1.5、`LANDING_WAIT_INTERVAL_SEC` 0.05、`LANDING_WAIT_TIMEOUT_SEC` 1.5 |
| SymbolShowPrefab | `stopAnimationDelay` 0.25 |

## 3. 封包欄位對應

- MG：`data.wheel_blocks[0]`；FG：`sg_map.SpinResult[0]`。
  - `result_wheels`：Raw 盤面含上下緩衝格（長度 = 可視 + 2）→ `resultAry`
  - `pre_win_wheels` → `_prewinAry`；`win_special_symbols` → `scatterAry`
  - `feature_wheels.End[0].<key>` → `FeatureData.value = ComboData[]`

每筆 CascadeInfo（`parseData`）：
| 欄位 | 用途 |
|---|---|
| `RemovePos`（可能是 `{"0":[..]}`，1=消除） | 先 `toArray2D` → `dropData.bingoSymbol`／`clearSymbol`；決定有無消除、哪些格播 Bingo、哪些輪掉落 |
| `FallWheelExtra`（Raw 含緩衝格） | `dropData.resultWheels`：掉落後盤面＋`syncHiddenRowsOfStillReels`；長度必須等於 `symbolAry.length`，否則 error 並跳過 |
| `Multiplier`、`BaseWin`、`AwardedWin`（沒有就用 `Win`） | 報獎；Max Win 要用 `AwardedWin`，`BaseWin` 也限制在它以下 |
| `TotemSymbol`、`TotemChanges`、`PostWinChanges` | G1028 專屬（換牌、轉 Wild） |

- 座標換算：`symbolAry[visRow + wheel.outOfTopSymbolAmount]`。
- 迭代：同步 `for…of` 逐筆 await。最後一筆固定是 Terminal Cascade（`RemovePos` 全 0）。

## 4. 場景／Prefab 結構與接線

- **`Canvas/GameRoot/WheelBlock`**（WheelBlock.prefab 實例）根節點掛 `<G>_WheelBlockController`（`playMode=Rotate`、`stopWheelSequenceAry`、`featureController` 由場景 override 指到 `MainGameHost/FeatureController`）。
  - 不對稱盤面用多個 `MaskN`（`cc.Mask`）依高度分組；每個 `WheelN` 掛 `Wheel`：`visibleSymbolAmount`、`outOfTop=1`、`outOfBottom=1`，`symbolAry` 數量 = 可視 + 2。
- **`Canvas/GameRoot` 子節點順序 = 圖層順序（越後越上層）**：…、**`AnimaRoot`**、**`OffClippingRoot`**（Show 套／一般停輪）、**`DropOffClippingRoot`**（Drop 套／cascade）、…、`WheelMaskController`、`PrewinRoot`、…
  - `DropSymbolPrefabController.init` 依 `setting.sortIndex` 在 `animaRoot` 底下動態建動畫層；`isOffClipping` 的 symbol 另在 `offClippingRoot` 建複本層。
- **`Canvas/MainGameHost`**：
  - `WheelBlockControllerManager.wheelControllerList[0].wheelBlock` → WheelBlock。
  - `SymbolSetting`（每個 symbol 一筆）。
  - `AwardController.showFrameObj[0].wheelBlockControllerEx` 必接。
  - **`FeatureController`**：`featureRemoteList=[{key:"<封包 key>", node:自己}]`，`<G>_Combo` **掛同一個節點**。
  - `SymbolShowPrefab`：`SymbolShowPrefabRule` + `<G>_SymbolShowPrefabController`（`offClippingSymbolTform=OffClippingRoot`、`animaPrefabTform=AnimaRoot`、`symbolShowSpawnPool`、`wheelBlockControllerEx`、`dropModule`、每個 symbol 一筆 SymbolShowSetting）。
  - `DropModule`：`wheelBlockController`（TargetOverride）。
  - `DropSymbolPrefabController`：`dropModule`、`pool`、`animaRoot`/`upperRoot`=AnimaRoot、`offClippingRoot`=DropOffClippingRoot、`objID=0`；`setting` 每個 symbol 一筆 `DropSymbolShowSetting`（`stopAnima`、`stopLoopAnima`、`bingoAnima`、`splitAnima` 各 `{prefab, animName, hideSymbol, audioKey}`），Scatter 設 `isOffClipping=true`。
- **跨 prefab 接線都存在場景的 `cc.TargetOverrideInfo`**，`.scene` 裡欄位是 null 不代表沒接；曾在存檔時整條掉線。用 MCP `component_get_component_info` 查 live 值。

## 5. 通用 vs G1028 專屬

**任何 cascade 老虎機都能沿用**
- `FeatureRemote` 骨架的 Combo 執行器：`startFeature`（換世代＋reset）→ `Drop` → `playCombo` 迴圈 → `waitForLandingAnimations` → `playEnding`。
- `toArray2D`、`parseData` 寫入 `MainGameDropData`。
- `startClear`、`dropReel`／`startDropSingle`、`syncHiddenRowsOfStillReels`。
- `<G>_DropSymbolPrefabController` 幾乎整支（Spine 版 `spawnAnimation`、Bingo 保護、`endBingoAnimation` 保持隱藏、offClipping 守衛、`playOneShot`／`playBingoOnce`、落地動畫等待、`forceShowStaticForPositions`、同幀音效去重）。`closeScatterOnReel` 移植時改成「所有 `isOffClipping` 的 symbol」，不要寫死 Scatter。
- `<G>_SymbolShowPrefabController` 三組修補：`symbolEx` null 安全清理、延後建立上層複本、外部接手 Bingo 的 hold／release。
- `<G>_WheelBlockController` 的聽牌變速、聽牌 Scatter Loop、Rotating 期間擋急停（細節見 `slot-prewin-effect` skill）。
- `G1028_Drop` 的閒置看門狗＋心跳＋token。
- `ensureShowFrameWheelBlock`。

**G1028 專屬**：3-4-5-5-4-3 盤面與遮罩分組、`G1028_Define` 常數；Totem／Chance 換牌與拖尾；金框轉 Wild；倍率飛行與跑道、BGM 換級；兩段滾分；Scatter 停輪音遞進；聽牌場景縮放；FG 再觸發 Scatter 播兩次；前一款 S208 殘留（`MOCK_S208`、Boxing 欄位）。

## 6. 保險機制與陷阱

**保險**
1. FG 閒置看門狗 `COMBO_IDLE_TIMEOUT_SEC=15`，`ComboProgress` 心跳重推。**MG 沒有**，`doWaitFeatureFinished` 會無限輪詢。
2. 世代：`_comboEpoch`／`isStaleEpoch` 每個 await 後檢查；FG `_enterToken`、`_cancelAward`。
3. `waitForLandingAnimations` 用輪詢次數算逾時（遊戲暫停不燒預算），逾時 warn 後放行。
4. `spawnAnimation`：complete + `scheduleOnce(duration+0.1)`；`playOneShot` 保證 `onComplete` 一定呼叫一次。
5. 換牌：等完後用 `pendingSwaps` 補做一次（`swapped` 旗標防重複）。
6. 聽牌：`startScatterLoopFor` 最多 60×0.05 秒後強制開 Loop；峰值速度限制在格距×0.9。
7. 自動補接線＋印 error。

**陷阱**
- 兩套停輪動畫物件池互相看不到；Drop 套**不要**訂閱 `eventSingleWheelStopped`。
- 掉落 Promise 在彈跳結束就 resolve，不等 spine → 收尾前一定 `waitForLandingAnimations`。
- `eventDropEnd` 比 `finishCallBack` 早，底層會自動重建上層複本 → `dropReel` 收尾再送一次 `HideOffClipping(rebuild=true)`。
- 上層複本是建立當下的座標快照，不會跟著動：掉落前關、掉落中的輪不建、落地動畫播完才建。
- 底層 `showAnimation` 會先 despawn 該格現有動畫 → 落地 `EnumWheelStop` 會砍掉還在播的 `EnumBingo`，要保護。
- 底層 `endAnimation(Bingo)` 會 `symbol.show()` → 消掉的格子冒回來；改成保持隱藏，等 `resetSymbolSingle`。
- `setClearEffect` 只等 `bingoTime`，要和實際動畫長度取長；`EnumBingo` 不能設 loop。
- spine：用 `complete` 不用 `end`；`findAnimation()?.duration` 可能 0；pool 重用前清 `CompleteListener`；`clearTracks` 會送 end，要先解 listener。
- Server 二維陣列可能是 `{0:[..]}` 物件 → 一律 `toArray2D`。
- 沒消除的輪，上方不可見格會被 server 延後回填，必須同步，否則下一輪掉下來的圖不對。
- 0 combo 的手必須 `resetSpinData`。
- 不要借共用事件當內部訊號。
- 場景 @property 沒接 → `onLoad` 拋錯 → 整個元件靜默失效。
- `wheelSpinAudioName` 沒有 @property，只能在 `init` 用程式設。
- 底層 `DropSymbolPrefabController` 只認 `cc.Animation`，Spine 必須遊戲層覆寫 `spawnAnimation`；底層讀不到 `DropAnimaPrefabArgs.audioKey`，音效要自己播。
- 底層 `WheelBlockController.getRotateSetting` 的 Drop 模式判斷寫反（`if (dropSetting)`），用 Drop playMode 時會踩到。
