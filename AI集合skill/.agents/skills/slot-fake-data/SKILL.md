---
name: slot-fake-data
description: Slot 假資料（LocalGameData）產生器 — 當使用者要求「建假資料」、「建 cmd 假資料」、「做一筆 XX 的 spin/StartGame 資料」、「加一個中獎/觸發 FG 的封包」時使用。適用於所有使用本套 SlotModule 底層的老虎機專案；遊戲專屬參數（盤面、圖騰、押注）於執行時從專案檔案推導，不寫死在本 skill。
---

# Slot 假資料產生器（LocalGameData）

建立 `assets/resources/Game/LocalGameData/*.txt` 假封包，供 `LocalFileController` 在離線模式下模擬 Server 回應。

本 skill 分兩層：
- **通用層**（本文件）：封包格式、接線方式、設計規則 — 綁定 SlotModule 底層，所有遊戲共用
- **遊戲專屬層**：盤面/圖騰/押注等，**每次執行都要從目標專案的檔案重新推導**（見步驟 1），不得沿用其他遊戲的數值

封包要以 server 協定還是 client 程式為準，**動手前先依步驟 0 詢問使用者**。

## 步驟 0：確認是否讀取 server 協定文件（必做，動手前先問）

client 程式只看得出「client 讀哪些欄位」，看不出「server 實際送什麼、怎麼算」，所以一開始要先確認封包規格的來源。

用 `AskUserQuestion` 詢問「是否要讀取 server protocol 文件？」，兩個選項：
- **是**：以 server 協定為準（需要提供資料位置）
- **否**：依 client 程式反推產出

- 使用者的請求裡已經附上協定位置、或已明講沒有協定時，不用再問，直接走對應分支。
- 提問前可先在專案 `doc/`、`docs/` 與上層工作區搜尋檔名含 `protocol`／`協定` 的文件或範例 JSON 資料夾；找到的放進問題描述當候選位置，仍由使用者決定。

### 選「是」：讀取協定

1. **要使用者提供資料位置**（協定文件、範例 JSON 資料夾）。沒給路徑就追問，拿到才繼續；路徑讀不到要回報，不可自行改走「否」。
2. 從協定整理出：頂層結構、各封包（StartGame／Spin／SG 各狀態／Recovery）的欄位、遊戲專屬欄位（`feature_wheels` 的 key、`sg_map` 結構、`extra_info`），以及 server 端計算規則（贏分、上限截斷、SG 次數等）。
3. 拿協定逐項對照 client 解析程式（步驟 2 列的共用層檔案，加上遊戲層的 parse／Feature／SG 程式），**列出不一致處回報使用者，由使用者決定假封包對齊協定還是現行 client**，不可自行選邊。
4. 有範例 JSON 時當回歸測試：產生／驗證邏輯必須先把範例重算吻合，才產生新資料。
5. 步驟 2 的通用格式降為參考；衝突時以協定（或使用者選定要對齊的 client）為準。

### 選「否」：依 client 程式產出

先提醒使用者（可精簡，重點不可省）：

> 沒有 server 協定，只能依 client 程式反推封包格式。假封包可以讓 client 跑起來，**但可能與 server 實際送出的封包無法吻合**：
> - client 讀錯的欄位抓不出來，假封包會跟著 client 一起錯
> - server 端的計算規則（贏分、上限截斷、補牌等）只能推測
> - client 沒讀到的欄位，無法確定 server 會不會送
>
> 適合用來測演出與流程，不能用來驗證與 server 的對接。

接著：
1. 格式依序參考：專案既有 `LocalGameData` → 同模板專案的假資料（只參考結構，數值不可沿用）→ 步驟 2 的 client 解析程式（共用層＋遊戲層）→ 本文件通用格式。
2. 在 `Note.txt` 註明「依 client 程式反推，未經 server 協定確認」，並列出推測的欄位與規則。
3. 回報時再提醒一次，並建議向後端要 3～5 個範例 JSON（無獎、中獎、觸發 SG、SG 中一手、SG 結束），拿到後先逐欄比對。

## 步驟 1：推導遊戲專屬參數（必做）

依序讀取以下檔案，整理出參數表後再開始寫資料：

| 檔案 | 推導出的參數 |
|------|-------------|
| `assets/Game/Script/Setting/*GameSetting.ts` | 遊戲 ID、輪數（MAX_REEL）、每輪可見行數（ROW_CONFIG）、押注段（BET_LIST）、特殊圖騰 ID 與出現軸限制 |
| `assets/Game/Script/Setting/*SymbolConfig.ts` | 圖騰 ID ↔ 名稱 ↔ 類型對照 |
| `doc/spec.md`（或規格書） | 盤面規則、Feature/SG 觸發條件、輪帶實際高度（含緩衝）、賠率表 |
| `assets/Game/Settings/*_HostSettingJson.json` | 現有 fakeDataPath 設定 |
| `assets/resources/Game/LocalGameData/`（若已有檔案） | 既有慣例，新資料保持一致 |

**輪帶高度**：`init_wheels` / `result_wheels` 每軸的陣列長度 = 可見行數 + 2（上下各一格緩衝）。例：可見 5-4-4-4-4-5 → 陣列長度 7-6-6-6-6-7。若規格書有明寫（如 Override 表）以規格書為準。

**max_costs**：Allways 遊戲的總押計算基準（`total_bet = line_bet × max_costs`）。若規格書未定，選一個乾淨數值（如 50）並在回報中註明是暫定值。

## 步驟 2：封包格式

client 解析端 source of truth（client 怎麼讀以程式碼為準；server 會送什麼，步驟 0 選「是」時以協定為準）：
- `assets/SlotModule/Host/MachineHost.ts` — 頂層驗證（`verifyDataCode`）、bet_list 解析
- `assets/SlotModule/Define/Args/GameArgs.ts` — `StartGameExArgs`、`GameStatusArgs`
- `assets/SlotModule/Define/Args/WheelArgs.ts` — `WheelDataArgs`、`WheelBlockResultArgs`、`BingoArgs`
- `assets/SlotModule/Network/Application/LocalFileController.ts` — 檔案載入
- `llm-wiki/llmwiki/06_configs/config__start_game_packet.md` — StartGame 欄位完整說明

### 頂層（StartGame 與 Spin 共用）

```jsonc
{
  "Code": 0,                          // LoadingPageManager 檢查，必須為 0
  "data": { /* 主體 */ },
  "result": { "msg": "OK", "id": 0 }, // 或 "status": {...}；verifyDataCode 兩者皆收
  "ts": 1783400000.000001
}
```

### StartGame `data` 必要欄位

```jsonc
{
  "balance": 1000000,
  "current_line_bet": 1,              // 須存在於 bet_list 中
  "max_costs": 50,                    // Allways 用；Lines 遊戲改用 max_lines
  "bet_list": [                       // 物件格式（推薦），由大到小或任意（程式會 sort）
    { "line_bet": 1, "total_bet": 50 }
  ],
  "game_state": {                     // 見下方 game_state 說明
    "sg_state": 0, "current_script": {}, "current_bet": 1,
    "current_sg_id": -1, "current_costs": 50
  },
  "total_win_amount": 0,
  "WinType": [-1, 0, 1, 5, 6, 15, 30],  // 贏分類型門檻（總押倍數）
  "wheel_blocks": [{
    "id": 0,
    "fake_wheels":  { "0": [/* 輪帶 ~30 顆 */], "1": [], ... },  // 旋轉中顯示的假輪帶
    "init_wheels":  { "0": [/* 可見+2 */], ... },                 // 初始盤面
    "win_special_symbols": {}
  }],
  "extra_info": {}                    // 遊戲自定義；依該遊戲 Override/SG 程式的讀取需求填
}
```

### Spin `data` 必要欄位

```jsonc
{
  "win_type": 0,                      // WinType enum: 0=NoWin, 1=NormalWin, ... 7=SpecialWin
  "this_win_amount": 0,
  "total_win_amount": 0,
  "balance": 999950,
  "serial_id": 100000000001,
  "game_state": { "sg_state": 0, "current_script": {}, "current_bet": 1, "current_costs": 50 },
  "wheel_blocks": [{
    "id": 0,
    "bingo_type": 1,                  // 0=Lines, 1=Costs(Ways)
    "result_wheels": { "0": [/* 可見+2 */], ... },
    "bingo": [ /* 有中獎才需要，見下方 */ ],
    "feature_wheels": {               // 有 Feature 才需要
      "Rot": [ { "FeatureKey": value } ],   // 停輪過程觸發（聽牌等）
      "End": [ { "FeatureKey": value } ]    // 停輪後觸發（收集等）
    }
  }]
}
```

### bingo 中獎項格式（BingoArgs）

```jsonc
{
  "ways_count": 1,          // Ways 遊戲：此獎的路數
  "symbol_count": 3,        // 連線軸數
  "symbol_id": 2,
  "win": 5,                 // 此項贏分
  "multiplier": 1,
  "pos": [                  // 每軸一個陣列，長度 = 該軸「可見」行數（不含緩衝）
    [1, -1, -1],            // 1 = 中獎位置, -1 = 非中獎
    [1, -1, -1],
    [-1, -1, -1]
  ]
}
```

注意：`pos` 只涵蓋可見行；`result_wheels` 含緩衝（可見 = 索引 1 ~ n-2）。

### game_state 與 SG 生命週期

`sg_state` enum（`GameArgs.ts` 的 `SpecialGameState`，**順序不直覺**）：

| 值 | 意義 |
|----|------|
| 0 | NO_SG |
| 1 | INIT（本手觸發 SG） |
| 2 | PROCESS（SG 進行中） |
| 3 | RECOVERY（斷線重連） |
| 4 | END（SG 最後一手） |

- 觸發 SG 的 spin：`sg_state: 1`、`current_sg_id`、`current_sg_total_times`，`current_script` 內放該 SG 的初始化資料（結構由該遊戲的 SG 程式定義）
- SG 進行中的每手：`sg_state: 2`；最後一手 `sg_state: 4`
- FG 巢狀觸發使用 **LIFO 堆疊**（見 `llm-wiki` flow__fg_stack_lifo），Recovery 資料要按堆疊順序回放
- `current_script` 只有在非空物件時才會被解析

## 步驟 3：設計規則

### No Win 盤面（保證不中獎）

Ways/Lines 對獎都必須從最左軸開始連續。技巧：**讓 Reel 1 與 Reel 2 的圖騰集合完全不相交，且全盤無 Wild** → 數學上保證 0 中獎。同時不放 Scatter/Collect/Cash 等會觸發 Feature 的圖騰。

### 中獎盤面

1. 從賠率表（`*GameInfoData.ts` 或規格書）選目標圖騰與連線數
2. `win` = 賠率倍數 × total_bet（注意賠率是「總押倍數」還是「線注倍數」，依該遊戲規格）
3. `pos` 標記位置需與 `result_wheels` 可見區的圖騰一致（含 Wild 替代）
4. `this_win_amount` = 所有 bingo 項 win 加總；`win_type` 依 WinType 門檻選擇

### 圖騰擺放限制

嚴格遵守步驟 1 推導出的「特殊圖騰只出現在特定軸」規則（fake_wheels 與 result_wheels 都要遵守），否則演出會穿幫。

### 多封包串接與循環

- `fakeDataPathSpin` 是陣列，依序輪播，**播完會從頭循環**（`mainGameDataIdx` 取餘數）
- SG 的每手資料（`getFeverData`）也從同一個佇列依序取 — SG 觸發手後面要緊接著排 SG 各手的封包
- 單一 `.txt` 內可用 `+` 分隔多個 JSON 封包（`_readSpinData` 以 `split('+')` 拆分）

## 步驟 4：檔案與接線

1. 檔案放 `assets/resources/Game/LocalGameData/`，命名慣例（參考 golden_chicken2）：
   - `StartGame.txt`、`MG_NoWin_1.txt`、`MG_Win_OneLine_1.txt`、`MG_Win_SuperWin.txt`
   - `FG_TriggerFromMG.txt`、`FG_Init.txt`、`FG_Spin_1.txt` ...、`FG_Spin_7_End.txt`
   - `XX_Recovery_StartGame.txt`（Recovery 情境）
   - `Note.txt` — 記錄各測試情境的 `fakeDataPathStartGame` / `fakeDataPathSpin` 組合，**建立新情境時務必更新**；並寫明封包規格來源（協定文件路徑，或「依 client 程式反推，未經 server 協定確認」）
2. 更新 `assets/Game/Settings/*_HostSettingJson.json`：
   - `connectSetting.isConnectServer: false`（走假資料流程的開關）
   - `fakeDataPathStartGame`: `"Game/LocalGameData/StartGame"`（路徑不含副檔名）
   - `fakeDataPathSpin`: 依測試情境排序的陣列

## 步驟 5：驗證

1. **JSON 合法性與盤面長度**（用 node 快速驗證）：

```js
const fs = require('fs');
const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const wb = j.data.wheel_blocks[0];
const wheels = wb.init_wheels || wb.result_wheels;
console.log(Object.keys(wheels).map(k => wheels[k].length)); // 應為 可見+2
```

2. **No Win 驗證**：Reel 1 與 Reel 2 集合交集（含 Wild）必須為空
3. **中獎驗證**：`pos` 標記位置對照 `result_wheels` 可見區（索引 1 起）圖騰一致
4. `.meta` 檔由 Cocos Creator 產生：呼叫 `mcp__cocos-creator__project_refresh_assets`，或提醒使用者開啟編輯器。**禁止手寫 .meta**
5. 若要 runtime 驗證，接 `/local-preview-test` 或 `/slot-sg-runtime-test`
6. 步驟 0 選「是」且有範例 JSON：範例必須先通過同一套重算驗證，才能相信新產生的資料
7. 回報時註明封包規格來源：選「是」要列出協定與 client 的不一致處與使用者的決定；選「否」要再提醒「依 client 程式產出，可能與 server 不吻合」

## 參考範例庫

`G:\Project\Macross\Git\slot_client_golden_chicken2_slot_gen_output\client\assets\resources\Game\LocalGameData\`

同一套底層的完整範例（5 軸等高盤面遊戲），涵蓋：StartGame、NoWin、單線中獎、SuperWin、FG 觸發/進行/結束、JP 觸發/結算、各種 Recovery 組合。其 `Note.txt` 示範了情境組合的記錄方式。

**注意**：該專案的 `extra_info`、`feature_wheels` 鍵值（PotCollect 等）是遊戲專屬的，不可直接照抄，只參考結構。
