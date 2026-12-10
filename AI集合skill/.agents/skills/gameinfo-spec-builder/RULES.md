# GameInfo spec.json 格式規範

> 跨遊戲通用。權威來源是「GameInfo 說明頁產生器」的原始碼（單一 HTML）；本檔是它的萃取。
> 工具位置、兩代產生器差異、陷阱清單見 `E:\Igaming\GAMEINFO_PLAYBOOK.md`。

## 0. 一條原則

**欄位名照抄，不要靠語感。** 工具對不認識的欄位**不報錯也不忽略警告，就是靜默不生效**。以下每個名字都在原始碼裡驗過。

已知曾猜錯：

| 寫錯 | 正確 | 後果 |
|---|---|---|
| `attachPaytable` | **`appendPaytable`** | 段落有文字但沒有賠付表 |
| `rtp2Label`（拿來放 Extra Bet RTP） | **`extraBetRtpLabel`** | 數值區標籤錯行 |

---

## 1. 頂層

```jsonc
{
  "schemaVersion": "1.0",
  "dictionary": {},        // key → I18nText。匯入 Book1 用;自己產可留空物件
  "meta":        Meta,
  "logo":        Logo,
  "symbols":     [Symbol],
  "sections":    [Section],
  "paytable":    Paytable,
  "toggles":     Toggles,
  "commonTexts": CommonTexts,
  "devPreview":  DevPreview
}
```
少 `schemaVersion` 會被工具擋掉（`if (!spec.schemaVersion) throw`）。

---

## 2. I18nText

```jsonc
{ "cht":"", "chs":"", "en":"", "th":"", "vi":"", "ms":"", "es":"",
  "key": "rule5-1",                              // 選填
  "socialApiOverride": { "en":"…", "es":"…" } }  // 選填
```

| 規則 | 說明 |
|---|---|
| 七語必填 | `cht chs en th vi ms es`。缺任一語系工具的匯出前檢查會列出來 |
| `socialAPI` 系列**不要填** | 工具依 en／es 自動套術語表（bet→play、Free Games→Free Spins、Pay Table→Prize Table…） |
| `socialApiOverride` | 只在自動換推的結果不通順時才用 |
| `key` | 釘住 i18n key。搬段落也不會錯位；不填則匯出時依位置自動編號 |

---

## 3. Meta / Logo / Symbol / Asset

```jsonc
Meta   = { "id": "1028", "code": "AR2", "name": I18nText }
Asset  = { "fileName": "M1.png", "hasRealFile": false, "subDir": "Symbols" }
Logo   = { "default": Asset, "zh": Asset|null, "vi": Asset|null }
Symbol = { "key": "M1", "image": Asset, "displayType": "PLAIN" }
```

| 欄位 | 合法值 / 慣例 |
|---|---|
| `meta.id` | 機台編號。規格書分頁名常帶著（`1028_狂野邊境規格書…`） |
| `meta.code` | 遊戲代號（例 `AR2`）。**規格書通常沒有** → 留空,交使用者跟平台配號的人要 |
| `Asset.subDir` | 一般符號 `"Symbols"`；版面圖 `"lines"`；LOGO 放根層 `""` |
| `Asset.hasRealFile` | 沒圖就 `false`。工具會產「寫著檔名的代圖」並在匯出時列缺圖清單 |
| `logo.default.fileName` | 慣例 `logoEn.png` / `logoCh.png` / `logoVi.png`。**規格書沒指定就留空**，別沿用上一款 |
| `displayType` | `"LG"`(長條) \| `"NOR"`(稍大) \| `"PLAIN"`(一般 1x1)。依「圖騰設計」分頁的**面積**欄；1x1 → `PLAIN` |
| `Symbol.key` | 只能英數。文案裡寫 `@key` 就會換成該圖 |

---

## 4. Section

`kind` 四種。`betInfo` / `buttons` 只有 `{ id, kind }`，內容由平台元件產生，**只決定出現在第幾段**。

```jsonc
{ "id": "id-xxxx",
  "kind": "ruleList",
  "titleMode": "header",
  "title": I18nText,
  "boxStyle": "no-border",
  "numbering": "sequential",
  "rules": [ { "text": I18nText, "afterImage": { "image": Asset } } ],

  // 以下選填
  "subLabel": I18nText,
  "topImages": [ { "kind":"symbol", "symbolKey":"SC", "size":"LG" },
                 { "kind":"custom", "ref": { "image": Asset, "widthPercent": 80 } } ],
  "topImagePlacement": "inside",
  "appendPaytable": true,
  "visibleWhen": "hasBuyBonus" }
```

| 欄位 | 合法值 | 說明 |
|---|---|---|
| `kind` | `ruleList` \| `symbolCallout` \| `betInfo` \| `buttons` | |
| `titleMode` | `header`(框外大標) \| `inline`(框內置中) \| `none` | |
| `boxStyle` | `bordered`(有白框) \| `no-border` \| `plain`(不包框) | 只有 `ruleList` 有 |
| `numbering` | `sequential`(1. 2. 3.) \| `none` | 見 §5 |
| `topImages[].size` | `LG` \| `NOR` \| `base` \| `natural` | 對到 `symbol-line-img*` class |
| `topImagePlacement` | `inside`(框內) \| `outside`(框外) | 有頂圖才需要 |
| `appendPaytable` | `true` | ★ 這段後面接賠付表。**至少要有一段設它**，否則賠付表不會出現 |
| `visibleWhen` | `"hasBuyBonus"` | 唯一合法值。對應 `toggles.hasBuyBonus` |

`symbolCallout`（符號卡片）：沒有 `boxStyle` / `numbering` / `rules`，改用
```jsonc
"callouts": [ { "symbolKeys": ["WILD1","WILD2"], "text": I18nText } ]
```

### 4.1 i18n key 命名（工具 `resolveKeys()`）

| 內容 | key |
|---|---|
| 段落標題 | `subtitle{段落序號}` |
| 框內小標 | `sublabel{n}` |
| 規則 | `rule{n}-{條號}` |
| 符號卡片文字 | `symtext{n}-{m}` |
| 遊戲名稱 | `game-name` |

`{n}` = **段落在 `sections` 裡的位置**（1 起算），不是規格書的 subtitle 編號。搬段落會讓 key 指到別段 —— 工具第一次拖曳時會自動把 key 釘進 `I18nText.key`。若 Book1.xlsx 已送翻譯，**產 spec 時就先把 key 釘上**比較安全。

---

## 5. 編號策略（★ 最容易做錯）

工具慣例：**文字不放編號，由 `numbering` 讓元件加**（內建範本的文字也都沒編號）。
但規格書原文自帶「1. 」。

| 規格書原文 | 做法 | 做錯 |
|---|---|---|
| 每一條都是 `1. …` `2. …` | 剝掉 `^\d+\.\s*` + `numbering: "sequential"` | 不剝 → 畫面 **`1.1.`** |
| 原文沒編號（賠付表／設備操作／中斷處理機制常見） | 原文照留 + `numbering: "none"` | 設 sequential → 工具硬加編號 |

**逐段判斷，同段不混用**：一段內若**每一條**都符合 `^\d+\.\s*` 才算「有編號」。

---

## 6. Paytable

```jsonc
{ "tiers":   [ { "label": "6X", "oddsSlot": 5 },
               { "label": "5X", "oddsSlot": 4 },
               { "label": "4X", "oddsSlot": 3 },
               { "label": "3X", "oddsSlot": 2 } ],
  "entries": [ { "symbolKey": "M1", "oddsIndex": "1" } ] }
```

| 欄位 | 說明 |
|---|---|
| `tiers[].label` | 顯示的檔位名。檔位數不固定（3、4、5 檔都行） |
| `tiers[].oddsSlot` | 讀 `oddsInfo[key]` 陣列的**索引**。慣例 `連線數 - 1`（連 6 → index 5） |
| `entries[].symbolKey` | 必須在 `symbols` 裡登記過 |
| `entries[].oddsIndex` | **正式資料**，後端 `oddsInfo` 的 key。會寫進 `OddsInfoManager.tsx` |

**只列付費符號**。SCATTER（多數遊戲不參與贏分）、WILD（替代用）、BUY（介面鈕）不列。

> ⚠️ `oddsIndex` 決定對到後端哪一組賠率，**猜錯會賠錯**。規格書「圖騰設計」ID 欄空白時，填佔位值並在交付報告裡明講要問企劃。

---

## 7. Toggles

```jsonc
{ "showBtnInfo": true, "showBetInfo": true, "showAutoBtn": true,
  "showTurboBtn": true, "useTurboPhase": false, "hasBuyBonus": false }
```
上線時由平台同名欄位決定，這裡**只影響預覽**。但 `hasBuyBonus` 會連動 `visibleWhen` 段落在預覽中是否出現，所以要設對。
`useTurboPhase: true` 才會用到 `commonTexts.superTurboInfo`。

---

## 8. CommonTexts（18 欄）

值是 `I18nText`；**該遊戲沒有的設 `null`**。
工具的 `i18nKeys()` 用 `if (text)` 判斷 —— `null` 會被跳過，空物件會被寫進語系檔變空字串。

| commonTexts 欄位 | 規格書 key | 備註 |
|---|---|---|
| `payoutInfoTitle` | `Payout` | 數值區標題 |
| `maxPayoutLabel` | `max-payout` | **只留前綴**，去掉 `{TBD}` |
| `maxWinOddsLabel` | `max-winodds` | 同上 |
| `minBetLabel` | `min-bet` | 同上 |
| `maxBetLabel` | `max-bet` | 同上 |
| `rtpLabel` | `RTP` | 去掉 `{TBD}` 與尾隨 `%` |
| `rtp1Label` | `RTP1`（RTP（Buy Bonus）） | |
| `extraBetRtpLabel` | `RTP2`（RTP（Extra Bet）） | ★ 不是 `rtp2Label` |
| `rtp2Label` | — | Super Buy bonus。多數遊戲沒有 → `null` |
| `buttonsTitle` | `buttons` | |
| `spinInfo` | `spin-info` | |
| `autoInfo` | `auto-info` | |
| `turboInfo` | `turbo-info` | |
| `superTurboInfo` | — | 超加速。`useTurboPhase` 為 false 時 → `null` |
| `betInfo` | `bet-info` | |
| `optionInfo` | `option-info` | |
| `ruleInfo` | `rule-info` | |
| `soundInfo` | `sound-info` | |

標籤類的清洗規則：
```python
text.replace('{TBD}', '')          # 去掉佔位符
re.sub(r'\s*%\s*$', '', text)      # 去掉尾隨的 %（RTP = {TBD}% → RTP =）
.rstrip()
```
元件會自己接上平台傳來的數值與 `%`。

---

## 9. DevPreview

```jsonc
{ "oddsInfo": { "1": [0,0,25,50,100,220] },
  "infoMaxPayout": 100000, "infoMaxWinOdds": 1024,
  "infoMinBet": 50, "infoMaxBet": 5000,
  "currencySymbol": "$", "infoMaxLines": 50,
  "rtp": "96.00",
  "buyBonusDataList": [ { "BetList": [ { "CostMulti": 100 } ], "Rtp": 96.0 } ],
  "logo": "logo", "lang": "en",
  "extraInfo": { "bet_level": [], "Rtp1": 96.0 },
  "Rtp1": "", "currencyRatio": 0.01, "decimalPlaces": 2, "isDaraEnv": false }
```

**全部是預覽假資料**，工具說明頁自己寫「填錯也不影響上線」。但要填到能看出版面：

| 欄位 | 影響 |
|---|---|
| `oddsInfo` | 賠付表的數字。**key 必須涵蓋所有 `entries[].oddsIndex`**，陣列長度要蓋到最大的 `oddsSlot`，否則預覽是空的 |
| `extraInfo.Rtp1` | 有值才顯示 `extraBetRtpLabel` 那一行 |
| `buyBonusDataList[0].Rtp` / `[1].Rtp` | 分別對應 `rtp1Label` / `rtp2Label` |
| `isDaraEnv` | `true` 時預覽會做社交版用詞轉換（bet→play） |
| `rtp` | **字串**（新版 `GameInfo` type 是 string） |

---

## 10. 不要放進 spec 的東西

| 項目 | 為什麼 |
|---|---|
| 跑馬燈 1／2 | 沒有 key、繁中常空白，屬遊戲端跑馬燈 |
| `bb1` / `bb2` | Buy Bonus 選單標籤，給遊戲端用 |
| `loading1`~`loading4` | LOADING 頁 |
| `socialAPI` / `socialAPI_es` 欄 | 工具自動換推 |
| 含 `{TBD}` 的規則 | 會把 `{TBD}` 印給玩家看 |
