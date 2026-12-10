---
name: set-texture-compress
description: 設定或修正 Cocos 專案裡圖片的紋理壓縮設定（compressSettings）。自動分辨 AutoAtlas(.pac)、Spine 圖、jpg 大圖、fnt 點陣字型用圖四種目標，套用專案 Compress Preset；被 AutoAtlas 合走的散圖不個別設定，只檢查 Type 是否為 sprite-frame。也會把對應不到本專案 preset 的孤兒 presetId 修正掉。當使用者要「設定/修正圖片壓縮設定」「檢查壓縮 preset」「圖沒有套到壓縮」時使用。
---

# 設定 / 修正圖片壓縮設定（Cocos）

## 這個 skill 解決什麼

Cocos 的紋理壓縮設定存在每張圖的 `.meta` 裡：

```json
"userData": {
  "type": "sprite-frame",
  "compressSettings": {
    "useCompressTexture": true,                 // 「壓縮紋理」勾選框
    "presetId": "20/gqFJntKAqi4xGHi/J7H"        // 套用哪個 preset
  }
}
```

有效的 preset 定義在 `settings/v2/packages/builder.json` 的
`textureCompressConfig.userPreset`。**圖從別的專案搬過來時，`presetId` 會指向本專案不存在的
preset（孤兒 ID）——Cocos UI 上看起來有勾壓縮，實際上建置時不會生效。** 這個 skill 就是
批次找出這種圖並修正。

## ⚠️ 執行前必做

**先關閉 Cocos Editor**（或至少確定沒有正在匯入）。編輯器開著時可能覆蓋腳本改動。
改完後再開啟 Cocos，讓它重新匯入這些資產。

## 互動流程

### 1. 問使用者目標路徑

**一定要問**，不要自己假設。只處理這個路徑底下的圖。
（可以是資料夾或單一檔案，可給多個。）

### 2. 確認 Preset

先列出專案的 preset：

```bash
python .claude/skills/set-texture-compress/scripts/set_texture_compress.py --list-presets
```

腳本預設會挑**名稱以 `rd4` 開頭**的 preset（如 `rd4 config`、`rd4 setting`）。
**要跟使用者確認這是不是他要的**：

- 是 → 直接進下一步
- 不是 → 把 `--list-presets` 的清單給使用者選，選好後用 `--preset-id <id>` 指定

### 3. 乾跑，看報告

**預設就是乾跑，不會寫檔。** 先跑一次給使用者看：

```bash
python .claude/skills/set-texture-compress/scripts/set_texture_compress.py --path <目標路徑>
```

### 4. 確認後才寫入

使用者看過報告同意，才加 `--apply`：

```bash
python .claude/skills/set-texture-compress/scripts/set_texture_compress.py --path <目標路徑> --apply
```

寫完建議用 `git diff` 給使用者看實際改了什麼（腳本會保留原本的縮排與 CRLF 換行，
diff 只會出現真正改動的那幾行）。

### 5. 提醒使用者回 Cocos 重新匯入

## 四種處理目標（腳本自動分類）

| 分類 | 怎麼找到 | 處理方式 |
|---|---|---|
| **AutoAtlas** | `*.pac` | 設它自己的 compressSettings（合圖後的大圖才是實際被壓的對象） |
| **Spine** | 解析 `*.atlas` / `*.atlas.txt` 內容取出真正引用的圖 | 檢查 type + 設壓縮 |
| **JPG** | `*.jpg` / `*.jpeg` | 檢查 type + 設壓縮 |
| **Fnt** | 解析 `*.fnt` 的 `file="xxx.png"` | 檢查 type + 設壓縮 |
| **被 Atlas 合走** | 落在某個 `.pac` 所在目錄或其子目錄的散圖 | **不設壓縮**，只檢查 type 是否 sprite-frame |
| **未分類** | 以上皆非、也不在 atlas 範圍 | **完全不碰**，只列出來讓使用者知道 |

幾個實作上的關鍵（別自己改回「靠檔名比對」）：

- **Spine 的 atlas 檔在本專案有兩種副檔名**：`.atlas` 和 `.atlas.txt`，兩種都要抓。
- **fnt 的圖不是同名**：`RewardFont.fnt` 對到的是 `RewardFont_0.png`，一定要解析 `file=`。
- **fnt 有兩種格式**：文字版 `page id=0 file="x.png"` 與 XML 版 `<page id="0" file="x.png"/>`，
  腳本兩種都吃。
- **一張 png 被多個 skel 共用**時只會處理一次。
- **spine / fnt / jpg 就算落在某個 AutoAtlas 資料夾底下，仍會個別設壓縮**（它們實際不會被合圖），
  報告會標 `⚠ 位於 AutoAtlas 範圍內`。

## 壓縮設定的三種情況

| 現況 | 動作 |
|---|---|
| 沒有 `compressSettings` | 新增，`useCompressTexture: true` + 目標 presetId |
| 有，但 presetId 在 builder.json 查無 | **只改 presetId**，其他不動 |
| 有，且 presetId 有效 | **不動**（即使不是目標 preset，也尊重原設定） |

**`useCompressTexture: false` 不會被自動改成 true**，只會在報告裡提醒
「壓縮勾選是關的，presetId 設了也不會生效」。因為關閉通常是刻意的（例如字型 atlas 壓了會糊）。
使用者明確要求時才加 `--force-enable`。

## 參數

| 參數 | 說明 |
|---|---|
| `--path <路徑...>` | 目標路徑，資料夾或單檔，可多個（必填） |
| `--apply` | 實際寫入。**不加就是乾跑** |
| `--list-presets` | 只列出專案所有 preset |
| `--preset-id <id>` | 指定目標 preset（不給就自動找 `rd4` 開頭的） |
| `--preset-prefix <字串>` | 改變自動挑選的名稱前綴，預設 `rd4` |
| `--fix-type` | 把 type 不是 sprite-frame 的目標圖改掉 |
| `--force-enable` | 把 `useCompressTexture: false` 強制改成 true |
| `--project-root <路徑>` | 手動指定專案根（預設從 `--path` 往上找 builder.json） |

### 關於 `--fix-type`

預設**只報告不修改**。因為改了 type 之後 Cocos 要重新匯入才會產生對應的 subMeta，
既有的 SpriteFrame 引用可能失效。看到報告有 `type 是 "texture" 不是 sprite-frame` 時，
**先問使用者要不要修**，同意才加 `--fix-type`。

## 判讀報告

- `新增壓縮設定` — 這張圖原本完全沒設定
- `presetId 對應不到 → 已改為目標 preset` — 孤兒 ID，這是最常見的修正
- `壓縮設定正常 (rd4 config)` — 沒動它
- `type 是 "xxx" 不是 sprite-frame` — 需要使用者決定是否 `--fix-type`
- `沒有 .meta（Cocos 未 import）` — 這張圖 Cocos 還沒匯入過，要先開編輯器匯入
- `!` 開頭 — 警告，不影響執行但要讓使用者看到
