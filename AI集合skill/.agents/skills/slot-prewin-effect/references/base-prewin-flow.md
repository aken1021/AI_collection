# 底層聽牌流程（SlotModule）

路徑都以 `assets/SlotModule/Wheel/` 為根目錄。行號以 WildFrontier 使用的版本為準，其他專案的 submodule 版本可能不同，用函式名搜尋即可。

## 時間線（Rotate 模式）

```
spinAll(GamePlayMode)                        WheelBlockSpin.ts  spinAllImpl
 └ 每輪 spin(getRotateSetting(mode))          Wheel.spin → setRotateInfo(_info)
     rotationSpeed = _info.wheelRotateSpeed（turbo＋Normal 模式再 × fastSpinSpeedMultiple）

WheelBlockController.update(dt)              dt 累積，每 1/60 秒呼叫一次 fixedUpdate()
 └ fixedUpdate → 每輪 wheelBlockUpdate → rotate() → rotateMove()
     rotateMoveImpl：每幀 currentRotationSpeed = rotationSpeed，位移 = 方向 × 速度
     （沒有任何加減速：addForce / initRotateSpeed 雖然有存，但底層沒用到）

收到結果 → doAllStop → doWheelsStop(stopDelayTime)    WheelBlockStop.ts
 └ 輪到某輪停：
     若 isPrewin && _prewinAry[wheelIndex] === 1：
        showPrewin(wheelIndex)
          ├ wheel.setRotateInfo(Prewin 設定)  ← 速度在一幀內直接換成 Prewin 的 wheelRotateSpeed
          └ eventPrewinStart.notify(ctrlIndex, wheelIndex)  → PrewinController 開特效、播音效
        wheelDelayTime += Prewin.wheelStopGapTime          ← 聽牌輪多轉的時間
     stopSingleDelay(wheelDelayTime, ...) → stopSingle → wheel.stop(results)
        Stopping：每經過一個換圖點，就把一張結果圖換進來（速度 = rotationSpeed）
        結果佇列換完 → BreakToBound → breakAndBound()
          ├ 用 breakSneakingSpeed 走 breakSneakingTime「幀」（欄位名叫 Time，實際是幀數）
          └ tween 回原位（breakAndBoundTime 秒）→ stopped() → eventWheelStopped
 └ onSingleWheelStoppedImpl：該輪 _prewinAry === 1 → hidePrewin(wheelIndex)
        └ eventPrewinFinished.notify → PrewinController 關特效、停音效
```

重點：
- 多輪聽牌時，`showPrewin` 和 `hidePrewin` **每個聽牌輪各呼叫一次**。前一個聽牌輪停穩（hidePrewin），下一個聽牌輪才開始（showPrewin）。
- `isPrewin`（底層）代表「這一手的封包有沒有聽牌資料」，一整手都是 true。「當下正在聽牌」要自己用旗標記錄：在 showPrewin 設 true，在最後一個聽牌輪的 hidePrewin 設 false。
- 急停：遊戲層 `doQuickStop` 通常會在 Rotating Feature 進行中擋掉急停。`isQuickStopSkipPrewin && fastspin` 時底層會直接把 `_isPrewin` 設成 false，整段聽牌都跳過。

## `WheelRotateSetting` 欄位的真實意義

| 欄位 | 單位／實際用途 |
|------|---------------|
| `wheelRotateSpeed` | px／fixed step（1/60 秒）。60 ≈ 3600 px/s |
| `wheelStopGapTime` | 秒。Normal：每輪停輪的間隔；**Prewin：聽牌輪多轉的時間** |
| `readyToStopDelayTime` / `readyToFastStopDelayTime` | 秒。收到結果後多久開始停第一輪 |
| `breakSneakingTime` | **幀數**（迴圈 `for i < breakSneakingTime` 每次等一個 fixed step） |
| `breakSneakingSpeed` | px/幀，煞車多滑那段的速度 |
| `breakAndBoundTime` | 秒，回彈 tween 時長 |
| `addForce` / `initRotateSpeed` | 有存但**底層沒用到**，調了不會有任何效果 |

`wheelRotateInfoList` 依 `playModeName` 取設定：1 = Normal（MG）、2 = SpecialGame（FG）、3 = Prewin。找不到對應的就用第 0 筆。

## 可覆寫點

| 方法 | 所在類別 | 可見性 | 用途 |
|------|---------|--------|------|
| `fixedUpdate()` | WheelBlockController | public | 在轉輪移動前改速度（變速首選） |
| `showPrewin(i)` / `hidePrewin(i)` | WheelBlockController | public | 聽牌開始／該輪聽牌結束 |
| `spinAll(mode)` | WheelBlockController | public | 起轉前的保險重置（MG 由 WheelsBlockManager 呼叫，FG 由 GXXXX_Spin 呼叫） |
| `getRotateSetting(mode)` | WheelBlockController | public | 取 Normal/Prewin/SpecialGame 設定 |
| `wheel.setRotationSpeed(v)` | Wheel | public | 改速度（會觸發 onRotateSpeedChanged hook） |
| `wheel.rotationDistance` | Wheel | public（@internal） | 圖距向量，可用來算速度上限 |
| `wheel.wheelStatus` | Wheel | getter | Idle/Rotating/ReadyToStop/Stopping/BreakToBound/Stop |
| `onPrewinStart` / `onPrewinFinish` | PrewinController | public | 每輪聽牌特效 |
| `Wheel.rotateMove` | Wheel | public | 只有在轉輪「真的掛遊戲層子類別」時才有效 |

`Status` 從 `db://assets/SlotModule/Wheel/Wheel` import；`TimeManager.FixedTimestep` 從 `db://assets/CommonModule/Script/Define/GlobalSetting` import。
