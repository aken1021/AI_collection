---
name: gameinfo-spec-builder
description: 把企劃的「規格書 INFO／多國語系表」轉成官方 GameInfo 說明頁產生器吃的 spec.json。當使用者要做／更新某款 slot 的「遊戲說明頁」（玩家點『規則』看到那一頁）、要把規格書文案填進 GameInfo 工具、或要修既有 info 專案的說明頁內容時使用。產出 spec.json 供人工匯入工具再匯出 zip；欄位名一律查工具原始碼禁止靠猜，編號策略依規格書原文逐段判斷，{TBD} 與規格書沒有的項目一律不留。
---

# GameInfo 說明頁 spec.json 產生 agent

把企劃規格書的 `INFO`／`多國語系表` 分頁，轉成官方「GameInfo 說明頁產生器」能匯入的 **`spec.json`**。

## 何時用
- 新遊戲要做說明頁（玩家在遊戲裡點「規則」看到的那一頁）。
- 規格書改版，要把新文案更新進說明頁。
- 手上只有規格書，要交出一份工具吃得下的資料。

## 何時**不要**用
- 只是要看／改某個既有 info 專案的程式 → 直接讀那個專案。
- 要做給美術／企劃看的**遊戲規格書** → 用 `slot-spec-builder`（那是另一件事）。

## 產出
單一 **`spec.json`**，交使用者在工具裡「匯入 → 只匯入 spec.json」。

**Claude 不能代做的部分**：工具在內網、需帳密登入（不能代輸入密碼），所以匯入、匯出 zip 一律由使用者操作。skill 的職責到 spec.json 為止。

## 鐵則（務必遵守）

1. **欄位名查原始碼，禁止靠猜。**
   工具是單一 HTML，請使用者貼進對話就能 grep。已知易錯：
   - `appendPaytable` ← **不是** `attachPaytable`（猜錯會靜默失效：段落有文字但沒有表）
   - `RTP2`（RTP（Extra Bet））對到 **`extraBetRtpLabel`** ← 不是 `rtp2Label`
   完整 schema 見 `RULES.md`；沒有原始碼時退而求其次讀既有匯出包的 `tool-backup/spec.json`。

2. **編號策略逐段判斷，同段不混用。**
   規格書原文自帶「1. 」前綴，工具又會自己加編號 → 不處理就變 `1.1.`。
   - 一段內**每一條**都符合 `^\d+\.\s*` → 剝掉前綴 + `numbering: "sequential"`
   - 否則（原文本來沒編號，如賠付表／設備操作／中斷處理機制）→ 保留原文 + `numbering: "none"`

3. **規格書沒有的不留。**
   從既有匯出包繼承 `commonTexts` 時，把該遊戲沒有的項目設成 **`null`**（不是空字串）：常見是 `rtp2Label`（Super Buy bonus）、`superTurboInfo`（超加速）。`logo` 若規格書沒指定檔名就留空，別沿用上一款的。

4. **`{TBD}` 一律不進畫面。**
   - 標籤類（`max-payout`/`RTP`…）：去掉 `{TBD}` 與尾隨 `%`，只留前綴（數值由平台灌）
   - 規則類（`Extra Bet費用：{TBD}。`）：整條刪掉，並在報告列出，等企劃給值再加回

5. **猜不到的一定要標出來問，不能默填。**
   `paytable.entries[].oddsIndex` 是**正式資料**（會寫進 `OddsInfoManager.tsx`），決定對到後端哪一組賠率 —— 規格書「圖騰設計」ID 欄空白時要明講是佔位值。
   （對比：`devPreview` 全是預覽假數字，工具說明頁自己寫「不會變成正式設定」，可以放心填。）

6. **`socialAPI` / `socialAPI_es` 不要填** —— 工具依 en／es 自動套術語表換推。

7. **跑馬燈、`bb*`、`loading*` 不是說明頁內容**，不要帶進 spec。

8. **產完先跑 `validate.py`**，再交使用者匯入。

9. **檔名帶版號**（`spec_<Game>_v2.json`）。工具用檔名當草稿名，同名草稿會並排 → 使用者極易點到舊的（「改了沒效」十之八九是這個）。

## 步驟

### Step 0 — 抓規格書
不需登入。`INFO` 與 `多國語系表` 內容相同，任一皆可：
```bash
curl -sL -o info.csv "https://docs.google.com/spreadsheets/d/<SHEET_ID>/export?format=csv&gid=<GID>"
# 需要 圖騰設計／機率設計 時抓整本（可能上百 MB）
curl -sL -o spec.xlsx "https://docs.google.com/spreadsheets/d/<SHEET_ID>/export?format=xlsx"
```
列結構與其他分頁見 `GAMEINFO_PLAYBOOK.md` §2.2。

### Step 1 — 逆推 schema
先讀既有匯出包的 `tool-backup/spec.json` 當黃金樣本（磁碟位置見 playbook §2.3）。
欄位名有任何不確定 → 請使用者貼工具原始碼。

### Step 2 — 寫 config，產 spec
```bash
python spec_gen.py info.csv config.json out/spec_<Game>_v2.json
```
`config.json` 放「規格書 INFO 分頁沒有」的東西：符號表、賠付檔位、meta、logo、toggles、要 null 掉的 commonTexts。範例見 `example.config.json`。

### Step 3 — 驗
```bash
python validate.py out/spec_<Game>_v2.json
```
會做兩件事：**欄位名白名單**（抓 `attachPaytable` 這類拼錯）+ **模擬工具的匯出前檢查**。

### Step 4 — 交付
交檔案 + 一份清單：
- 規格書 subtitle ↔ 段落對照表（幾條、編號策略、有沒有接賠付表／條件顯示）
- 刪掉了什麼（`{TBD}` 規則、規格書沒有的 commonTexts）
- **還需要人工補**：遊戲代號、LOGO 檔名、符號圖檔
- **要問企劃**：規格書本身的缺口（缺 ID、重複段落…）

## 常見誤判（先看這裡再 debug）

| 使用者說 | 真正原因 |
|---|---|
| 「編號變成 1.1. 2.2.」 | 文字沒剝前綴，或使用者看的是「舊版面 + 新字典」的混合資料夾 |
| 「有的項目是空的，只有編號」 | 舊 `index.tsx` 渲染的 rule 數量 > 新字典的條數（例：舊版面 6 條、新規格書 3 條 → 空白的 `4. 5. 6.`） |
| 「賠付表沒出現」 | `appendPaytable` 拼錯，或沒有任何段落設它 |
| 「賠付表有表但沒數字」 | `devPreview.oddsInfo` 是空的，或 `oddsIndex` 對不到 key |
| 「改了沒效」 | 選到舊草稿（工具每次匯入都新建草稿） |

遇到「畫面不對」時**先確認使用者在看哪一份**（哪個草稿／哪個資料夾），再懷疑 spec 內容 —— 這一步能省下最多時間。

## 相關文件
- `RULES.md` — spec.json 完整 schema 與格式規範（本 skill 的規範層）
- `E:\Igaming\GAMEINFO_PLAYBOOK.md` — 知識庫：工具位置、兩代產生器差異、陷阱清單、SOP
- `E:\Igaming\SLOT_PLAYBOOK.md` — slot 客端逆向總則（姊妹線，不同事情）
