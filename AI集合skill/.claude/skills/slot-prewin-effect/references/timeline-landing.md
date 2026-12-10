# 時間表驅動的聽牌轉速＋關鍵影格收停（照競品）

WildFrontier 2026-10-08 依競品 Wild Bounty Showdown 的參數實作，程式在 `assets/Game/Script/G1028_WheelBlockController.ts` 的「聽牌轉速與收停」區段。

## 參數（全部是 Controller 的 @property）

| 欄位 | 預設 | 意義 |
|------|------|------|
| `prewinFastHps` / `prewinKneeHps` / `prewinEndHps` | 28.1 / 5.7 / 2.9 | 主減速起速、慢滑起速、收停前速度（H/s，H = 格距） |
| `prewinMainStart[]` | -0.015, -0.016, -0.039, -0.082 | 主減速起點（秒，負值 = 光框亮前已在減速） |
| `prewinKnee[]` | 1.455, 1.484, 1.441, 1.448 | 慢滑開始 |
| `prewinTerminal[]` | 3.203, 3.003, 2.903, 2.503 | 收停開始 |
| `prewinRelayDelay[]` | 0.033, 0.067, 0.067, 0.033 | 主要落回（0.234s）後再過多久呼叫 `stopped()` |

陣列依「本手第幾個聽牌輪」取值，超過筆數就用最後一筆。等待中的輪轉速是場景 `wheelRotateInfoList` 的 Normal／SpecialGame（28.1 H/s = 42.15 px/幀）。

## 運作方式

1. **`showPrewin` → `planPrewinMotion`**：以每步中點速度算出 N = terminal/F 步的位移。目前位置到下一個換圖點的距離記為 `toNext`，選最接近的換圖點 k，把總位移縮放成 `toNext + (k−1)H + 0.5px`，讓第 N 步剛好轉過第 k 個換圖點。縮放幅度實測不到 1%。
2. **反推 stop()**：結果有 n 張，要在第 (k−n) 個和第 (k−n+1) 個換圖點的中間呼叫 `stop()`，這樣第 n 張結果剛好在第 N 步換進來，觸發 BreakToBound。用模擬驗證過：200 次隨機起始位置，誤差都是 0 步。
3. **`stopSingleDelay` 覆寫**：聽牌輪的底層計時器改成保險（計畫時長 + 1 秒），把 `pendingStop` 存起來，由 `fixedUpdate` 依步數呼叫 `stopSingle`。`stopSingle` 覆寫後保證只會 stop 一次。
4. **收停接管（B1）**：在 `init` 用閉包包住每個轉輪實例的 `breakAndBound`。只對 `_landingTakeover` 裡的輪播關鍵影格，其他輪照舊走底層。底層原本會發的事件、停輪音和特殊閃爍都要照樣處理。
5. **關鍵影格**：12 個點，Cubic Hermite 插值，上抽和下偏的極值點切線為 0。第 0 點改用實際位置起算（底層在轉過換圖點那步收停，會多走不到一步）。位移公式是 `origin + directVector × offset × H`。
6. **接力**：在 `LAND_MAIN + relayDelay` 呼叫 `stopped()`，底層會接著停下一輪，並觸發 `hidePrewin`（最後一輪則在這時讓鏡頭回復）。殘餘回彈另外播到 0.5 秒；如果下一手已經起轉就不再動它。

## 注意

- 位移計畫依賴 `this.resultAry[wheelIndex].length`（結果張數 = 可見格 + 上下各一格緩衝），而且要在 super.showPrewin 之後建立。
- 收停用 `tween` 的 `onUpdate(target, ratio)`。3.8.8 的 ratio 是原始線性值，正好拿來當時間。
- 速度上限仍然是圖距：28.1 H/s = 42 px/幀；turbo × 1.5 = 63 px/幀，都小於 81。
- 改參數的流程：欄位一旦被場景存過就要改場景值（見 pitfalls 第 5 點）。用 MCP 改場景前，先確認 Editor 目前開的是遊戲場景，不是 `scene-2d` 預設空場景。
