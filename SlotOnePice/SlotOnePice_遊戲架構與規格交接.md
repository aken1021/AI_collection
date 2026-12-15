# SlotOnePice 遊戲架構與規格交接

更新日期：2026-12-15（Asia/Taipei；新增：長按 SPIN 自動轉 20／50／無限；修正停輪起始突然加速、一般停輪加快、聽牌改整段等減速停輪、大獎彈窗彈出＋5 秒跑分（下 bar WIN 同步跑分）、角色血扣完換下一個（左 Symbol05→03→01、右 M1→M2→M3）。2026-12-14 更新：1-2-3 輪相鄰連線、Wild 替代任何一般圖騰、WildFrontier 賠率、Bingo 循環到下一手、第 1／2 輪 Scatter 聽牌、角色數量徽章、轉輪 trim 修正）  
適用對象：接手程式、企劃、美術、測試，以及後續協助開發的 AI。  
文件依據：本目錄現有 TypeScript、已儲存場景、Spine 資源、工具及本次實際執行的測試。

> 目前版本是可 Spin 的本機試玩原型：3 輪 × 4 列、1-2-3 輪相鄰連線對獎、角色戰鬥、80% 防守／20% 受擊、擊敗轉 Wild、中獎 Bingo 循環放大縮回、Scatter 聽牌、靜態大獎報獎、長按 SPIN 自動轉。使用本專案自行建立的核心，尚未連接真實遊戲伺服器，也沒有實作連消或免費遊戲。請先完成下列快速啟動，再閱讀所需章節。

## 目錄

1. [交接範圍與快速啟動](#1-交接範圍與快速啟動)
2. [已確認規格與暫用設定](#2-已確認規格與暫用設定)
3. [程式架構與目錄](#3-程式架構與目錄)
4. [完整玩法與計獎規則](#4-完整玩法與計獎規則)
5. [每手流程與演出時間](#5-每手流程與演出時間)
6. [資料結構與交易生命週期](#6-資料結構與交易生命週期)
7. [主場景與 Inspector 接線](#7-主場景與-inspector-接線)
8. [轉輪與座標規格](#8-轉輪與座標規格)
9. [角色 Spine 與血條](#9-角色-spine-與血條)
10. [HUD 與靜態報獎](#10-hud-與靜態報獎)
11. [預覽 API 與指定情境回放](#11-預覽-api-與指定情境回放)
12. [常見修改位置](#12-常見修改位置)
13. [工具、依賴與重建接線](#13-工具依賴與重建接線)
14. [自動測試與本次驗證結果](#14-自動測試與本次驗證結果)
15. [人工驗收清單](#15-人工驗收清單)
16. [故障排查](#16-故障排查)
17. [實作限制與後續接入工作](#17-實作限制與後續接入工作)
18. [AI 規則、技能與交付檔案](#18-ai-規則技能與交付檔案)

## 1. 交接範圍與快速啟動

### 1.1 專案識別

| 項目 | 目前內容 |
| --- | --- |
| 專案名稱 | `SlotOnePice`，沿用目錄與 `package.json` 的實際拼字 |
| 原工作目錄 | `E:\AI collection\AI_Slot\SlotOnePice` |
| 引擎 | Cocos Creator `3.8.8` |
| 語言 | TypeScript；畫面文案目前以繁體中文搭配英文標題 |
| 設計解析度 | 直式 `720 × 1280`，`fitWidth`、`fitHeight` 皆為 `true` |
| 主場景 | [assets/Game/Scene/Scene_Game_SlotOnePice.scene](assets/Game/Scene/Scene_Game_SlotOnePice.scene) |
| 場景 UUID | `5218408e-a47f-43e5-9962-03bbad86dbd5` |
| 玩法入口 | `Canvas/root/Game` 的 `SlotGameController` |
| 執行方式 | 編輯器預覽「目前場景」 |
| 遊戲資料來源 | 本機亂數與 `SlotMachine` 計算；沒有網路封包 |
| 正式 GameID／平台登入 | 目前沒有接入；不可把專案 UUID 當作平台 GameID |

### 1.2 接手後第一次執行

1. 複製完整專案，保留 `assets` 內所有 `.meta`，不要只複製 `.ts`、`.png`。
2. 使用 Cocos Creator **3.8.8** 開啟專案，等待資源與腳本匯入完成。
3. 開啟 `assets/Game/Scene/Scene_Game_SlotOnePice.scene`。
4. 確認目前選擇預覽的是「目前場景」，啟動預覽。
5. 按下方 **SPIN**，或先讓遊戲畫面取得焦點再按空白鍵。
6. 檢查轉輪依左到右停妥、角色數量顯示、攻防動畫與點數結算。

下方按鈕、點數文字與報獎面板由程式在 `start()` 建立。**編輯器靜態場景看不到 SPIN，屬於目前設計**；不必因此再補另一個 Spin 控制器。

重新整理／重新啟動預覽會建立新的 `SlotMachine`，試玩點數重設為 1,000，雙方血量重設為三格。不要把同一元件的停用／再啟用視為完整重開機，兩者生命週期不同。

### 1.3 環境與依賴

| 用途 | 所需環境 |
| --- | --- |
| 一般遊戲預覽 | Cocos Creator 3.8.8；不需要 MCP 或 Python |
| 核心與演出單元測試 | Node.js；測試載入本機 Creator 隨附的 TypeScript |
| Spine 幾何／引用檢查 | Python 3；目前驗證腳本只使用標準函式庫 |
| 重新產生 Spine | Python 3 與 Pillow；僅在有意重建資源時使用 |
| 自動接線工具 | Python 3、本機 Cocos MCP、已開啟的正確專案及主場景 |

文件驗證環境為 Node.js `v24.11.1`、Python `3.14.0`；這是本次實際環境紀錄，並未驗證其他版本的最低相容門檻。`package.json` 目前沒有 npm dependencies 或 scripts，快速啟動不依賴 `npm install`。

## 2. 已確認規格與暫用設定

### 2.1 使用者已確認的玩法

| 規格 | 內容 |
| --- | --- |
| 盤面方向 | **3 輪 × 4 列**，共 12 格 |
| 左方角色 | 依序 `Symbol05` → `Symbol03` → `Symbol01`（開局 Symbol05，口語名稱 Symbol5） |
| 右方角色 | 依序 `M1` → `M2` → `M3`（開局 M1） |
| 角色輪替 | 某一方血被扣到 0（被擊敗），擊敗當手維持 0 血、半透明到結算；**下一手開轉時換成下一個角色**、血量補滿 3 格並淡入 0.4 秒，同時播 0.9 秒登場特效（見第 9 節），狀態列顯示「XX 登場！」。第 3 個被擊敗後回到第 1 個。另一方不換人、血量照舊 |
| 攻擊方向 | 停輪盤面中，雙方**目前角色**的圖騰數量較多者攻擊較少者（例如右方是 M2 時只算 M2，M1／M3 是一般圖騰） |
| 平手 | 不攻擊、不扣血；兩種角色圖騰皆零也不攻擊 |
| 防守判定 | 每次實際受到攻擊，**80% 防守成功、20% 被打中**，左右角色相同 |
| 防守動畫 | `defend_hit`；防守不扣血 |
| 受擊動畫 | `hit_react`；被打中扣一格血 |
| 擊敗條件 | 三格血耗盡 |
| 擊敗當手 | 必須先停出被擊敗角色的圖騰，該圖騰轉 Wild，而且一定中獎 |
| 大獎圖 | Big Win＝M3、Mega Win＝M2、Super Win＝M1，先用靜態圖 |
| 連線 | 從第 1 輪起，第 2、3 輪的同一圖騰都接在前一輪的**相鄰格**（同列或上下一列，含斜對角）即中獎（相鄰連線） |
| Wild | 可當任何一般圖騰（M1～M3、Symbol01～05，含雙方角色圖騰）來對獎；Scatter 不能替代 |
| 賠率 | M1～Symbol05 參考 WildFrontier（G1028）3 連賠率，見 4.1 |
| 中獎 Bingo | 中獎格在盤面最上層「放大→縮回原大小」循環播放，沒中獎的格子壓暗，直到下一手 Spin |
| 聽牌 | 第 1 輪與第 2 輪都停出 Scatter 時，第 3 輪聽牌：由快變慢、畫面拉近、第 3 輪亮框、已停的 Scatter 循環放大、其他格壓暗 |
| 自動轉 | 長按 SPIN（0.5 秒）彈出選單：20 手／50 手／無限；自動轉中 SPIN 變「停止」並顯示剩餘手數，點一下停止（見 5.5） |
| 角色數量 | 全部停輪後，在角色血條外側上方（角色背後那側）顯示該角色圖騰數量，不擋血條；下一手轉動中保留，到第 1 輪停輪才消失 |
| Nudge 頭像 | 上方三個轉輪框：第 1 輪 M1、第 2 輪 M2、第 3 輪 M3 圓形頭像＋nudge 數量，跨手累積（見 4.7） |
| Nudge +1 | 右方目前角色（M1／M2／M3）擊敗左方角色時，該角色 nudge +1 |
| Scatter | 每一輪最多出現一個 Scatter；同一手三個 Scatter（三輪各一）→ M1～M3 nudge 各 +3，並彈出 M1～M3 靜態合成的 nudge 宣告頁 |
| Nudge 玩法 | 宣告頁後進入消牌掉落模式：上方換成 M2／M1／M3 靜態圖；消到不能消 → 第 1 輪起逐輪往下推 1 格（用掉該輪 nudge）→ 推完不能消時 10% 發動角色技能（M1 三顆變 WILD、M2 改格保證能消、M3 該輪 nudge +1）；詳見 4.8 |

較早的「命中角色圖騰扣一格」描述，已由上述**數量決定攻擊方向、受擊才扣血**的後續規格取代。圖騰出現本身不會直接讓該角色扣血。

### 2.2 目前程式採用的試玩設定

以下是目前已實作的預設，並非正式數值驗收結論：

- 初始點數 1,000，每手押注 10，沒有押注選擇介面。
- 1-2-3 輪相鄰連線（`ADJACENT_ROW_STEP = 1`，最多 26 條路徑）；每條連線派彩＝押注 × 賠率 ÷ 10（`WAYS_BET_UNIT`）。
- 以目前權重模擬 20 萬手：RTP 約 72%、中獎率約 48%（試玩值，不是正式數值）；`WAYS_BET_UNIT` 改 8 約 92%。
- 亂數權重、派彩倍數與大獎倍數門檻，詳見第 4 節。
- 擊敗方在當手保持零血，下手開始換成輪替清單的下一個角色並恢復三格；未被擊敗方保留原角色與血量。
- 為保證擊敗中獎，會在結果產生階段調整當手停輪盤面。
- 演出使用目前程式設定的秒數，沒有額外的企劃設定檔。

後續若要改成正式遊戲，應先確定數值、服務端協定、復活規則與動畫節奏，再更新程式與本文件。

## 3. 程式架構與目錄

### 3.1 目前的核心邊界

本專案原先沒有 `SlotModule` 等共用模組，經使用者授權自行建立。因此目前的 `assets/SlotModule` 是**本專案擁有的兩支純邏輯程式**，不等於 IGS 的同名 submodule。

目前沒有 `MainGameHost`、`AwardController`、`PlatformGDK`、`LocalGameData` 或正式封包解析器。既有技能中的這些名稱是其他框架的參考，不可直接當作本遊戲已具備的 API。

```mermaid
flowchart TD
    User["SPIN／空白鍵／預覽 API"] --> Game["SlotGameController：流程與 UI"]
    Game --> Machine["SlotMachine：下注、待結算、結算、退款"]
    Machine --> Rules["SlotRules：亂數、攻防、HP、Wild 與計獎"]
    Machine --> Result["SpinResult：當手唯一結果"]
    Result --> Game
    Game --> Reel["SlotReelView × 3：停至指定盤面"]
    Game --> Battle["BattleIdleController：四種 Spine 動作"]
    Game --> Health["BattleHealthBar：三格血條"]
    Game --> Award["執行時 HUD／中獎框／靜態報獎"]
    Game --> Settle["報獎結束後 settleSpin"]
    Settle --> Machine
```

### 3.2 重要目錄

```text
SlotOnePice/
├── assets/
│   ├── SlotModule/
│   │   ├── SlotRules.ts                # 純規則與 SpinResult 型別
│   │   └── SlotMachine.ts              # 一手交易與持續血量／點數
│   └── Game/
│       ├── Scene/Scene_Game_SlotOnePice.scene
│       ├── Script/
│       │   ├── SlotGameController.ts   # 遊戲流程、輸入、UI、報獎
│       │   ├── SlotReelView.ts         # 每輪的循環圖像與停輪
│       │   ├── BattleIdleController.ts # idle／attack／guard／hit
│       │   ├── FighterEntranceFx.ts    # 新角色登場特效（光柱、光環、火花、彈出）
│       │   └── BattleHealthBar.ts      # Graphics 繪製三格血條
│       ├── Spine/Battle/
│       │   ├── Symbol05/ Symbol03/ Symbol01/   # 左方輪替角色
│       │   └── M1/ M2/ M3/                     # 右方輪替角色
│       └── Texture/
│           ├── Background/
│           ├── Reel/
│           └── Symbol/
├── GameArt/                            # 美術來源、生成紀錄與版位參考
├── Symbol/                             # 原始 symbol 素材
├── tools/                              # 驗證、接線及資源產生工具
├── settings/                           # Creator 專案設定
├── extensions/                         # 編輯器擴充；不是目前玩法核心
├── .agents/skills/                     # AI 工作技能與離線參考
├── .kiro/steering/                     # 含其他遊戲的歷史知識
└── SlotOnePice_遊戲架構與規格交接.md
```

各檔案原始碼入口：

| 檔案 | 主要責任 | 不應額外負責的事情 |
| --- | --- | --- |
| [SlotRules.ts](assets/SlotModule/SlotRules.ts) | 圖騰驗證、亂數、攻防結果、HP、擊敗保證、計獎 | 操作 Cocos 節點、播放動畫 |
| [SlotMachine.ts](assets/SlotModule/SlotMachine.ts) | 維持點數／血量、單筆 pending、一次結算、退款 | 在報獎時重抽攻防或重新計獎 |
| [SlotGameController.ts](assets/Game/Script/SlotGameController.ts) | 依當手結果演出、等待、顯示、結算 | 根據畫面另算一份扣血或獎金 |
| [SlotReelView.ts](assets/Game/Script/SlotReelView.ts) | 把每輪轉到指定四格結果 | 決定最終中獎盤面 |
| [BattleIdleController.ts](assets/Game/Script/BattleIdleController.ts) | 播放正確 Spine 動作、接回 idle | 決定防守成功率、修改 HP |
| [BattleHealthBar.ts](assets/Game/Script/BattleHealthBar.ts) | 顯示 `filledSegments` | 儲存遊戲邏輯血量 |
| [FighterEntranceFx.ts](assets/Game/Script/FighterEntranceFx.ts) | 新角色登場的光柱、光環、閃光、火花與彈出縮放 | 決定何時換人（由 `SpinResult.entered` 決定） |

## 4. 完整玩法與計獎規則

### 4.1 圖騰與本機亂數

`SYMBOL_IDS` 與 `WEIGHTS` 依順序對齊，總權重為 **62**。每格目前獨立抽樣，並沒有正式轉輪帶。下表的權重只描述原始亂數抽格；擊敗當手會再調整盤面，因此不能把權重直接當作最終停輪頻率或 RTP。

| SymbolId | 權重 | 3 連賠率 `WAYS_ODDS` | 對應 WildFrontier | 押注 10 每條連線 | 其他用途 |
| --- | ---: | ---: | --- | ---: | --- |
| `M1` | 3 | 20 | H1 | 20 | 右方角色圖騰；Super Win 靜態圖 |
| `M2` | 4 | 16 | H2 | 16 | Mega Win 靜態圖 |
| `M3` | 5 | 10 | H3 | 10 | Big Win 靜態圖 |
| `Symbol05` | 6 | 10 | H4 | 10 | 左方角色圖騰 |
| `Symbol04` | 9 | 4 | LA | 4 | 一般圖騰 |
| `Symbol03` | 10 | 4 | LK | 4 | 一般圖騰 |
| `Symbol02` | 10 | 2 | LQ | 2 | 一般圖騰 |
| `Symbol01` | 11 | 2 | LJ | 2 | 一般圖騰 |
| `WILD` | 2 | 20 | 無（WildFrontier 第 1 輪不出 Wild） | 20 | 可當任何一般圖騰；只有三格都是 Wild 的連線才用 WILD 賠率 |
| `SCATTER` | 2 | 不適用 | — | — | 盤面總數達三個另行計獎，不能被 Wild 替代 |

WildFrontier 的來源是其說明頁 `oddsInfo` 的 index 2（3 輪）值：H1=20、H2=16、H3/H4=10、LA/LK=4、LQ/LJ=2；本遊戲依原本的圖騰高低順序對應。

注意大小寫與別名：程式是 `Symbol05`，不是 `symbol5`；程式 ID 是 `WILD`、`SCATTER`，與圖檔名稱不同。

### 4.2 盤面座標

資料格式為 `board[reel][row]`，先輪再列，索引皆從 0 開始。外層三個陣列代表左、中、右輪；內層四個值代表由上到下。

```typescript
const board = [
    ['M1', 'Symbol01', 'Symbol03', 'WILD'],     // 左輪，上→下
    ['M2', 'Symbol02', 'SCATTER', 'Symbol04'],  // 中輪，上→下
    ['M3', 'Symbol05', 'M1', 'M2'],            // 右輪，上→下
];
```

相鄰連線看的是「每一輪挑一格、相鄰相接」的路徑：第 r 輪第 row 列只能接到第 r+1 輪第 row−1～row+1 列。不要把三輪四列誤傳成四個長度為三的陣列。

### 4.3 攻擊與防守

1. 計算整個 12 格盤面雙方**目前角色**圖騰的數量（開局是 `Symbol05` 與 `M1`），與是否成線無關。
2. 左方圖騰較多：左方攻擊右方；右方圖騰較多：右方攻擊左方。
3. 數量相同：`attacks = []`，不進行攻防亂數抽取。
4. 有攻擊時只抽一次 `[0, 1)` 亂數：小於 `0.8` 為 `blocked`，大於或等於 `0.8` 為 `hit`。
5. `blocked` 播防守、不扣血；`hit` 播受擊、目標扣一格血。

同一手最多一方攻擊一次。圖騰多三個或多五個，目前都不會增加攻擊次數或傷害。80% 是**每次受到攻擊時**的條件機率，不是所有 Spin 的固定比例，也不是每五手必定防守四手。

防守機率位於 `DEFAULT_DEFENSE_PROBABILITY = 0.8`。`SlotMachine` 建立當手結果時完成抽取，播放動畫、讀取 snapshot、顯示報獎及結算均不會重抽。

### 4.4 三格血與擊敗保證

- 雙方初始各三格；扣血目標是被攻擊且未防守成功的一方。
- 一格血時防守成功仍保留一格，不建立擊敗保證、不轉 Wild。
- 扣至零格才列入 `defeated`，並調整當手 `landedBoard`。
- 為被擊敗角色保留一列，將該列三輪全部設成該角色圖騰（轉 Wild 後同一列三個 Wild 水平相接，WILD 連線一定成立）。列索引目前以 `(id + index) % 4` 決定；現行單次攻擊最多擊敗一名角色。
- 如果插入被擊敗圖騰導致數量優勢顛倒，會調整保留列以外的格子，讓實際停輪盤面仍由原攻擊者數量較多。
- 轉輪先停在 `landedBoard`，讓被擊敗角色圖騰可見；戰鬥與零血顯示後，將其**所有出現位置**轉成 `WILD`。
- 以轉換後的 `board` 計獎。保留的三格整列變 Wild，確保至少一筆連線中獎涵蓋該列。
- 下手只有零血的一方換下一個角色（`enteringLineup()`）並恢復三格；另一方延續原角色與血量。陣容 `lineup` 與血量一樣在結算時才提交，取消的手不會換人。

例如，原始亂數為 Symbol5＝1、M1＝0，且 M1 只剩一格血，當手若判定命中，會補出至少三個 M1，並補足 Symbol5 的數量優勢。玩家實際看到的停輪數量可能成為 Symbol5＝4、M1＝3，仍由 Symbol5 攻擊 M1，之後 M1 圖騰轉 Wild。

這是**試玩端結果產生策略**，不是「先正常停輪，再任意增加已結算的獎金」。如果未來改用服務端權威結果，必須重新確認保證盤面由誰產生，不能由前端擅自改正式封包。

### 4.5 1-2-3 輪相鄰連線與 Scatter 計獎

賠率參考 WildFrontier；本遊戲只有 3 輪，所以只有「3 連」一種。連線必須相鄰：

```text
路徑     = 每輪挑一格 (0,r0)→(1,r1)→(2,r2)，且 |r1−r0| ≤ 1、|r2−r1| ≤ 1（ADJACENT_ROW_STEP）
圖騰 s 的 ways = 每格都是 s 或 WILD 的路徑數 − 三格全是 WILD 的路徑數
amount   = round(bet × WAYS_ODDS[s] × ways ÷ WAYS_BET_UNIT)
```

| 情境 | 計算方式 |
| --- | --- |
| 一般連線 | 第 1→2→3 輪每一步都接到相鄰格（同列或斜對角一列）；同一圖騰的所有路徑合併為一筆 `Win`（`kind='ways'`、`ways`＝路徑數） |
| 中獎格 | `cells` 只放至少在一條中獎路徑上的格子；沒接上的同圖騰不框、不播 Bingo |
| Wild | 可當任何一般圖騰（包含 Symbol05／M1 角色圖騰），第 1 輪的 Wild 也算 |
| 全 Wild 連線 | 三格都是 Wild 的路徑由 `WILD` 支付一次，一般圖騰扣掉這部分，避免重複派彩 |
| Scatter | 不參與連線，也不能被 Wild 替代 |
| 全盤 Scatter ≥ 3 | 另發 `Math.round(bet × 2 × (Scatter數量 − 2))` |
| 多個圖騰與 Scatter | 分別計算後相加，總和為 `win` |

路徑數以動態規劃計算（`countAdjacentPaths()`）：由左往右累加「走到這格的路徑數」，再由右往左累加「從這格走到底的路徑數」，兩者相乘就是經過這格的路徑數。

押注 10 的例子：
- 第 1 輪第 0 列 M3、第 2 輪第 1 列 M3、第 3 輪第 2 列 M3 → 斜對角相鄰，1 way → 10×10×1÷10＝10。
- 第 1 輪第 0 列 M3、第 2 輪第 3 列 M3 → 差 3 列不相鄰，不中獎。
- 第 1 輪第 0、2 列 M1，第 2 輪第 1 列 Wild，第 3 輪第 0、2、3 列 M1 → 2×1×2＝4 ways → 80；第 3 輪第 3 列的 M1 接不上，不在中獎格內。
- 三個 Scatter 得 20；四個 Scatter 得 40（每輪最多一個 Scatter，所以實際最多三個）。

`WAYS_BET_UNIT＝10` 讓押注 10 時每條連線都是整數；調整 RTP 時優先改這個值或 `WEIGHTS`，並重跑模擬。`ADJACENT_ROW_STEP` 改成 0 就只算同一列的水平連線（RTP 會大幅下降）。

### 4.6 報獎分級

分級依**整手總贏分／押注**判斷，不依某一筆連線或單個 M 圖騰判斷：

| tier | 倍數範圍 | 押注 10 時的總贏分 | 彈窗 |
| --- | --- | --- | --- |
| `none` | 無獎 | 0 | 無 |
| `normal` | 大於 0、未滿 5 倍 | 1～49 | 無大獎彈窗，顯示 WIN 與中獎框 |
| `big` | ≥ 5、< 10 倍 | 50～99 | BIG WIN，M3 圖 |
| `mega` | ≥ 10、< 18 倍 | 100～179 | MEGA WIN，M2 圖 |
| `super` | ≥ 18 倍 | ≥ 180 | SUPER WIN，M1 圖 |

上述倍數是本機暫用門檻。其他正式 SlotModule 技能提及「由 server 的 win_type 決定」時，不能直接推論本原型已採用該協定。

### 4.7 Nudge 計數與宣告

| 項目 | 內容與程式位置 |
| --- | --- |
| 對應 | `NUDGE_IDS[reel]`：第 1／2／3 輪＝`M1`／`M2`／`M3` |
| 擊敗 +1 | `resolveSpin()` 步驟 8：攻擊者圖騰屬於 M1～M3、目標為 `player` 且被擊敗 → `nudgeGains` 加 `{ source: 'defeat', id, amount: NUDGE_DEFEAT_BONUS }`；左方擊敗右方不加 |
| Scatter +3 | 計獎盤面 Scatter ≥ `NUDGE_SCATTER_TRIGGER`（3）→ M1～M3 各 `NUDGE_SCATTER_BONUS`（3），`nudgeTriggered = true`；原本 Scatter 獎金 `bet × 2 × (數量 − 2)` 保留 |
| 每輪一個 Scatter | `MAX_SCATTER_PER_REEL = 1`：`randomBoard()` 同輪已有 Scatter 時改抽其他圖騰；`validateBoard()` 拒絕同輪兩個 Scatter 的指定盤面 |
| 累積與結算 | `SlotMachine.nudge` 跨手保存，`settleSpin()` 才提交 `nudgeAfter`；取消不會加。觸發 nudge 玩法的那手會把 M1～M3 全部用完，`nudgeAfter` 回到 0 |
| 頻率（試玩值） | 目前權重下三 Scatter 約每 500 手一次（2 萬手模擬 40 次），正式頻率由企劃／數值決定 |
| 畫面 | `createNudgeCounters()` 頭像框在 `WheelEffectsRoot/NudgeCounters`（Y＝352，木框橫條）；`createNudgeIntro()` 宣告頁在 `ForegroundEffectsRoot/NudgeIntro`；宣告頁數量顯示 `nudgeFeature.startNudge` |

### 4.8 Nudge 玩法（消牌掉落＋推輪）

規則全部在 `SlotRules.resolveNudgeFeature()` 一次算完，結果放在 `SpinResult.nudgeFeature`；畫面只照 `steps` 播放。

| 項目 | 內容與程式位置 |
| --- | --- |
| 起點 | 觸發那手的計獎盤面 `board`，nudge 數量為 +3 之後（`startNudge`） |
| 消牌 | 與主遊戲相同的相鄰連線對獎（`waysWins()`，只看 ways，Scatter 不算）；所有中獎格一起消掉，同輪留下的圖往下掉，上方補新圖，一直消到沒有中獎（`cascade` 步驟，`removed`、`fills`） |
| 不重複派彩 | 起始盤面本來就有中獎時（主遊戲已派彩），第一次消牌只消不派彩（`paid=false`） |
| 推輪 | 不能消牌時，從第 1 輪開始往下推 1 格：最下面那格推出去，上方補 `incoming`，該輪 nudge −1（第 1／2／3 輪用 M1／M2／M3 的數量）；該輪用完換下一輪，第 3 輪用完玩法結束（`push` 步驟） |
| 角色技能 | 推完仍不能消牌時抽 `NUDGE_SKILL_CHANCE`（10%），三個角色平均抽一個（`skill` 步驟）：M1＝隨機 3 顆非 WILD 變 WILD，只從「變完一定能消」的組合裡挑；M2＝改最少格數（1→2→3 格）成同一個一般圖騰，保證能消；M3＝目前在推的那輪 nudge +`NUDGE_M3_BONUS`（1） |
| 技能光球 | 技能發動時從上方角色靜態圖射出光球（沿用 `DefeatParticleFx`，顏色 `NUDGE_SKILL_PALETTE`：M1 紅橘、M2 綠、M3 金黃），M1／M2 每格要變的牌各一顆、M3 一顆打到該輪 nudge 頭像；光球同時抵達並炸開，炸開那一刻才換牌／頭像 +1（`launchSkillParticles()`） |
| 補圖 | 玩法中補進來的圖不會出現 SCATTER（`randomSymbol(random, 'SCATTER')`） |
| 贏分 | 消牌派彩總和為 `nudgeFeature.win`；`SpinResult.totalWin = win + nudgeFeature.win`，`settleSpin()` 入帳 `totalWin`；大獎分級仍只看主遊戲 `win` |
| 安全上限 | `NUDGE_FEATURE_MAX_STEPS`（2000 步），正常遠低於此值 |
| 試玩統計 | 5000 次模擬（M1～M3 各 3）：平均每次玩法 1.8 倍押注、中位數 1 倍、90% 分位 4.8 倍、最高 24 倍；平均 12 步、最多 25 步。發動率實測 10.5%，三個技能各約 1/3 |
| 畫面 | `createNudgeStage()`：`BattleRoot/NudgeCast` 放 M2／M1／M3 靜態圖（M1 置中放大，上方名字、技能時顯示「發動！」），`WheelEffectsRoot/NudgeReelFrame` 標示目前推的輪；玩法期間 `PlayerAnchor`／`OpponentAnchor`（角色、血條、數量徽章）關閉，結束後恢復 |
| 轉輪動畫 | `SlotReelView.nudgeDown()` 推 1 格（推過頭 18 px 再拉回）、`vanish()` 消牌縮小、`dropIn()` 掉落（重力加速，落地下沉 8 px 再彈回） |


## 5. 每手流程與演出時間

### 5.1 實際執行順序

1. `SlotGameController.spin()` 檢查已初始化、元件啟用、目前未忙碌。
2. `SlotMachine.beginSpin()` 檢查沒有 pending、點數足夠。
3. 取得原始盤面；未指定時用權重亂數產生。
4. 自動抽攻防，或使用測試提供的明確防守結果。
5. `resolveSpin()` 一次算出 HP、必要保證盤面、Wild 轉換與獎金。
6. 建立 pending，扣除押注；尚不入帳獎金、不提交新 HP。
7. 鎖定 SPIN，清除前手中獎框及 WIN，顯示本手起始血量。
8. 三輪開始旋轉，分別停在 `landedBoard`；等待三輪全部完成。第 1、2 輪都有 Scatter 時，第 3 輪在第 2 輪停穩後進入聽牌（見 5.4）。
9. 在雙方血條外側上方顯示停輪角色數量，播放攻擊與目標防守／受擊；於命中時點更新畫面血條。
10. 有擊敗時先標出圖騰，再切換為 `board` 的 Wild 盤面；若是右方 M 角色擊敗左方角色，上方對應頭像 nudge +1 並彈一下（0.8 秒）。
11. 顯示中獎框、WIN（大獎時 WIN 先顯示 0，跟彈窗同步跑分），中獎格在最上層開始循環播放 Bingo（放大→縮回），沒中獎的格子壓暗，先等一次（2 秒）再進靜態大獎彈窗（彈出 0.5 秒→跑分 5 秒→停 1 秒→消失 0.5 秒）或結算；Bingo 一直播到下一手開轉。
11-1. 三個 Scatter：粉紅框標出 Scatter，M1～M3 頭像各 +3（0.9 秒）→ nudge 宣告頁（最短 0.4 秒、4 秒自動進入，可點擊／空白鍵）→ `playNudgeFeature()`。
11-2. nudge 玩法（`phase = 'nudgeFeature'`）：收起角色與血條、顯示 M2／M1／M3 靜態圖 → 停 0.6 秒 → 逐步播放：消牌（金框＋Bingo 0.7 秒 → 縮小 0.22 秒 → 掉落 0.38 秒，WIN 累加）、推輪（推輪框、頭像 −1，推 0.35 秒＋停 0.25 秒）、技能（角色彈跳＋「發動！」0.35 秒 → 光球飛 0.6 秒 → 炸開同時改格子／頭像 +1 → 停 0.6 秒）→ 結束停 1.2 秒，角色與血條回來。
12. `settleSpin(id)` 提交 HP、入帳總獎金（主遊戲＋nudge 玩法），WIN 顯示 `totalWin`，返回 `ready` 並依餘額開放 SPIN。

### 5.2 `phase` 的意義

| phase | 畫面狀態 |
| --- | --- |
| `ready` | 可接受下一手；點數不足時按鈕仍可能不可用 |
| `spinning` | 轉輪運動中 |
| `battle` | 停輪後的攻擊、防守、受擊或平手演出 |
| `transforming` | 擊敗圖騰提示與 Wild 轉換；沒有擊敗則略過 |
| `award` | 中獎與大獎報獎；即使無獎也會經過此收尾階段 |
| `nudge` | 三 Scatter 的 nudge +3 與宣告頁；沒有觸發則略過 |
| `nudgeFeature` | nudge 玩法（消牌、推輪、角色技能）播放中 |

這是 Controller 的流程字串，不是另一套正式 StateMachine 類別。

### 5.3 目前演出時間

以下為 `speed = 1` 的程式基準時間；實際幀率、格界對齊及背景分頁會影響牆鐘時間。

| 階段 | 設定 | 程式位置 |
| --- | --- | --- |
| 左／中／右輪快轉最短時間 | 0.7／0.9／1.1 秒，達下一格界後進停輪 | `SlotGameController.spin()` |
| 每輪減速停輪 | 行進 810＋36 px（衝過頭 36 px）：維持 1600 px/秒，剩最後 `STOP_BRAKE_DISTANCE` 200 px 才等減速到 0，約 0.65 秒；起始速度等於快轉速度、跨格界多走的距離保留，速度與位置都連續 | `SlotReelView.stopDistanceAt()` |
| 停輪回彈 | 從衝過頭的位置以 sine in-out 拉回，0.2 秒（`BOUNCE_OVERSHOOT`、`BOUNCE_BACK_DURATION`） | `SlotReelView.update()` |
| 戰鬥播放速度 | 原素材的 3 倍速，另外乘預覽測試 `speed` | `SlotGameController.spin()` |
| 出拳命中點 | 素材時間 0.42 秒；正常速度約 0.14 秒 | 同上，為程式設定，沒有 Spine event 派發 |
| 攻擊／受擊 | 原素材各 1.2 秒，正常戰鬥速度各約 0.4 秒 | Spine 與 Controller |
| 防守 | 原素材 3 秒，正常戰鬥速度約 1 秒 | Spine 與 Controller |
| 平手／無圖騰提示 | 0.45 秒 | `SlotGameController.spin()` |
| 擊敗圖騰提示 | 0.55 秒 | 同上 |
| 切換 Wild 後停留 | 0.5 秒 | 同上 |
| 中獎 Bingo | 每次 2 秒，循環到下一手開轉；最大放大 1.22 倍。報獎流程先等 1 次（2 秒）（`BINGO_*` 常數） | 同上 |
| 聽牌 | 見 5.4 | `SlotGameController` 的 `prewin*` 屬性、`SlotReelView.startPrewin()` |
| 一般有獎停留 | Bingo 後再 0.15 秒 | 同上 |
| 大獎彈窗 | 彈出 0.5 秒（0 → 1.15 → 1）→ 跑分 5 秒（0 → 贏分，easeOutQuad，下 bar WIN 同步跑）→ 停 1 秒 → 縮小淡出 0.5 秒，共 7 秒；跑分中點擊／空白鍵直接跳到最終分數，停留中點擊立刻消失 | `playAward()`、頂端 `AWARD_*` 常數 |

戰鬥收尾目前根據 `findAnimation().duration` 與可取消等待計時，不是等待 Spine `complete` 事件。更換動作長度、命中時間或播放速度時，必須一起檢查這段同步。

### 5.4 聽牌（第 1、2 輪 Scatter）

條件：`landedBoard` 的第 1 輪與第 2 輪都有 `SCATTER`（每輪最多一個，第 3 輪再一個就集滿觸發 nudge）。依 `slot-prewin-effect` skill 的分層做法，套到本專案自製的 `SlotReelView`：

| 層 | 做法 |
| --- | --- |
| 轉輪由快變慢 | 第 3 輪開轉時不定停輪時間（`Infinity`），第 2 輪停穩才呼叫 `startPrewin()`：前 15% 維持 1600 px/秒 → 後 85% smoothstep 煞到最低速度 → 從最低速度整段等減速換入結果圖並停住 → 回彈 |
| 畫面拉近 | `Game` 節點以場景原 scale 為基準拉近到 ×1.04（sineIn），第 3 輪停穩後彈回（quartIn）；開新手或取消時強制回原 scale |
| 聽牌輪特效 | 第 3 輪粉紅亮框，透明度呼吸；目前沒有聽牌音效與 Spine 素材 |
| Scatter Loop | 第 1、2 輪已停的 Scatter 在最上層複本循環放大（每次 0.5 秒，`PREWIN_PULSE_SECONDS`，與 Bingo 分開） |
| 壓暗 | 第 1、2 輪非 Scatter 格乘色壓暗，第 3 輪保持亮；聽牌結束還原 |

數值都是 `SlotGameController` 的 `@property`（場景尚未序列化，程式預設即生效）：

| 階段 | 速度（px/秒） | 時間 |
| --- | --- | --- |
| 維持 | 1600 | `prewinDuration` 2 秒 × `prewinHoldRatio` 0.15 ＝ 0.3 秒 |
| 煞車 | 1600 → 600（`prewinSlowSpeed`） | 1.7 秒（smoothstep） |
| 等格界 | 600 | 0～0.27 秒（到下一個格界才開始停輪） |
| 停輪（換結果圖） | 600 → 0，整段 846 px 等減速 | 2 × 846 ÷ 600 ≈ 2.82 秒 |
| 回彈 | 拉回 36 px | 0.2 秒 |
| 拉近／彈回 | — | `prewinZoomInSeconds` 0.4 秒／`prewinZoomOutSeconds` 0.25 秒，倍率 `prewinZoom` 1.04 |

第 3 輪從聽牌開始到停穩約 5.0～5.3 秒（模擬：第 2 輪 0.9 秒停穩後進聽牌，第 3 輪 6.10 秒停穩）。要縮短可調高 `prewinSlowSpeed`（停輪時長 = 1692 ÷ 速度）或調低 `prewinDuration`。

### 5.5 自動轉（長按 SPIN）

| 項目 | 內容 |
| --- | --- |
| 開啟選單 | 待機時按住 SPIN **0.5 秒**（`LONG_PRESS_SECONDS`，實際時間，不受預覽速度影響）→ SPIN 正上方彈出「自動轉」面板，底下墊全螢幕半透明遮罩；放開不會開轉 |
| 選項 | `AUTO_SPIN_OPTIONS = [20, 50, Infinity]`，顯示為「20 手」「50 手」「無限」；點遮罩或按空白鍵關閉、不開始 |
| 短按 | 未達 0.5 秒就放開＝一般開轉；手指滑出按鈕（TOUCH_CANCEL）＝取消，不開轉 |
| 進行中 | 每手開轉前扣一次剩餘手數；SPIN 保持可點，文字為「停止／剩 N 手」「停止／最後一手」「停止／無限」 |
| 間隔 | 只有**沒中獎與一般中獎**走快速收尾：停輪後立即結算，沒中獎等 0.25 秒（`AUTO_SPIN_GAP_NO_WIN_SECONDS`）、一般中獎等 1.0 秒（`AUTO_SPIN_GAP_WIN_SECONDS`）就開下一手；下一手開轉時 Bingo、壓暗、角色動作直接收掉。**擊敗（飛粒子變 Wild）、Big／Mega／Super、觸發 NUDGE 不能取消**，照完整流程演完，結算後再等 0.25 秒（`AUTO_SPIN_GAP_AFTER_SHOW_SECONDS`）。秒數皆為遊戲時間 |
| 快速收尾 | `isQuickRound()` 判定（沒有擊敗、非大獎、沒觸發 NUDGE）後由 `finishQuickRound()` 執行：停輪當下更新 WIN／nudge、畫中獎框並開始 Bingo，然後結算；角色攻防在背景播放（不 await），下一手開轉時被中止 |
| 停止條件 | 手數用完（狀態列「自動轉完成」）、點數不足下一手押注、該手觸發 NUDGE、該手被取消或發生錯誤、玩家點「停止」或按空白鍵。手動停止時，進行中的那一手照常演完並結算 |
| 實作 | `startAutoSpin()` 開一個 `runAutoSpin()` 迴圈，逐手 `await this.spin()`；`autoSession` 在每次開始／停止時 +1，舊迴圈自動結束。`resetRound()`（停用、例外）也會停止自動轉 |

## 6. 資料結構與交易生命週期

### 6.1 `SpinResult`

完整型別以 [SlotRules.ts](assets/SlotModule/SlotRules.ts) 為準：

| 欄位 | 用途 |
| --- | --- |
| `id` | 遞增手號；取消也不回收已使用手號 |
| `bet` | 當手押注 |
| `landedBoard` | 轉輪首先停出的盤面，可能已套用擊敗保證 |
| `board` | 擊敗圖騰轉 Wild 後，用於最終計獎的盤面 |
| `lineup` | 當手上場陣容（雙方在 `FIGHTER_ROSTER` 的索引），上手被擊敗的一方已換下一個 |
| `fighters` | 當手雙方角色圖騰（例如 `{ player: 'Symbol03', opponent: 'M2' }`）；數量、攻防、擊敗轉 Wild、nudge 都用它 |
| `entered` | 當手開轉時換上場的一方（畫面在開轉時換 Spine 並淡入） |
| `healthBefore` | 當手開始血量，已把上手零血角色（＝新上場角色）恢復三格 |
| `healthAfter` | 當手應提交的血量 |
| `counts` | `landedBoard` 上的 `player`／`opponent` 目前角色圖騰數量 |
| `attacks` | `{ attacker, target, outcome }[]`，outcome 為 `hit` 或 `blocked` |
| `hits` | 真正受傷的角色；防守時不在清單內 |
| `defeated` | 當手被命中扣至零血的角色 |
| `transformations` | `{ reel, row, from, to: 'WILD', fighter }[]` |
| `guaranteedRows` | 被擊敗角色對應的保證列索引 |
| `wins` | 各連線或 Scatter 的 symbol、amount、cells（在中獎路徑上的格子）、kind（`ways`／`scatter`）、ways（路徑數） |
| `win` | 所有 `wins[].amount` 的總和 |
| `tier` | `none`／`normal`／`big`／`mega`／`super` |
| `nudgeBefore`／`nudgeAfter` | 當手開始與結算後的 M1～M3 nudge 數量 |
| `nudgeGains` | `{ source: 'defeat' \| 'scatter', id, amount }[]`，擊敗在前、Scatter 在後 |
| `nudgeTriggered` | 同一手三個 Scatter，要彈出 nudge 宣告頁 |
| `nudgeFeature` | nudge 玩法完整結果（`startBoard`、`startNudge`、`steps`、`win`、`finalBoard`、`finalNudge`）；沒觸發為 `null`。`steps` 為 `cascade`／`push`／`skill`，每步的 `board`、`nudge` 是做完那步之後的狀態 |
| `totalWin` | 整手入帳總額＝`win`＋`nudgeFeature.win` |

`counts` 比較的是角色原始圖騰，Wild 不算任何一方角色。轉 Wild 後不要重新以最終盤面計算攻擊勝負。

### 6.2 `SlotMachine` 公開介面

```typescript
// beginSpin／settleSpin 的交易錯誤為 SlotError，帶 code：
// 'SPIN_PENDING'、'INSUFFICIENT_CREDITS'、'NO_MATCHING_SPIN'
new SlotMachine(
    initialCredits = 1000,
    bet = 10,
    random = Math.random,
    defenseProbability = 0.8,
);

beginSpin(board?: Board, battle?: BattleOptions): SpinResult;
settleSpin(id: number): SpinResult;
cancelSpin(): void;
snapshot();
```

- `beginSpin()`：計算結果、扣押注並建立 pending；已有 pending 或餘額不足會拋錯。
- `settleSpin(id)`：只接受當前 pending 的 id，獎金只入帳一次。
- `cancelSpin()`：存在 pending 才退回該筆押注；重複取消不會重複退款。
- `snapshot()`：回傳點數、押注、防守機率、已提交血量、手號、busy、pending 與 last。
- 返回資料採複製，外部修改回傳盤面或 attack 不會改到內部交易。

沒有從網路收結果、儲存帳號、更新正式錢包或寫入 localStorage 的邏輯。

### 6.3 防守覆寫

| 呼叫方式 | 結果 |
| --- | --- |
| `beginSpin(board)` 或 `beginSpin(board, {})` | 自動依 80%／20% 抽取 |
| `beginSpin(board, { defending: ['opponent'] })` | 若右方受到攻擊，固定防守 |
| `beginSpin(board, { defending: ['player'] })` | 若左方受到攻擊，固定防守 |
| `beginSpin(board, { defending: [] })` | 有攻擊時固定命中 |

此覆寫用於明確結果回放與測試；不會改變數量決定攻擊者的規則。把攻擊者列為防守方，不會替受攻擊者免傷。

### 6.4 畫面血量與已提交血量

戰鬥時畫面會先顯示 `healthAfter`，模型到報獎結束才提交。因此演出途中 `snapshot().health` 與 `snapshot().displayedHealth` 可能不同：前者是模型已結算血量，後者是畫面當前血條。此時應搭配 `pending.healthBefore`、`pending.healthAfter` 判讀。

### 6.5 取消與重入

Controller 使用 `busy` 防連點，並以 `epoch` 及每次等待後的有效性檢查防止舊流程提交。`onDisable()` 會：

1. 解除空白鍵事件，增加 epoch，使舊手失效。
2. 取消轉輪，將等待中的 Promise 以失敗結果結束。
3. 取消 pending 並退押注，關閉報獎，還原已提交血量與點數。
4. 如果有上一筆已結算結果，恢復該盤面。

目前第一手途中取消且沒有 `last` 時，沒有完整保存開轉前盤面的還原機制；不要把這個流程當成已驗收的正式斷線重連。銷毀時會清除屬於此 Controller 的預覽全域入口。

## 7. 主場景與 Inspector 接線

### 7.1 場景骨架

```text
Scene_Game_SlotOnePice
└── Canvas                           [Canvas、Widget、UITransform]
    ├── Camera                       [Camera]
    └── root
        ├── Game                     [SlotGameController]
        │   ├── SeaBackground
        │   ├── BattleRoot           [BattleIdleController]
        │   │   ├── PlayerAnchor
        │   │   │   ├── Symbol05_BattleSpine [sp.Skeleton]
        │   │   │   └── PlayerHealthBar     [BattleHealthBar、Graphics]
        │   │   ├── OpponentAnchor
        │   │   │   ├── M1_BattleSpine       [sp.Skeleton]
        │   │   │   └── OpponentHealthBar   [BattleHealthBar、Graphics]
        │   │   └── BattleEffectsRoot
        │   ├── WheelBlockRoot
        │   │   ├── ReelBase
        │   │   ├── ReelMask          [Mask]
        │   │   │   ├── Reel01
        │   │   │   ├── Reel02
        │   │   │   └── Reel03
        │   │   ├── ReelFrame
        │   │   └── WheelEffectsRoot
        │   └── ForegroundEffectsRoot
        └── GameBarRoot
```

每輪都有 `Cell01`～`Cell04`，每格有 `Symbol` 與 `CellFrame`。`SlotReelView` 依 children 現有順序取四個 `Cell*`，沒有額外排序；重排 Hierarchy 會影響列順序。

### 7.2 Controller 的九個 Node 欄位

以下路徑以 `Canvas/root` 為基準：

| Inspector 欄位 | 節點 |
| --- | --- |
| `reel1Root` | `Game/WheelBlockRoot/ReelMask/Reel01` |
| `reel2Root` | `Game/WheelBlockRoot/ReelMask/Reel02` |
| `reel3Root` | `Game/WheelBlockRoot/ReelMask/Reel03` |
| `battleRoot` | `Game/BattleRoot` |
| `playerHealthNode` | `Game/BattleRoot/PlayerAnchor/PlayerHealthBar` |
| `opponentHealthNode` | `Game/BattleRoot/OpponentAnchor/OpponentHealthBar` |
| `wheelEffectsRoot` | `Game/WheelBlockRoot/WheelEffectsRoot` |
| `foregroundEffectsRoot` | `Game/ForegroundEffectsRoot` |
| `gameBarRoot` | `GameBarRoot`，注意是 `Game` 的同層節點 |

### 7.3 十個 SpriteFrame 欄位

目錄統一為 `assets/Game/Texture/Symbol/`；Inspector 請指定 SpriteFrame 子資源。

| Inspector 欄位 | 圖檔 | 執行時 SymbolId |
| --- | --- | --- |
| `m1Frame` | `M1.png` | `M1` |
| `m2Frame` | `M2.png` | `M2` |
| `m3Frame` | `M3.png` | `M3` |
| `symbol01Frame` | `Symbol01-slot.png` | `Symbol01` |
| `symbol02Frame` | `Symbol02-slot.png` | `Symbol02` |
| `symbol03Frame` | `Symbol03-slot.png` | `Symbol03` |
| `symbol04Frame` | `Symbol04-slot.png` | `Symbol04` |
| `symbol05Frame` | `Symbol05-slot.png` | `Symbol05` |
| `wildFrame` | `Wild-symbol.png` | `WILD` |
| `scatterFrame` | `Scatter-symbol.png` | `SCATTER` |

主場景目前保存一個啟用的 `SlotGameController`，上述九個 Node 與十個 SpriteFrame 皆有引用。複製場景或重新掛載元件後，仍要檢查引用，不能只以「程式有編譯」認定接線完成。

## 8. 轉輪與座標規格

### 8.1 版位

以下為現有場景局部座標：

| 節點／項目 | 位置或尺寸 |
| --- | --- |
| Canvas | 位置 `(360, 640)`，尺寸 `720 × 1280` |
| BattleRoot（相對 Game） | `(0, 395)`，尺寸 `600 × 270` |
| PlayerAnchor（相對 BattleRoot） | `(-135, -170)` |
| OpponentAnchor（相對 BattleRoot） | `(130, -170)` |
| 血條（相對各角色 Anchor） | `(0, 308)`，尺寸 `214 × 30` |
| WheelBlockRoot（相對 Game） | `(0, -132)`，尺寸 `600 × 760` |
| ReelMask／ReelBase | `486 × 648` |
| 三輪 X | `-162`、`0`、`162` |
| 四列 Y | `243`、`81`、`-81`、`-243` |
| 每格／內部圖像 | `162 × 162`／`150 × 150` |
| GameBarRoot（相對 root） | `(0, -576)`，尺寸 `720 × 128` |

### 8.2 捲動方式

- 每輪使用原有四個 Sprite，再於執行時建立一個 `SpinBuffer`，合計五張循環圖像。
- 捲動 `Symbol` 本身的局部 Y；格子的 `CellFrame` 保持固定。
- 快轉速度 `1600 px/s`，每跨越一格 `162 px` 推進 strip。幾何數字已集中為 `SlotReelView.ts` 頂端常數（`CELL_PITCH`、`SPIN_SPEED`、`STOP_DISTANCE`、`BOUNCE_OVERSHOOT` 等）。
- 4 個場景格與執行時建立的 `SpinBuffer` 一律設為 `SizeMode.CUSTOM`、`trim=false`、150×150。**新建 Sprite 預設 `trim=true` 會把裁切後的圖拉滿，造成轉動時圖騰變大、停輪縮回**（已修正，勿移除）。
- 減速階段把目標列反向排入佇列，先維持快轉、最後 `STOP_BRAKE_DISTANCE` 等減速（聽牌從最低速度整段等減速），跨五格（810 px）並順勢多滑 `BOUNCE_OVERSHOOT`（36 px），接著回彈階段用 `BOUNCE_BACK_DURATION`（0.2 秒）以 sine in-out 拉回，最後以 `setSymbols(target)` 對齊正式結果。做法對應共用底層 `breakAndBound`（煞車多滑 → tween 回原位，見 `.claude/skills/slot-prewin-effect/references/base-prewin-flow.md`）。
- 這套「停輪到回彈」手感已收錄成知識條目 `.claude/skills/slot-prewin-effect/references/rule__reel_stop_velocity_continuity.md`（含公式、參考程式與逐幀量速驗證），其他專案做轉輪停輪可直接沿用。
- `BOUNCE_OVERSHOOT` 必須小於一格（162 px），否則多滑時會多推一張圖。停輪回傳要等拉回完成，一般每輪停輪總長約 0.85 秒（第 3 輪約 1.98 秒停穩）。
- **減速起始速度必須等於快轉速度**：舊版用固定 0.9 秒 ease-out cubic，起始速度約 2,800 px/秒（比快轉快約 70%），進停輪那一幀又把跨格界多走的距離歸零，造成每輪開始停輪時「先頓一下再突然衝」的不規則加速（2026-12-15 已修正）。改停輪時長或曲線時，要讓初速＝`SPIN_SPEED`。目前 `stopDistanceAt()` 統一為「先等速、再等減速到 0」：一般只在最後 `STOP_BRAKE_DISTANCE` 煞停（快停），聽牌從 `slowSpeed` 整段等減速（慢停）。
- 停輪必須回傳成功，Controller 才會進入戰鬥。
- 中獎框另畫在 `WheelEffectsRoot`，使用與格子一致的 X／Y 座標。

`SlotReelView` 用 `Math.random` 產生快轉過程的裝飾圖像；最終結果來自已計算的 `SpinResult`。因此替模型注入種子亂數可重現結果，但不保證逐幀快轉圖像也完全相同。

若改輪數、列數或格距，不能只改 `REEL_COUNT`／`ROW_COUNT`：還要一起改場景、三個 Inspector 欄位、取四格邏輯、buffer 位置、162／405／810 等幾何數字，以及中獎框公式與測試。

## 9. 角色 Spine 與血條

### 9.1 資源對應

| 角色 | 角色識別 | Skeleton 節點名 | 資源 |
| --- | --- | --- | --- |
| 左方 | `player` | `Symbol05_BattleSpine`（換人後改名 `Symbol03_…`／`Symbol01_…`） | `assets/Game/Spine/Battle/Symbol05／Symbol03／Symbol01/*.json` |
| 右方 | `opponent` | `M1_BattleSpine`（換人後改名 `M2_…`／`M3_…`） | `assets/Game/Spine/Battle/M1／M2／M3/*.json` |

角色輪替時不另外建立節點：`presentFighters()` 把同一個 Skeleton 換成新角色的 SkeletonData、節點改名為 `${圖騰}_BattleSpine`、播 `battle_idle` 並淡入。六個 SkeletonData 掛在 Game 節點 `SlotGameController` 的 `symbol05Spine`／`symbol03Spine`／`symbol01Spine`／`m1Spine`／`m2Spine`／`m3Spine`（主場景已設定，缺任何一個開場就丟錯）。引擎換 SkeletonData 時會依骨架邊界改 UITransform，程式會還原成場景的 280 × 280、錨點 (0.5, 0)。另外兩個預覽場景（`Scene_Battle_M2_Symbol03`、`Scene_Battle_M3_Symbol01`）位置大小與主場景相同。

**登場特效**（`FighterEntranceFx.ts`，程式畫的 Graphics，不需美術素材；顏色左方紅、右方藍，與擊敗粒子相同）：

| 層 | 內容 | 時間 |
|----|------|------|
| 後層 `BattleRoot/EntranceFxBack`（最底，角色後面） | 由腳底往上的光柱（高約角色 1.2 倍，越上面越淡），先展開再收窄淡出；腳下兩圈扁平光環往外擴散 | 0.9 秒（`ENTRANCE_SECONDS`） |
| 前層 `BattleRoot/EntranceFxFront`（最上，角色與血條前面） | 胸口閃光 0.3 秒；16 顆火花從腳底往上飄散淡出 | 同上 |
| 角色本身 | 以腳底為中心 0.6 → 1.08 → 1 倍彈出（同時 0.4 秒淡入） | 0.45 秒 |

特效以遊戲時間推進（受預覽速度影響）；取消這手時 `entranceFx.clear()` 立即收掉並還原角色縮放。參數在 `FighterEntranceFx.ts` 開頭常數。

兩份 JSON 的 Spine 資料版本為 `3.8.99`，使用有權重的 mesh。每組包含 `.json`、`.atlas`、基本圖，以及 `-defense.png`、`-punch.png`、`-hit.png` 等貼圖與 `.meta`。

| 動作名 | 原始長度 | 用途 |
| --- | ---: | --- |
| `battle_idle` | 2.4 秒 | 戰鬥呼吸，循環 |
| `attack_punch` | 1.2 秒 | 朝對手出拳 |
| `defend_hit` | 3 秒 | 防守，擋下攻擊 |
| `hit_react` | 1.2 秒 | 被擊中，震開與後仰 |

`BattleIdleController.playOneShot()` 用 `setAnimation(..., false)` 播單次動作，再以 `addAnimation('battle_idle', true, 0)` 排入呼吸。找不到動作時目前直接略過，沒有另拋例外；換素材時必須主動檢查動作名稱。

Controller 以 `spineName()`（＝目前角色圖騰 + `_BattleSpine`）尋找角色。改輪替順序請改 `SlotRules.FIGHTER_ROSTER`，新增角色時還要補 SkeletonData 屬性與 `fighterSpines` 對應。

### 9.2 互動所有權

- 遊戲啟動時會設定 `BattleIdleController.gameplayManaged = true`，手動點角色不會干擾當手演出。
- 單獨使用 BattleIdleController 且未設 gameplayManaged 時，單擊播放防守，350 ms 內同角色雙擊播放攻擊。這是展示互動，不是遊戲中的防守操作。
- 玩家不需要點角色才能取得 80% 防守；正常 Spin 由模型自動判定。

### 9.3 血條顯示

`BattleHealthBar` 使用 `Graphics` 畫三格，可在編輯模式顯示；`filledSegments` 限定 0～3。Controller 設值後呼叫 `refresh()`。

角色零血時 Spine 節點的 `UIOpacity` 設為 95，非零血為 255。沒有另做倒地或死亡 Spine 動作；不要把半透明待機誤認成正式 KO 演出已完成。

## 10. HUD 與靜態報獎

### 10.1 執行時建立的主要節點

| 父節點 | 執行時內容 |
| --- | --- |
| `GameBarRoot` | `SlotHUD`、Credits、Bet、Win、Spin／Caption；`SlotHUD/AutoSpinMenu`（Shade 全螢幕遮罩＋Panel：Title、Auto_20、Auto_50、Auto_Infinite），預設隱藏 |
| `ForegroundEffectsRoot` | `RoundStatus`、`StaticWinAward` |
| `PlayerAnchor`／`OpponentAnchor` | `PlayerSymbolCount`／`OpponentSymbolCount` 數量徽章（目前角色圖騰小圖＋`×數量`，換人後圖示跟著換），位於血條外側上方，全部停輪後顯示、下一手第 1 輪停輪時隱藏 |
| `StaticWinAward/Card` | Tier、StaticMImage、Amount、Dismiss |
| `WheelEffectsRoot` | `WinningCells` Graphics；其後的 `BingoLayer`（中獎格複本，盤面最上層，不受遮罩裁切）；聽牌時再提到最上層的 `PrewinGlow`（第 3 輪亮框）與 `PrewinScatterLayer`（Scatter 複本） |
| 每個 Reel | `SpinBuffer` |

HUD 為深藍底、金色邊框與文字，Spin 為藍綠色按鈕；尚未接客製 GameDownBar prefab、字型或正式多語系。

### 10.2 點數與 WIN

- 開轉前清空 WIN，再顯示當手總贏分；下一手前不會累加前手 WIN。
- 開轉成功立即扣押注；報獎完成才加上 `win`。
- 點擊略過大獎只影響等待，不會略過結算，也不會重複入帳。
- 點數不足時 Spin 結束後按鈕不可用；重新整理可開始新試玩。
- 所有分數目前為本機整數試玩點數，以 `toLocaleString()` 顯示；尚無平台顯示倍率、真實幣別或小數位換算。

### 10.3 大獎互動

面板有全畫面深色遮罩、靜態 M 圖、英文 tier 名稱、贏分與「點擊繼續」。演出時間軸（`playAward()`，遊戲時間）：

| 階段 | 效果 | 時間 |
| --- | --- | --- |
| 彈出 | 卡片從 0 放大到 1.15（`AWARD_POP_SCALE`）再縮回 1，遮罩同時淡入 | 0.5 秒（`AWARD_IN_SECONDS`） |
| 跑分 | 金額 0 → 贏分，前段快、尾段慢慢停；下 bar WIN 用同一個數字一起跑（彈出期間 WIN 保持 0） | 5 秒（`AWARD_COUNT_SECONDS`） |
| 停留 | 顯示最終金額 | 1 秒（`AWARD_HOLD_SECONDS`） |
| 消失 | 卡片縮小到 0 並整體淡出 | 0.5 秒（`AWARD_OUT_SECONDS`） |

點擊面板或按空白鍵：跑分中＝彈窗與下 bar WIN 一起直接跳到最終分數（再停 1 秒、消失）；停留中＝立刻開始消失；彈出途中的點擊保留到跑分開始時生效。補間由 `animate()`／`updateTweens()` 以遊戲時間推進，受預覽速度影響，取消時以 false 結束。目前沒有分段 Spine 大獎。

## 11. 預覽 API 與指定情境回放

### 11.1 使用前提

只有 `cc/env` 的 `PREVIEW` 為真且 Controller 啟動完成，才會建立 `globalThis.__slotGame`。在遊戲預覽的 JavaScript Console 執行，若預覽被包在 iframe，需選取遊戲執行的 frame。

此入口未掛到正式建置全域；不等於已完成正式版測試。以下範例對照實際 API 撰寫，核心與演出單元測試已覆蓋對應情境，尚未把這些 Console 指令逐段在實際預覽回放。

```javascript
var api = globalThis.__slotGame;
if (!api) throw new Error('Slot preview API is not ready in this frame');
api.snapshot();
```

常用 snapshot 欄位：`phase`、`busy`、`credits`、`health`、`displayedHealth`、`defenseProbability`、`visibleBoard`、`pending`、`last`、`awardVisible`、`awardTitle`、`prewinActive`（第 3 輪聽牌中）、`gameScale`（Game 節點相對原 scale 的倍率）、`autoSpin`（`active`、`left`：剩餘手數或 `infinite`、`menuVisible`）、`spinCaption`（SPIN 按鈕目前文字）。`awardTitle` 在面板隱藏後可能保留上次標題，需搭配 `awardVisible` 判讀。

### 11.2 正常自動抽取

```javascript
await api.spin(); // 正常盤面亂數，攻擊發生時自動 80% 防守／20% 受擊
api.snapshot().last;
```

`spin()` 回傳完成結算的 `SpinResult`；忙碌、尚未初始化、停用或流程取消時可能回傳 `null`。固定盤面但不傳 battle，也仍會自動抽攻防。

### 11.3 固定左方攻擊、右方防守

```javascript
// 第 1、2 輪沒有共同圖騰，相鄰連線規則下不會中獎。
var leftAttackBoard = [
    ['Symbol05', 'Symbol02', 'Symbol01', 'Symbol02'],
    ['Symbol03', 'Symbol04', 'Symbol03', 'Symbol04'],
    ['Symbol01', 'Symbol02', 'Symbol03', 'Symbol04'],
];
var guarded = await api.spin(leftAttackBoard, { defending: ['opponent'] });
console.assert(guarded.attacks[0].outcome === 'blocked');
console.assert(guarded.healthAfter.opponent === guarded.healthBefore.opponent);
console.assert(guarded.defeated.length === 0);
```

### 11.4 固定左方攻擊、右方被打中

```javascript
var hit = await api.spin(leftAttackBoard, { defending: [] });
console.assert(hit.attacks[0].outcome === 'hit');
console.assert(hit.healthAfter.opponent === hit.healthBefore.opponent - 1);
```

若要右方攻擊，把上述盤面的唯一 `Symbol05` 換成 `M1`；此時被攻擊者是 `player`。傳 `{ defending: ['player'] }` 可固定左方防守。

### 11.5 一格血防守，下一次受擊才 KO

請先重新整理預覽，重新取得 `api` 並定義 `leftAttackBoard`，確保從三格血開始。依序執行：

```javascript
await api.spin(leftAttackBoard, { defending: [] }); // M1：3→2
await api.spin(leftAttackBoard, { defending: [] }); // M1：2→1
var guardAtOne = await api.spin(leftAttackBoard, { defending: ['opponent'] });
console.assert(guardAtOne.healthAfter.opponent === 1);
console.assert(guardAtOne.transformations.length === 0);

var knockout = await api.spin(leftAttackBoard, { defending: [] }); // M1：1→0
console.assert(knockout.defeated.includes('opponent'));
console.assert(knockout.transformations.length >= 3);
console.assert(knockout.win > 0);
console.assert(api.snapshot().health.opponent === 0);
```

每手請等待完成，不要把多個未 await 的 Spin 當作排隊功能。接著再 Spin，M1 當手起始血量會恢復三格。

### 11.6 平手不攻擊

```javascript
var tied = [
    ['Symbol05', 'Symbol02', 'Symbol01', 'Symbol02'],
    ['M1', 'Symbol04', 'Symbol03', 'Symbol04'],
    ['Symbol01', 'Symbol02', 'Symbol03', 'Symbol04'],
];
var tieResult = await api.spin(tied);
console.assert(tieResult.attacks.length === 0);
```

### 11.7 依序驗證 Big／Mega／Super Win

```javascript
var tierBoards = [
    // Big：M2 第 0、1 列 → 第 0、1 列 → 第 0 列，4 條相鄰路徑 → 64
    [['M2', 'M2', 'Symbol01', 'Symbol02'], ['M2', 'M2', 'Symbol03', 'Symbol04'], ['M2', 'Symbol01', 'Symbol03', 'Symbol04']],
    // Mega：M1 三輪第 0、1 列，2×2×2 = 8 條 → 160
    [['M1', 'M1', 'Symbol01', 'Symbol02'], ['M1', 'M1', 'Symbol03', 'Symbol04'], ['M1', 'M1', 'Symbol03', 'Symbol04']],
    // Super：M1 第 0～2 列 → 第 0～2 列 → 第 0、1 列，12 條相鄰路徑 → 240
    [['M1', 'M1', 'M1', 'Symbol02'], ['M1', 'M1', 'M1', 'Symbol04'], ['M1', 'M1', 'Symbol01', 'Symbol03']],
];
for (var board of tierBoards) {
    await api.spin(board, { defending: ['player', 'opponent'] });
}
```

分別預期贏分 64／160／240，顯示 M3／M2／M1 大獎圖（已用規則程式驗算）。M1 兩手仍有角色攻擊，但指定雙方可防守，避免此測試因既有殘血觸發擊敗保證而改盤。

### 11.8 聽牌

```javascript
// 第 1、2 輪各一個 Scatter → 第 3 輪聽牌；第 3 輪沒有 Scatter，所以不觸發 nudge。
var prewinBoard = [
    ['SCATTER', 'Symbol01', 'Symbol02', 'Symbol01'],
    ['Symbol03', 'Symbol04', 'SCATTER', 'Symbol04'],
    ['M2', 'Symbol02', 'Symbol03', 'Symbol04'],
];
await api.spin(prewinBoard);
```

轉動中可讀 `api.snapshot().prewinActive` 與 `gameScale`；把第 3 輪任一格換成 `'SCATTER'` 就會聽牌後集滿觸發 nudge。

### 11.9 測試速度

```javascript
api.setSpeed(3); // 加速等待與轉輪，戰鬥也依 speed 加速
api.setSpeed(1); // 人工節奏驗收前恢復
```

範圍限制為 0.25～20。不要用加速模式判定正式動畫節奏是否正確；調速宜在兩手之間進行。

### 11.10 自動轉

```javascript
api.openAutoMenu();     // 等同長按 SPIN，彈出選單（只在待機時）
api.autoSpin(20);       // 直接開始自動轉 20 手；50 或 Infinity 亦可
api.snapshot().autoSpin; // { active, left, menuVisible }
api.stopAutoSpin();     // 停止；進行中的那一手照常演完
```

## 12. 常見修改位置

| 想調整的內容 | 主要修改位置 | 連帶檢查 |
| --- | --- | --- |
| 防守率 | `SlotRules.ts` 的 `DEFAULT_DEFENSE_PROBABILITY` | 邊界測試、左右角色比例、說明文件；重建模型後才使用新值 |
| 初始點數／押注 | `SlotMachine` constructor 預設；或 Controller 的 `new SlotMachine(...)` | Bet 顯示、派彩與門檻、餘額不足測試 |
| Symbol 權重 | `SYMBOL_IDS` 與 `WEIGHTS` | 兩陣列順序、數量、模擬結果；不能宣稱已驗算 RTP |
| 派彩倍數 | `WAYS_ODDS`、`WAYS_BET_UNIT` | 連線合併、全 Wild 扣除、四捨五入、報獎級別、RTP 模擬 |
| 相鄰範圍 | `ADJACENT_ROW_STEP`（1＝含斜對角、0＝只算同列） | RTP 模擬、測試盤面 |
| 聽牌節奏 | Game 節點上 `SlotGameController` 的 `prewin*` 屬性 | 第 3 輪總時長、拉近倍率不可露出背景邊緣 |
| 大獎彈窗節奏 | Controller 頂端 `AWARD_IN_SECONDS`、`AWARD_COUNT_SECONDS`、`AWARD_HOLD_SECONDS`、`AWARD_OUT_SECONDS`、`AWARD_POP_SCALE` | 自動轉也會完整播；略過行為在 `playAward()` |
| Bingo 演出 | Controller 頂端 `BINGO_PULSE_SECONDS`、`BINGO_LEAD_PULSES`、`BINGO_SCALE_UP` | 報獎等待時間、與大獎面板的先後；循環到下一手由 `clearBingo()` 停止 |
| 自動轉 | Controller 頂端 `LONG_PRESS_SECONDS`、`AUTO_SPIN_OPTIONS`、`AUTO_SPIN_GAP_NO_WIN_SECONDS`／`AUTO_SPIN_GAP_WIN_SECONDS`／`AUTO_SPIN_GAP_AFTER_SHOW_SECONDS`；快速收尾條件 `isQuickRound()`；選單版位 `createAutoMenu()`；停止條件 `runAutoSpin()` | 選項文字（Infinity 顯示「無限」）、面板高度隨選項數變化、停止條件與文件 5.5 |
| 角色數量徽章 | `createCountBadges()` | 不可擋血條；左右角色背後側 |
| 大獎門檻 | `winTier()` | 邊界 5／10／18 倍、文件與測試 |
| 大獎圖片 | `showAward()` 與 SpriteFrame 欄位 | 保持 Big=M3、Mega=M2、Super=M1，或先更新規格 |
| 傷害／平手／復活 | `resolveSpin()` | 防守免傷、零血當手、下手恢復與 KO 保證 |
| 停輪節奏 | `view.spin(..., 0.7 + reel * 0.2)`、`SlotReelView.update()` | 左到右順序、最終四格與遮罩 |
| 命中時間／戰鬥速度 | Controller 的 `playbackRate`、`impactTime` | 出拳與受擊、扣血、Spine 時長同步 |
| HUD／文案／版位 | `createHud()`、`createAward()`、現有場景 | 720×1280 可讀性、按鈕遮擋與觸控 |
| 角色輪替順序／更換角色 | `SlotRules.FIGHTER_ROSTER`、Controller 的六個 SkeletonData 屬性與 `fighterSpines`、素材／場景 | 左右朝向、血條綁定、KO轉換與動畫名 |
| 改盤面尺寸 | 規則、場景、ReelView、Controller、測試 | 有多處固定三輪四列與格距，需整體修改 |

純改數值時，不需重跑場景建置工具。換圖時應保留原 `.meta` 或透過編輯器重新指定 SpriteFrame，不要任意產生新的 UUID 取代舊引用。

## 13. 工具、依賴與重建接線

### 13.1 工具清單

| 工具 | 用途 | 使用注意 |
| --- | --- | --- |
| [setup_slot_game.py](tools/setup_slot_game.py) | 掛 SlotGameController，填九個 Node 與十個圖引用並儲存 | 需要原場景與 state 裡的 UUID 能對上 |
| [setup_battle_scene.py](tools/setup_battle_scene.py) | 設定 Spine 資源、角色位置與 BattleIdleController | 會寫角色位置；目前工具預設 Y=-128，現有場景為 -170，重跑前必須核對 |
| [build_visual_scene.py](tools/build_visual_scene.py) | 透過 MCP 建初始 Canvas 與靜態盤面 | 是初建工具，不是目前最終場景的一鍵完整還原器 |
| [build_battle_spine.py](tools/build_battle_spine.py) | 由 GameArt/Battle 來源產生 mesh、動作與 atlas | 會重寫兩隻角色的生成資源；不要用來覆蓋美術已修改的正式 Spine |
| [cocos_mcp_client.py](tools/cocos_mcp_client.py) | 連接本機 MCP，呼叫編輯器 API | 目前固定 `http://127.0.0.1:3000/mcp` |
| [visual-scene-state.json](tools/visual-scene-state.json) | 保存節點、場景與 SpriteFrame UUID | 對應這一份場景，不是跨專案通用設定 |
| [test-slot-game.cjs](tools/test-slot-game.cjs) | 核心玩法與交易驗證 | Node＋Creator TypeScript |
| [test-battle-actions.cjs](tools/test-battle-actions.cjs) | 動作選擇與命中同步驗證 | 使用引擎替身；不是 Cocos 視覺驗收 |
| [validate_battle_spine.py](tools/validate_battle_spine.py) | Spine 資料、形變、動作首尾與場景引用驗證 | 不會啟動實際遊戲 |

### 13.2 重新接線程序

一般接手不必重做接線。只有 Controller 遺失或引用損壞時才考慮下列流程：

1. 備份現有場景、相關腳本 `.meta` 與 `visual-scene-state.json`。
2. 開啟正確專案與主場景，完成腳本匯入。
3. 確認本機 MCP 指向此專案，且工具可用。
4. 從專案根目錄執行：

```powershell
python tools/setup_slot_game.py
```

工具會核對專案絕對路徑與當前 scene UUID，使用 Cocos 編輯器 API 修改並儲存。`.scene` 與 `.meta` 維持由編輯器管理；不要用文字替換拼接場景引用。

移動到另一台電腦但保留相同 assets 與 `.meta` 時，根目錄由工具位置推導，不必沿用原本的 E 槽路徑；本機 MCP 端點與 Creator 安裝路徑則需各自確認。若節點曾刪除重建，舊 state 的 UUID 可能失效，需重新對照場景。

## 14. 自動測試與本次驗證結果

### 14.1 執行命令

在專案根目錄執行，每條命令確認退出碼為 0：

```powershell
node tools/test-slot-game.cjs
node tools/test-battle-actions.cjs
python tools/validate_battle_spine.py
node 'C:/ProgramData/cocos/editors/Creator/3.8.8/resources/app.asar.unpacked/node_modules/typescript/bin/tsc' --noEmit -p tools/tsconfig.slot-game.json --pretty false
```

兩支 `.cjs` 測試內的 TypeScript `require()` 目前也使用上述 Creator 安裝路徑。其他電腦若安裝位置不同，須修改這兩處與型別檢查命令。`temp/declarations` 由 Creator 產生，剛搬移專案時請先用編輯器開啟。

### 14.2 本次驗證紀錄

2026-12-15 新增自動轉後重新執行，結果如下：

| 檢查 | 結果與證據 |
| --- | --- |
| 核心測試 | **25 項通過**，退出碼 0（含角色輪替 M1→M2→M3→M1、Symbol05→03→01→05 與取消不換人，相鄰／斜對角／不相鄰、路徑數與中獎格、Wild 替代全部 8 種一般圖騰、全 Wild 扣除、Scatter 與 nudge 測試） |
| 轉輪模擬 | 一般停輪與聽牌停輪都停在指定四格；聽牌速度 1600 → 600 px/秒平滑下降，沒有跳速 |
| 固定命中 5,000 手 | 1,184 次擊敗保證檢查通過 |
| 自動攻防 5,000 手 | 3,544 次攻擊、2,867 次防守，防守比例 **80.90%**，225 次擊敗；免傷與 Wild 保證一致 |
| 機率邊界 | `<0.8` 防守、`≥0.8` 命中；左右角色、0%／20%／80%／100% 設定及非法亂數檢查通過 |
| 演出單元測試 | **20 組通過**；含原生動作選擇、大獎彈窗時間軸（共 7 秒、彈出衝過頭再回 1、跑分中／停留中略過、下 bar WIN 同步跑分）、雙方命中／防守、真實模型自動結果驅動 Controller，以及自動轉（20／50／無限倒數、沒中獎 0.25 秒／一般中獎 1.0 秒／完整演出後 0.25 秒間隔、快速收尾判定、自動轉時擊敗飛粒子不跳過、用完／NUDGE／點數不足／手動停止、長按 0.5 秒才彈選單、短按開轉） |
| Spine 驗證 | 兩隻角色四個動作、mesh 形變、首尾姿態與保存場景引用通過 |
| 遊戲資產型別檢查 | `tools/tsconfig.slot-game.json` 通過，退出碼 0 |
| 保存場景檢視 | 一個啟用的遊戲 Controller、九個 Node 欄位與十個 SpriteFrame 欄位皆有引用 |

這些固定種子模擬是測試證據，不是正式機率認證或 RTP 報告。實際短時間試玩不會固定重現 80.90%。

### 14.3 驗證範圍

- 核心測試不啟動 Cocos；演出測試使用最小引擎替身驗證呼叫與時序。
- 型別檢查包含 `assets/**/*.ts` 與 Creator declarations，排除 `extensions`、`library`，並使用 `skipLibCheck`。**不是整個編輯器擴充專案的無錯誤認證**。
- 根目錄直接執行 `tsc -p .` 曾有既有引擎 declarations／extensions 型別問題，應與上述玩法檢查分開處理。
- 實際預覽操作由使用者自行測試；本文件沒有補上新的實機通過紀錄、影片、行動裝置或正式建置證據。

## 15. 人工驗收清單

此表是接手者待執行的驗收，不代表已全部通過。建議記錄測試日期、裝置、盤面、手號、結果與影片。

| 項目 | 操作與預期 |
| --- | --- |
| 啟動 | 無腳本遺失、主場景正常、HUD／SPIN 可見 |
| 一般 Spin | 按鈕與空白鍵皆能啟動，三輪四格，依左到右停輪 |
| 防連點 | 旋轉與報獎中連按不會重複扣押注或重入 |
| 左方攻擊 | 指定 Symbol5 較多盤面，左方出拳、右方反應 |
| 右方攻擊 | 指定 M1 較多盤面，右方出拳、左方反應 |
| 平手 | 兩種圖騰相同數量或皆零，無攻擊、無扣血 |
| 防守 | 雙方各測一次，播放防守，三格／殘一格都不扣血 |
| 命中 | 雙方各測一次，出拳到達時播放受擊並扣一格 |
| 殘血防守 | 一格血防守後仍一格，不會變 Wild |
| KO | 第三次未防守命中後零血；停輪有敗方圖騰、再轉 Wild、一定有獎 |
| KO 計數一致 | 補出的敗方圖騰不會讓停輪顯示的攻擊數量勝負顛倒 |
| 復活 | 零血保持至當手結束，下手恢復三格 |
| 連線／Wild／Scatter | 相鄰（含斜對角）才中獎、差兩列以上不中獎、Wild 可替代任何一般圖騰、斷輪不中獎、三個 Scatter 與同手多獎正確 |
| Bingo | 中獎格在最上層放大再縮回原大小循環播放，不被輪框遮住，沒中獎的格子壓暗；按下一手 Spin 才停並還原亮度 |
| 聽牌 | 第 1、2 輪有 Scatter 時第 3 輪由快變慢、畫面拉近、第 3 輪亮框、Scatter 循環、其他格壓暗；停輪後全部還原 |
| 自動轉 | 長按 SPIN 約 0.5 秒彈出 20／50／無限，放開不開轉；選 20 會連續轉 20 手、按鈕顯示剩餘手數；停輪後沒中獎約 0.25 秒、一般中獎約 1.0 秒就接下一手；擊敗飛粒子、大獎面板照常完整播完；中途點「停止」或空白鍵後這手演完即停；點數不足、觸發 NUDGE 會自動停；點遮罩可關選單 |
| 角色數量 | 全部停輪後數量顯示在血條外側上方，不擋血條；下一手開轉時仍保留，第 1 輪停輪才消失 |
| 轉動大小 | 轉動中圖騰與停輪後大小一致 |
| Big／Mega／Super | 各以範例驗證 M3／M2／M1 圖與贏分；彈窗放大衝過頭再縮回（0.5 秒）、跑分約 5 秒（下 bar WIN 同步跑）、停 1 秒、縮小消失 0.5 秒 |
| 略過 | 跑分中點擊或空白鍵直接跳到最終分數，停留中點擊立刻消失；不穿透觸發下一手、不漏結算 |
| 點數 | 開轉扣 10、結束加 win，無獎只扣押注，不能重複入帳 |
| 遮罩與版位 | 捲動不越界，文字不擋角色、血條或盤面 |
| 停用／取消 | 途中停用退回押注；舊 async 不再改血或加獎；第一手盤面還原另記限制 |
| 背景分頁 | 切頁回來不重複攻擊、不重複結算、不永久卡住 |
| 錯誤與資源 | Console 無新增例外，貼圖與動作皆存在 |
| 其他解析度／行動裝置 | 另行驗證適配與觸控，不以 720×1280 桌面預覽代替 |

## 16. 故障排查

| 症狀 | 優先檢查 |
| --- | --- |
| 編輯器看不到 SPIN | HUD 是 runtime 建立；先啟動主場景預覽 |
| 預覽也沒有 HUD | Game 節點是否啟用、SlotGameController 是否掛載、start 是否拋例外 |
| `SlotGameController requires three reels and all ten SpriteFrames` | 檢查 Inspector 的三個輪引用與十個 SpriteFrame；其他 Node 也應逐一核對 |
| `Reel requires four existing symbol cells` | 輪的四個 `Cell*`、children 順序，以及 `Symbol` 子節點與 Sprite |
| 有防守動畫卻仍扣血 | 看 `pending/last.attacks[].outcome`；不能只切換動畫，結果必須是 `blocked` |
| 永遠被打中 | 查看 `defenseProbability` 是否 0.8；是否測試時傳了 `{ defending: [] }`；是否仍跑舊預覽 |
| 連續很多次防守 | 80% 防守本來可能連續發生；用指定命中範例驗證，不以少數手判斷故障 |
| 動作沒有播放／左右錯誤 | 核對 Skeleton 節點名、四個動畫名、對應資料與 `spineName()`（換人後節點名會跟著改） |
| 點角色不再能手動防守 | gameplayManaged 開啟後由遊戲接管，屬目前設計 |
| 拳頭與扣血不同步 | 核對素材動作長度、0.42 命中時間、playbackRate 與測試 speed |
| KO 後盤面和傳入盤面不同 | 模型會插入保證列並維持數量優勢；比較 landedBoard 與 board 判讀 |
| 模型血量與畫面不同 | 演出中模型尚未 settle；看 pending.healthAfter 與 displayedHealth |
| 大獎用錯圖 | 檢查整手 tier、showAward 與 Inspector 的 M1／M2／M3 引用 |
| 「無法開始：…」訊息 | beginSpin 的非點數錯誤（例如盤面格式錯誤），訊息後面是原始錯誤文字 |
| 轉動時圖騰變大、停輪縮回 | 檢查 `SlotReelView` 是否仍把所有轉輪 Sprite 設為 `trim=false`、CUSTOM、150×150 |
| `__slotGame` 不存在 | 是否 PREVIEW、是否選錯 frame、start 是否完成或已銷毀 |
| 接線工具連不上 | Cocos MCP 是否啟用、端點是否 127.0.0.1:3000、目前專案與 scene UUID 是否正確 |
| 換機後測試找不到 TypeScript | 修正 `.cjs` 內 Creator 路徑，並先產生 temp/declarations |

## 17. 實作限制與後續接入工作

### 17.1 本版尚未提供

- 連線登入、正式 Spin／StartGame 封包、伺服器權威結果、錢包與存檔。
- 掉落消除、多輪連消、Combo、補牌與連消封包。
- Free Game、Bonus、Buy Bonus、Jackpot、MaxWin、TotalWin 等正式特色流程。
- IGS 共用下 bar、AwardController、WinEffectManager、音效混音與正式多語系。
- 正式數學模型、RTP、波動度、正式轉輪帶、正式派彩及發行驗收。
- 自動旋轉、押注選擇、遊戲內點數重設入口。
- 正式發布建置、裝置適配、效能與長時間壓力測試的通過紀錄。

### 17.2 維護時應注意的限制

1. **幾何固定值較多**：盤面擴充需同改規則、場景與畫面公式。
2. **命中點以程式時間設定**：目前 Spine 沒有 impact event；換動作後須同步修改。
3. **例外收尾**：beginSpin 依 `SlotError.code` 顯示訊息；演出途中的非預期例外會 `console.error`、退回押注並恢復可 Spin（`resetRound()`）。正式化時仍需接上正式錯誤回報。
4. **取消不是斷線重連**：第一手取消盤面復原、背景／啟用生命週期需人工驗收。
5. **HUD 為程式建立**：尚未抽成美術可直接編輯的 prefab；靜態場景與執行畫面有差異。
6. **資源產生器不等於最終場景快照**：直接重跑可能覆蓋目前已調整的版位或角色資料。
7. **樣本亂數不是正式數值認證**：特別是 KO 會改盤，不能由單格權重推算正式 RTP。

### 17.3 若要接服務端

接手者應先定義權威來源：盤面、角色圖騰數量、攻擊者、防守／命中、HP、Wild 轉換與獎金由哪一端決定。建議保留明確的結果資料，讓演出只消費同一份結果，避免伺服器給命中、前端又抽成防守。

目前 `SpinResult` 可作為本機演出資料的參考，**不是既有服務端封包規格**。接入時還要處理押注失敗、重送、恢復、結算冪等與正式餘額同步；不要把現有 `cancelSpin()` 的本機退押注直接套到正式交易。

### 17.4 若要接 IGS 共用模組或連消

先確認目標專案版本與真實 API，再規劃自建核心與共用模組的替換邊界。不要直接用共用 SlotModule 覆蓋目前同名目錄。若加入 AwardController，先依技能做繼承／Hook／Extension 相容性判斷；目前原型沒有可直接替換掛上的 Award 子類。

連消技能與 WildFrontier 離線參考可供設計，但必須另做盤面移除、掉落、補牌、每段派彩、取消與封包適配；不能把本版一般捲動轉輪稱為已完成 Drop／cascade。

## 18. AI 規則、技能與交付檔案

### 18.1 給接手 AI 的執行原則

1. 說明、提問與交接回覆使用繁體中文；程式碼與識別字維持原文。
2. 先讀實際程式、場景掛載與最新使用者規格，再套用技能。
3. 保留 `Symbol05` 左方、`M1` 右方、平手不攻擊及 80% 防守／20% 受擊的最新規格。
4. 規則計算與演出分離；動畫不能自行另算扣血、改盤或入帳。
5. 修改場景與資源引用使用 Cocos 編輯器／MCP；保留 `.meta` 與 UUID 對應。
6. 每段長 async 都須維持取消與舊手失效保護，不能讓過期手結算。
7. 測試報告分清楚單元測試、靜態型別檢查、編輯器匯入與實機回放，未執行者不寫通過。

### 18.2 歷史知識的適用範圍

`.kiro/steering/game.md`、`shared-modules.md` 等檔案仍含 G1058／MoneyGong 與五個共用 submodule 的歷史描述。**目前本專案實際資產只有 `Game` 與自建 `SlotModule`，不具備那些歷史框架結構。**

這些知識可供未來移植參考；遇到路徑、類別、GameID、模組所有權與本文件不一致時，先以當前程式與最新明確授權核實。若未來真的導入共用 submodule，屆時再重新確認共用程式禁改與遊戲層擴充規範。

### 18.3 可參考的本地技能

| 技能 | 適合後續工作 | 本版狀態 |
| --- | --- | --- |
| [slot-cascade-reel](.agents/skills/slot-cascade-reel/SKILL.md) | 轉輪、停輪、掉落連消、WildFrontier 離線來源與 Award 相容性 | 參考知識；本版沒有連消執行器 |
| [slot-award-presentation](.agents/skills/slot-award-presentation/SKILL.md) | 正式報獎與 AwardController 流程 | 本版採自製靜態報獎 |
| [slot-downbar-win-balance](.agents/skills/slot-downbar-win-balance/SKILL.md) | 平台 WIN 與正式餘額同步 | 本版為本機點數 |
| [slot-code-fx](.agents/skills/slot-code-fx/SKILL.md) | 後續程式特效與節奏調整 | 按新需求另行使用 |
| [slot-fake-data](.agents/skills/slot-fake-data/SKILL.md) | 正式 LocalGameData／封包回放 | 本版用直接指定 Board 與 BattleOptions |

技能是開發時的工作方法，不是執行遊戲所需的 runtime。接手者不必安裝 AI 技能才能開啟 Cocos 預覽。

### 18.4 專案打包與交接順序

應保留 `assets` 及全部 `.meta`、`settings`、`package.json`、`tsconfig.json`、`tools`、本文件；若需後續調美術或生成 Spine，也保留 `GameArt` 與 `Symbol`。需要相同編輯器工具時，連同 `extensions` 一起交付並確認其依賴。

`library`、`temp`、`profiles` 等目前在 `.gitignore` 中，屬本機／生成資料；接手機可由 Creator 重新產生。尤其 `profiles` 的預覽選擇不一定隨交付保留，所以第一次請明確選「目前場景」。

建議接手順序：先完成第 1 節啟動，再讀第 2、4 節規格，核對第 7 節接線，執行第 14 節測試，最後依第 11、15 節記錄人工回放。修改程式後同步更新規格、測試與本文的驗證日期。

附：較短的操作說明見 [tools/SlotGame.md](tools/SlotGame.md)。
