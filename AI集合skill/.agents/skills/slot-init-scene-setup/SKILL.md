---
name: slot-init-scene-setup
description: 當使用者說「幫我填好 InitScene 各項參數」「設定 RemotePlugin」「新 clone 的專案幫我設定 InitScene」時使用。在 IGS Cocos slot 專案剛 clone 完後，把 assets/0_Common/Scene/InitScene.scene 內 RemotePlugin(GameSetting) 元件的開發用參數一次填好：GameID/GameName 由使用者指定（先從場景檔名推測再確認）、直/橫版由使用者回答、Account 由使用者指定，其餘欄位一律套用固定的標準值。回覆一律使用繁體中文。
---

# 填寫 InitScene 的 RemotePlugin 參數

## 這是什麼

每個 slot 專案剛 clone 下來，`InitScene` 裡 `GameSetting` 節點上的 `RemotePlugin.ts`
（`@ccclass('GameSetting')`）都是預設值（`gameID: 0`、`gameName: "GameName"`、
`gameServer` 是某台內網 IP…），必須改成本機開發用的設定才跑得起來。
這個 skill 就是把那一整組參數一次填好。

- 場景檔：`assets/0_Common/Scene/InitScene.scene`（注意這是 **submodule `0_Common`**，
  改完會讓 submodule 變 dirty，這是正常的本機開發設定，通常不提交）
- 元件在場景檔裡的 `__type__` 是一串 script uuid，**不要用名字找**；
  用「含有 `gameID` 欄位的那個物件」定位即可（腳本已經這樣做了）。

## 步驟

### 1. 先偵測，蒐集可推測的資訊

```
ls assets/Game/Scene/Scene_*.scene
```

從檔名 `Scene_G<數字>_<名稱>.scene` 推測：

- `GameID` = 檔名中的數字（例 `Scene_G1026_BrawlRooster.scene` → `1026`）
- `GameName` = 數字後面的名稱（→ `BrawlRooster`）
- `GameScene` = **完整檔名去掉副檔名**（→ `Scene_G1026_BrawlRooster`）

找不到、或找到多個 `Scene_*.scene` 時不要猜，直接請使用者指定。

### 2. 一次問完所有要使用者決定的事

用一輪 AskUserQuestion 把下面三項問齊，**不要分多次問**：

1. **GameID / GameName** — 把步驟 1 推測出來的值列出來請使用者確認或修改。
   若使用者在指令裡已經講了（例：「1026 BrawlRooster」），就不用再問。
2. **直版 / 橫版** — 決定 `supportLandscape` 與 `supportPortrait`：
   - 直版 → `supportPortrait: true`、`supportLandscape: false`
   - 橫版 → `supportLandscape: true`、`supportPortrait: false`
   - 支援直橫轉換 → **兩個都 true**
3. **Account** — 登入用的測試帳號（例：`eating_fg3`）。

使用者已經在指令裡講明的項目就略過不問，只問缺的。

### 3. 寫入

把值寫成一個 JSON 檔（放 scratchpad），再跑本 skill 附的腳本：

```
python <skill目錄>/fill_init_scene.py assets/0_Common/Scene/InitScene.scene <scratchpad>/values.json
```

腳本只會改目標鍵的 value，不重新序列化整個檔案，所以 diff 最小、Cocos 的排版不會被打亂；
場景檔裡不存在的鍵會被略過並列出來（正常，見下方注意事項）。

### 4. 回報

把腳本印出的 changed 清單整理成表格回報，並標明哪幾項是使用者指定的。

## 欄位對照表

| 欄位 | 值 | 來源 |
|---|---|---|
| `gameID` | 使用者指定（可從場景檔名推測） | 使用者 |
| `gameName` | 使用者指定（可從場景檔名推測） | 使用者 |
| `gameServer` | `lobby-http,slot-http` | 固定 |
| `gameScene` | 該專案 `Scene_` 開頭的場景檔名（不含副檔名） | 偵測 |
| `useApiServer` | `true` | 固定 |
| `supportLandscape` | 依直/橫版回答 | 使用者 |
| `supportPortrait` | 依直/橫版回答 | 使用者 |
| `supportBuyBonus` | `true` | 固定 |
| `isManualLogin` | `false` | 固定 |
| `debugMode` | `true` | 固定 |
| `useBundleLoad` | `true` | 固定 |
| `useNextJsHtmlInfo` | `false` | 固定 |
| `defaultUrl` | `mid=2&currency=THB&logo=acewin` | 固定 |
| `connectLocalDevServer` | `false` | 固定 |
| `macrossPlatformUrl` | `https://macross-platform-ingress.acewin-test.com` | 固定 |
| `agentId` | `21001_rd4qc_single_01` | 固定 |
| `agentKey` | `31b2ba16e5a6293b47110912581b27a624466bf6` | 固定 |
| `lang` | `zh-cn` | 固定 |
| `balance` | `1000000` | 固定 |
| `account` | 使用者指定 | 使用者 |
| `initGameScene` | `SlotGame` | 固定 |

完整的 values.json 範本（直版、GameID 1026 的例子）：

```json
{
  "gameID": 1026,
  "gameName": "BrawlRooster",
  "gameServer": "lobby-http,slot-http",
  "gameScene": "Scene_G1026_BrawlRooster",
  "useApiServer": true,
  "supportLandscape": false,
  "supportPortrait": true,
  "supportBuyBonus": true,
  "isManualLogin": false,
  "debugMode": true,
  "useBundleLoad": true,
  "useNextJsHtmlInfo": false,
  "defaultUrl": "mid=2&currency=THB&logo=acewin",
  "connectLocalDevServer": false,
  "platform": 0,
  "macrossPlatformUrl": "https://macross-platform-ingress.acewin-test.com",
  "agentId": "21001_rd4qc_single_01",
  "agentKey": "31b2ba16e5a6293b47110912581b27a624466bf6",
  "lang": "zh-cn",
  "balance": 1000000,
  "account": "eating_fg3",
  "initGameScene": "SlotGame"
}
```

## 注意事項

- **新舊版 RemotePlugin 欄位不一致是正常的。** 較新的 `RemotePlugin.ts` 多了
  `platform`（EditorPlatformType，`0` = Macross）、`currency`、`displayDigit`、`displayRatio`，
  但舊場景檔裡沒有這些鍵 → 腳本會回報 skipped，Cocos 載入時會自動補上預設值
  （platform 預設就是 Macross，正是要的），不必處理。
  新版把 `macrossPlatformUrl` / `agentId` / `agentKey` 設成只有 `platform = Custom` 才顯示，
  但照樣寫入沒有副作用。
- **`supportBuyBonus` 固定填 `true`** 是沿用標準設定。若該專案實際上沒有 Buy Bonus 功能，
  填完後提醒使用者可自行取消勾選。
- `gameServer` 填 `lobby-http,slot-http`（逗號分隔，不是句點）。
- 腳本會直接覆寫場景檔。若使用者同時開著 Cocos Creator，編輯器可能在存檔時把記憶體中的舊值寫回去；
  這點使用者已表明不用特別提醒，但若發現改動消失，請使用者關掉編輯器後重跑。
