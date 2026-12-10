---
name: slot-downbar-win-balance
description: 老虎機下 bar「WIN 贏分欄」與「總資產（Credits／Balance）」的顯示方式與除錯 — 什麼時候滾 WIN、什麼時候歸零、大獎時不跑分、cascade／乘倍／延後跑分、FG 期間資產何時入帳、觸發 FG 那手不要提早入帳。遊戲層用 <G####>_DownBarWin 直接呼叫 GameWinCtrl，資產只用 PlatformGDK.updatePlayerBalance／addPlayerBalance，共用模組一行都不改。當使用者說「下 bar 贏分」「下bar WIN」「WIN 欄」「下 bar 跑分／滾分」「跑分跑不完／一直在跑」「WIN 沒歸零／沒動」「總資產」「餘額」「Credits」「資產提早入帳／沒更新／跳來跳去」「FG 資產」時使用。適用於所有使用 SlotModule／SlotCommon 底層的 Slot_Client_* 專案；遊戲 ID、類別名於執行時從專案推導。
---

# 下 bar 贏分（WIN）與總資產（Credits）顯示

知識來自 **Slot_Client_WildFrontier（G1028）**、**Slot_Client_BrawlRooster（S208）**、**Slot_Client_Mayari2000（G1111）**。
共用層呼叫鏈與 API 細節見 `references/shared-flow.md`；範本程式在 `templates/`。

全程用繁體中文回報。

## 鐵則

1. **不改共用模組**（`assets/SlotModule`、`assets/SlotCommon`、`assets/CommonModule`、`assets/Common`、`assets/0_Common` 都是 submodule）。所有修改只放 `assets/Game`。
2. **WIN 欄一律走遊戲層的 `<G####>_DownBarWin`**（範本 `templates/DownBarWin.ts`），直接呼叫 `GameWinCtrl` 自己的 `rollGameWin`／`onSpin`；遊戲層**不要再送** `SlotGDK.eventShowWinAnimCount`／`rollGameWin` 事件。
   - 原因一：`eventShowWinAnimCount` 也會讓跑馬燈（GameMessageCtrl）先跳「You won a total of …」。
   - 原因二：SlotCommon／SlotModule 版本沒對齊時，`GameWinCtrl.onLoad` 第一個訂閱就拋 `reading 'insert'`，之後的事件訂閱全失效，送事件 WIN 欄不會動。
3. **Game bundle 不能靜態 import `GameWinCtrl`**（它在 SlotDownBar bundle）。只能 `import type`，元件用字串 `'GameWinCtrl'` 取。否則打包後 `Error loading chunks:///_virtual/GameWinCtrl.ts`，整個 Game bundle 載入失敗。
4. **總資產只透過 `PlatformGDK.instance.updatePlayerBalance`／`addPlayerBalance`**，不要直接改 `UserInfo`、也不要直接操作 `AssetDisplayCtrl` 的 NumberAnimation。
5. **開轉歸零要連目標分數一起清**：`GameWinCtrl.onSpin` 只做 `setCurrentNumber(0)`，不清上一手的目標與步幅 → 上一手沒跑完就開轉時，WIN 欄會從 0 繼續跑向上一手分數（自動轉時看起來「永遠跑不完」）。`DownBarWin.resetForSpin()` 會補 `setNumberToStop(0)`。

## 兩個欄位是誰在管

| 欄位 | 共用元件 | 共用層會自己做的事 | 遊戲層要做的事 |
|---|---|---|---|
| WIN（本手贏分） | `GameWinCtrl`（`gameWin: NumberAnimation`） | 訂 `eventSpin` 歸零、訂 `eventShowWinAnimCount`／`rollGameWin` 滾分、TakeClicked 跳到最終值；Recovery 時 `rollGameWin(total_win_amount, 0)` | 覆寫 `AwardController.showWinNumAni`；開轉補 `resetForSpin`；cascade／乘倍等自訂時機自己 `roll` |
| Credits（總資產） | `AssetDisplayCtrl`（`credits`／`entries`／`winnings`） | 開轉先扣押注（`onSpinStart`）；收到 spin 資料只記 `UserInfo.balance`（**畫面不動**）；報獎狀態機 End 送 `eventShowAwardFinished` → `onShowAwardFinished` 在 MG 把畫面同步成 server 餘額；FG 結束 `onSpecialGameEnded` 同步 | FG／觸發 FG 那手控制入帳時機；分段演出（SSSAPI）用 `addPlayerBalance` |

標準 MG 一手（共用層＋本 skill 的遊戲層）：

```
按 Spin ─ AssetDisplayCtrl.onSpinStart：Credits = balance − 押注（先扣）
        ─ GameWinCtrl.onSpin：WIN 顯示 0
        ─ 遊戲層 DownBarWin.resetForSpin：WIN 目標也歸 0（鐵則 5）
收到 spin ─ UserInfo.balance = server 餘額（已含本手贏分），Credits 畫面不動
報獎 ShowWin ─ showWinNumAni → DownBarWin.roll(totalWin, 秒數)
                BigWin 以上秒數傳 0（直接顯示最終值，不跟大獎彈窗的滾分重疊）
                BigWin 以下用 awardData.winLabelRollTime（HostSettingJson winLabel.<tier>.duration）
報獎 End ─ eventShowAwardFinished → updatePlayerBalance()：Credits 跳到 server 餘額
```

## 步驟

### 1. 先看專案現況

- 找遊戲 ID 與前綴：`assets/Game/Script/**/<G####>_*.ts`。
- 找已有的覆寫：`grep -rn "showWinNumAni\|eventShowWinAnimCount\|rollGameWin\|updatePlayerBalance\|addPlayerBalance\|DownBarWin" assets/Game`。
- 確認下 bar WIN 欄掛的是哪個 NumberAnimation（客製 GameDownBar 的 `SlotUI.prefab` 可能掛自訂子類）：prefab 裡找 `GameWinCtrl` 的 `gameWin` 引用。
- 有 `temp/logs/project.log` 就查 `reading 'insert'`（共用模組版本沒對齊的徵兆）。

### 2. 建 `<G####>_DownBarWin.ts`

複製 `templates/DownBarWin.ts` 到 `assets/Game/Script/`（或專案慣用的 Override 資料夾），把 `G____` 全部換成遊戲前綴。import 路徑用 `db://assets/...`，不用相對路徑。檔案寫好後讓編輯器匯入產生 `.meta`（cocos MCP `project_refresh_assets` 刷該資料夾）。

### 3. 覆寫 `showWinNumAni`（`<G####>_AwardController`）

範本 `templates/AwardController-snippet.ts`。重點：

- 不呼叫 `super.showWinNumAni()`（它會送 `eventShowWinAnimCount`）。
- `DownBarWin.roll(awardData.totalWin, winType >= WinType.BigWin ? 0 : awardData.winLabelRollTime)`。
- 跑馬燈：`SlotGDK.instance.eventShowThisWin.notify(thisWin)`（有訂閱才送）＋ `PlatformGDK.instance.showWinMessage.notify(thisWin)`。
- **跑分要等前段演出時**（例：Mayari 等 WinBoard／中 JP 表演）：用 spin 序號擋掉過期的延後跑分，否則上一手的分數會跑進新的一手。

### 4. 開轉歸零

在遊戲層任一個常駐元件訂 `SlotGDK.instance.eventSpin`，呼叫 `DownBarWin.resetForSpin()`（onDestroy 記得 remove）。AwardController 的 `start()` 就可以。

### 5. 自訂時機的 WIN 滾分（cascade、乘倍落地等）

直接 `DownBarWin.roll(值, 秒數)`，值的語意要跟報獎時 `awardData.totalWin` 一致，WIN 欄才不會在 cascade 與報獎之間來回跳：
- MG：本手累計。
- FG：整段 FG 累計 = `max(0, total_win_amount − this_win_amount) + 本手目前演到的累計`，並夾在 `total_win_amount` 以內（MaxWin 截斷）。
跑馬燈要顯示本手累計就另外 `PlatformGDK.instance.showWinMessage.notify(本手累計)`。
cascade 每段**不要**加資產；資產等一整手結束（下一步）。

### 6. 總資產入帳時機

| 情境 | 做法 |
|---|---|
| MG 一般手 | 什麼都不用做，共用層報獎 End 會同步 |
| **觸發 FG 的那一手** | 覆寫 `AwardController.updateState()` 的 `State.End`：要進 FG（`specialGameAgent.checkNextSpecialGame()`）且**不是** SSSAPI 時，不送 `eventShowAwardFinished`，否則 FG 還沒演資產就先入帳。範本見 `templates/AwardController-snippet.ts` |
| FG 每手 | 非 SSSAPI：不動。SSSAPI（URL `socialAPI=true`）：每手報獎結束 `PlatformGDK.instance.addPlayerBalance.notify(thisWinAmount)` |
| FG 結束（TotalWin 面板播完） | `PlatformGDK.instance.updatePlayerBalance.notify()` 一次對齊 server 餘額（totalWin = 0 沒面板也要做） |
| BuyBonus | 共用 BuyBonusController 自己扣，不用管 |

判斷 SSSAPI：`Functions.getURLParameterByName('socialAPI') === 'true'`（`db://assets/CommonModule/Script/Utility/Functions`）。

### 7. 驗收

- 小獎：WIN 跑 `winLabel.smallWin.duration` 秒後停住；Credits 在報獎結束才跳到新餘額。
- 大獎：WIN 直接顯示最終分數；點略過／Take 不影響。
- 自動轉連續中獎：每次開轉 WIN 立刻 0，不會延續上一手的跑分。
- 觸發 FG：進 FG 前 Credits 停在扣完押注的值，FG 結束面板後才一次入帳（SSSAPI 則每手加）。
- 檢查 console 沒有 `[<G####>_DownBarWin]` error（有的話代表找不到 GameWinCtrl，見排錯）。

## 排錯

| 症狀 | 原因 | 處理 |
|---|---|---|
| WIN 一直在跑、跑不完 | 開轉只 `setCurrentNumber(0)` 沒清目標（鐵則 5）；或延後的跑分在下一手才送出 | `resetForSpin` 補 `setNumberToStop(0)`；延後跑分加 spin 序號檢查 |
| WIN 完全不動／Spin 不歸零 | 共用模組版本沒對齊，GameWinCtrl 事件訂閱失效（project.log `reading 'insert'`） | 走 DownBarWin（不靠事件）；版本由使用者自己對齊 submodule |
| 打包後 Game bundle 載入失敗 `Error loading chunks ... GameWinCtrl.ts` | Game bundle 靜態 import 了 GameWinCtrl | 改 `import type` ＋ 字串 `'GameWinCtrl'` |
| 跑馬燈先跳「You won a total of …」 | 遊戲層送了 `eventShowWinAnimCount` | 改走 DownBarWin ＋ `showWinMessage` |
| 大獎時下 bar 數字跟彈窗一起滾 | showWinNumAni 沒區分 winType | BigWin 以上秒數傳 0 |
| 觸發 FG 時資產提早入帳 | 報獎 End 照送 `eventShowAwardFinished` | 覆寫 `updateState`（步驟 6） |
| cascade 期間 Credits 跳來跳去 | 每段 combo 都 add／update 資產 | 拿掉，等一整手結束 |
| FG 結束資產沒更新 | 漏了 Quit／TotalWin 結束的 `updatePlayerBalance` | 補上 |
| 改了腳本預覽沒變 | 編輯器沒重新編譯 | `project_refresh_assets` 刷資料夾 |

## 參考實作

- WildFrontier：`assets/Game/Script/G1028_DownBarWin.ts`、`G1028_AwardController.ts`（`showWinNumAni`、`updateState`）、`Feature/G1028_Combo.ts`（`rollDownBarWin`、`getDownBarGameWin`、`onSpin`）、`FreeGame/G1028_Drop.ts`（SSSAPI `addPlayerBalance`）、`FreeGame/G1028_Quit.ts`（FG 結束 `updatePlayerBalance`）。
- BrawlRooster：`S208_WinUI`、`S208_Combo`、`FreeGame/S208_FreeGame.ts`（`doAfterShowAward`）、`FreeGame/States/S208_Quit.ts`。
- Mayari2000：`assets/Game/Script/Override/G1111_DownBarWin.ts`、`G1111_AwardController.ts`（延後跑分＋spin 序號）。
- 報獎整體流程（狀態機、大獎彈窗）用 `slot-award-presentation` skill。
