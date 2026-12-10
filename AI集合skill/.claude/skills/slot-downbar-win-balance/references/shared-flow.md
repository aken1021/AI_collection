# 共用層呼叫鏈（下 bar WIN 與總資產）

行號以 Slot_Client_Mayari2000（SlotCommon d6cc042、SlotModule 156f085）為準，其他專案版本不同時用函式名搜尋。

## WIN 欄：`SlotCommon/Components/SlotDownBar/Scripts/Controllers/GameWinCtrl.ts`

| 函式 | 誰呼叫 | 做什麼 |
|---|---|---|
| `init()` | SlotUI（不在 onLoad） | `SlotGDK.instance.bottomBarGameWinLabelNode = gameWin.node`；`useCert` 時 `setIsMoney(true)`；`closeWinTxtWithZero` 時隱藏 |
| `onSpin()`（private） | `SlotGDK.eventSpin` | `gameWin.setCurrentNumber(0)`（**不清目標分數**）並依 `closeWinTxtWithZero` 顯示／隱藏 |
| `rollGameWin(win, duration = 1, showStopAnim = false)`（private） | `SlotGDK.rollGameWin`（= `PlatformGDK.rollGameWin`）、`SlotGDK.eventShowWinAnimCount` | `gameWin.setTargetNumberAnimationEx(win, duration)` |
| `stopRollAndSet()`（private） | `SlotUIBtnEvent.TakeClicked` | `setNumberToStop()` 跳到目標值 |

舊版 SlotCommon 訂的是 `PlatformGDK.rollGameWin`，新版訂 `SlotGDK.rollGameWin`（SlotModule e06e92f 之後才有）。兩邊版本沒對齊時 `onLoad` 第一個訂閱就拋 `Cannot read properties of undefined (reading 'insert')`，後面的訂閱全部沒掛上。`init()` 不在 onLoad，所以 `bottomBarGameWinLabelNode` 仍然有值 → DownBarWin 從它往上找 GameWinCtrl。

其他訂閱 `eventShowWinAnimCount` 的：`GameMessageCtrl.showYouWin`（跑馬燈「You won a total of …」）、舊下 bar `Common/Script/InputController.ShowWinAnimCount`。

Recovery：`InputControllerBase.receiveStartGameData`／`receiveInGameStartGameData` 在 `total_win_amount > 0` 時 `SlotGDK.rollGameWin.notify(total_win_amount, 0)`。

## NumberAnimation（`CommonModule/Script/UIComponent/NumberAnimation.ts`）

- `setTargetNumberAnimationEx(target, countTime)`：base = current，`countTime <= 0` 夾成 0.1 秒，依 `updateFPS` 算每步增量，`isAnimFinished = false`。
- `update`：`target !== current` 就加增量，超過就等於 target；相等且 > 0 時 `finishDelegate.notify()` 並結束。
- `setCurrentNumber(x)`：**只改 current**，target 與步幅不動 → 正在跑分時呼叫，會從 x 繼續跑向舊 target。
- `setNumberToStop(x = target)`：current 與 target 都設成 x（真正的歸零／定值）。
- 客製下 bar 的 `SlotUI.prefab` 可能把 WIN 欄換成 NumberAnimation 子類（例 `G1111_DownBarWinNumber` 把跑分上限壓到 0.5 秒），改行為前先看 prefab 裡 `GameWinCtrl.gameWin` 指到哪個元件。

## 總資產：`SlotCommon/Components/SlotDownBar/Scripts/Controllers/AssetDisplayCtrl.ts`

| 函式 | 觸發 | 做什麼 |
|---|---|---|
| `onSpinStart()` | `InputControllerBase.startSpin`（非 spinData）、`startSpecialSpin`（非 FreeSpin、非 BuyBonus／Item） | Credits = `balance − currentTotalBet − linkingJpBet`（先扣），同步 `visibleBalance` |
| `updatePlayerBalance(coin = null)` | `PlatformGDK.updatePlayerBalance` | `visibleBalance = coin ?? UserInfo.balance`，`credits.setNumberToStop`（不滾，直接跳）；ScoreBox 版更新 entries／winnings |
| `addBalance(win)` | `PlatformGDK.addPlayerBalance` | `visibleBalance += win`；ScoreBox 版 winnings 加上去但不超過 `UserInfo.winnings` |

`InputControllerBase`（`SlotCommon/Components/SlotDownBar/Scripts/InputControllerBase.ts`）：

- `receiveSpinData` → `updatePlayerAsset(data)`：只寫 `UserInfo.instance.balance`（依平台 logo：Joya `balance.Coin`、playgd／magiccity `playerInfo.playerEntries`、預設 `data.balance` 或雙幣格式），**畫面不動**。
- `onShowAwardFinished`（訂 `SlotGDK.eventShowAwardFinished`）：`GamePlayMode.Normal` 時 `updatePlayerBalance.notify()` → 畫面跳到 server 餘額。
- `onSpecialGameEnded`：`updatePlayerBalance.notify()`。
- BuyBonus：`BuyBonusController` 自己 `updatePlayerBalance.notify(currentBalance − cost)`。

`AwardController`（`SlotModule/Award/AwardController.ts`、`AwardStateMachine.ts`）：

- ShowWin 狀態呼叫 `host.showWinNumAni()`；base 版送 `eventShowWinAnimCount(totalWin, winLabelRollTime)` 與 `eventShowThisWin(thisWin)`。
- End 狀態：`removeEventRegister()` → `eventShowAwardFinished.notify()` → `AwardController.finishEvent.notify()` → `scatterStopped = false`。
- `AwardData.winLabelRollTime`：HostSettingJson `winLabel.<smallWin|bigWin|megaWin|superWin|specialWin>.duration`；`winLabelAniTime` 是大獎彈窗秒數（`winEffect.<tier>.duration`），兩個不要搞混。
