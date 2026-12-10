# 規格書格式規範（house 風格 / 區塊 schema / 慣例）

> 跨專案逆向 + 規格/流程圖**總則**見 `E:\Igaming\SLOT_PLAYBOOK.md`（5 款遊戲速查表、框架不變量、三大查證紀律、SOP）。本檔聚焦規格書格式與內容鐵則。

通用、與專案無關。任何 slot 規格書都照這套，外觀與用語才一致。

## 資料格式（區塊式 JSON）
`spec_gen.py` 讀的唯一資料來源：
```jsonc
{
  "meta": { "game": "遊戲名", "ncol": 9 },     // ncol=分頁寬欄數，預設 9，可省略
  "sheets": [
    { "name": "分頁名(≤31字)", "blocks": [ ...區塊... ] }
  ]
}
```

### 區塊型別
| t | 用途 | 欄位 | 外觀 |
|---|------|------|------|
| `title`   | 該頁大標題 | `text` | 深藍底白字（每頁第一塊） |
| `sub`     | 小節標題 | `text` | 灰底深藍粗體，自動加「■ 」 |
| `bullets` | 條列 | `items:[str]` | 自動加「◎ 」（若已以 ◎◆-˙•※ 開頭則不重複） |
| `table`   | 表格 | `headers:[str]`, `rows:[[str]]` | 藍底白字表頭；每列長度需 = headers |
| `steps`   | 分鏡 | `items:[{step,desc,img?}]` | 固定欄「步驟｜內容｜參考圖」；img 預設「需編導提供參考圖」 |
| `image`   | 畫面佔位 | `text` | 藍底，自動加「🖼 【需編導提供參考圖】 」 |
| `note`    | 小註 | `text` | 灰字，自動加「※ 」 |
| `spacer`  | 空行 | — | 留白 |

## 自動上色（關鍵字觸發，不必手動）
- **黃底（待企劃/數值）**：字串含「企劃 / 數值團隊 / TBD / 待確認 / 待補」→ 數值佔位。
- **藍底（待美術圖）**：字串含「編導 / 參考圖」→ 畫面佔位；`image`、`steps` 的參考圖欄、`note` 含參考圖者皆自動藍底。

## 特色存在性查證（先於下筆 — 鐵則 0）

**別把「共用框架/引擎支援某特色」誤當成「這個遊戲有該特色」。** 寫任何特色分頁（免費/特色遊戲、JP、BONUS、EXTRA BET、收集…）前，該特色必須對**這個遊戲**有 **≥1 項正面證據**：

1. **遊戲端有對應客製碼** — 如 `extends FGBase`、專屬資料夾/State（`FreeGame/`、`States/FG`…）。
2. **場景/資產有專屬內容** — 場景的特殊遊戲清單**非空**（如 `specialGameRemoteList` 有項目）、或有專屬場景/prefab/BGM。
3. **實際遊戲資料會進入該特色** — 樣本/伺服器資料出現**非零**特殊遊戲狀態（`sg_state≠0`、`sg_id` 指向真實特色），或開局資料**宣告**了特色清單。

**不算證據（常見誤判來源）：**
- submodule 框架內存在 `FGBase`/`SpecialGameAgent`/`FreeGameTimeCtrl`/`InGameJpController` 等檔 —— **每款遊戲都有**，只是引擎能力。
- 設定檔（HostSettingJson 等）裡指向**不存在檔案**的殘留路徑（如 `*_FreeGame_Extra`），或**借用他款 ID**（G15/G62…）的樣本資料。

**查不到正面證據時**：不可寫「有」。改標「**框架支援，本遊戲未實作，待企劃確認**」，或單獨做一頁「（特色）現況」據實記錄查證結論（見 `validate.py` 會對特色分頁發出 ⚑ 查證提醒）。

> 速查指令：`grep -c specialGameRemoteList`(看是否非空)、`grep sg_state <本地資料>`(看是否全 0)、`find Game/Scripts -iname "*FreeGame*"`(看遊戲端有無客製)。

## 停輪後表演盤點（規格 × 程式 交叉檢查）
做規格書（尤其〔演出說明〕〔動畫演出時長〕〔音樂音效〕〔美術素材需求清單〕分頁）時，**必須完整盤點「主遊戲停輪後會做的所有表演」並逐項對照程式**，避免漏掉。常見表演（依該遊戲增減）：
1. 中獎連線 / 中獎框 / 燈號（line / ways bingo）。
2. 中獎分級演出 + 滾分（一般 / BIG / MEGA / SUPER WIN…）。
3. 中獎音效（一般連線 / 百搭 / 大獎 BGM）。
4. 特殊符號演出（WILD / SCATTER / BONUS 的出現 / 變身 / 收集動畫）。
5. **飛行物 / 收集**（銅錢、圖騰值飛向某目標：聚寶盆 / 鞭炮 / 收集欄）。
6. **計量器 / 彩金累積與升級**（JP meter、聚寶盆「吃幣長大」分階段）。
7. 進特色 / JP 前的前置：鈴聲、轉場布幕、字卡。
8. 押注門檻相關表演（某些表演只有押注達一定段才出現）。

**怎麼在程式裡找全（別只搜主檔、別只搜 "wild"）：**
- 先搜「停輪事件訂閱」找出所有掛在停輪上的表演元件：`grep -rnE "eventSingleWheelStopped|eventWheelStopped|WheelsAllStopped|onStopped"`。〔本系列『WILD 飛幣→聚寶盆』就是某元件訂閱 `eventSingleWheelStopped` 才查到的，主遊戲主檔完全沒提、搜 "wild" 也搜不到。〕
- 報獎掛鉤：`onBeforeShowAward|playAward|ShowAward`。
- 飛行 / 收集 / 幣 / 罐：`fly|Fly|coin|Coin|collect|Collect|pot|Pot|聚寶|GoldenPot`。
- 特殊符號演出：`SymbolShow|ScatterIn|WildShow`。動畫秒數：`*FlyDuration|*ShowDuration|AnimationDuration`。
- 表演常拆在各 controller / 符號 / 聚寶盆元件，命名不一定含玩法字眼 → 一路追「事件訂閱 → 方法 → 飛行目標」到底。
> 秒數可填程式現值（標「實際以編導為準」）；觸發門檻 / 機率 / 押注級距一律「由企劃 / 數值團隊提供」；畫面「需編導提供參考圖」。

## 內容鐵則
1. **白話、零技術術語**：不得出現類別/檔名/CamelCase、函式名、enum、檔案路徑與行號、封包欄位（sg_state/sg_map/cmd_data…）、狀態機代號。
2. **數值不捏造**：賠率/機率/RTP/獎金/觸發次數/下注級距 → 寫「由企劃／數值團隊提供」。來自官方規格書的數字可填，但加「取自參考規格，實際以企劃為準」。
3. **畫面用佔位**：用 `image` 或備註「需編導提供參考圖」，不要硬寫過細美術描述。
4. **命名沿用官方／業界**：有官方規格書時以它為準（步步高=FEATURE GAME、聚寶盆=JP、黃金圖騰=FEATURE、鞭炮/大炮、EXTRA BET、ALL WAYS、SCATTER、WILD…）。
5. **音效名以資產表為準**（如 AudioMixer.json），非僅程式 `play()` 字串。

## 分頁結構（依該遊戲特色增減；常見欄位）
- **遊戲規格頁**：`基本設定`(bullets)＋`符號介紹`(table: 符號類別|連線|賠率)＋`特殊符號`(table: 符號|說明)＋`遊戲流程`(steps)。
- **FEATURE**：bullets（黃金符號依押注開啟、賠率高於一般…）。
- **FEATURE GAME**：`觸發條件`/`玩法`/`表演順序`(bullets)＋`進場流程`(steps)。
- **EXTRA BET**：bullets＋`POP UP 流程`/`給 BONUS 流程`(steps)。
- **JP GAME**：`累積與觸發`/`玩法規則`(bullets)＋`押注段對獎項`(table)＋報獎光效(bullets)＋`流程`(steps)。
- **演出說明**：table（表演段｜表演敘述｜參考圖；參考圖填「由編導提供」）。
- **音樂音效**：table（分組｜檔案名稱｜使用時機｜Loop｜備註）。
- **2D 動態及特效**：table（工項｜內容說明｜類型｜參考圖）。
- **2D 靜態圖**：table（畫面｜項目｜備註）。
- **美術素材需求清單**：table（素材類別｜素材名稱(白話)｜用途/出現處｜類型｜備註；註明直/橫版需求）。
- **動畫演出時長**：table（演出｜時長(秒)｜說明｜備註；秒數取自程式固定常數）。

## 驗證標準
跑 `python validate.py <data.json>`：**無結構錯誤**（table 每列長度=headers、steps 有 desc、無未知區塊型別、每頁有 title）；裸數值提醒應逐一確認是否該改為「由企劃/數值團隊提供」。
產出後可用 openpyxl 抽查或對照黃金樣板 `docs/Fortune_Four_ArtSpec.xlsx`。
