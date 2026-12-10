---
name: replace-atlas-sprites
description: 用某個 Atlas/圖片資料夾裡的新圖，替換 Cocos prefab 或 scene 中「同名」舊圖的 SpriteFrame 引用。會處理 cc.Sprite 的 _spriteFrame，以及 script 元件上任何 SpriteFrame property（如 clickedSpriteFrame、originalSprietFrame）。並自動辨別「巢狀 prefab 實例」而改用 override 方式，否則直接替換。當使用者要「用某資料夾的圖替換 prefab 裡同名的圖」時使用。
---

# 替換 Atlas 同名圖片（Cocos）

## 這個 skill 解決什麼

Cocos 的 prefab / scene 用 **UUID** 引用 SpriteFrame（格式 `<baseUUID>@<subMetaId>`，
`@6c48a`=texture、`@f9941`=spriteFrame），但 Atlas 資料夾是用**檔名**在對應。
「用新圖替換同名舊圖」= 找到專案內同名舊圖的 base UUID，換成新圖 base UUID
（`@subId` 後綴保留，因為新舊圖的 subMeta id 通常一致）。

## ⚠️ 最關鍵：先分辨資產結構（決定用哪種做法）

一份 `.prefab`/`.scene` 有兩種可能，處理方式完全不同：

- **A. 自己擁有節點**（檔案裡**沒有** `cc.PrefabInstance`）：
  直接把展開資料裡的 base UUID 換掉就生效。

- **B. 巢狀 prefab 實例**（檔案裡**有** `cc.PrefabInstance`，節點其實來自另一個「來源 prefab」）：
  **直接改展開值無效！** Cocos 存檔時會依「來源 prefab + override」重新序列化，把你改的展開值還原。
  必須在該 `cc.PrefabInstance` 的 `propertyOverrides` 裡新增
  `CCPropertyOverrideInfo` + `cc.TargetInfo`（`localID` = 目標 component 的 `CompPrefabInfo.fileId`），
  才會真正覆蓋來源 prefab 的圖。

腳本會自動偵測：**只要檔案含 `cc.PrefabInstance` 就走 override，否則走直接替換。**
（本專案的 `assets/Bundle/GameDownBar/Prefab/SlotUI.prefab` 就是 B：它是
`assets/SlotCommon/Components/SlotDownBar/Prefab/SlotUI.prefab` 的實例。改共用來源會影響所有遊戲，
所以要用 override 在各遊戲的 Bundle 實例上客製化。）

判斷「還是舊圖」的自我檢查：在 Cocos 點該節點的 Sprite 元件，看 SpriteFrame 欄位的來源資料夾——
若還指向舊圖資料夾（例：`SlotCommon/.../Texture`）而非新圖資料夾（例：`Bundle/.../Atlas`），
就代表它是 B 型、需要 override。

## 操作步驟

1. **先關閉 Cocos Editor**（或至少關掉該 prefab 分頁）。編輯器開著時存檔會覆蓋腳本改動。

2. **先乾跑**（不寫入）：
   ```bash
   python .claude/skills/replace-atlas-sprites/scripts/replace_atlas_sprites.py \
     --atlas   assets/Bundle/GameDownBar/Atlas \
     --targets assets/Bundle/GameDownBar/Prefab/SlotUI.prefab
   ```

3. **檢查輸出**：
   - `[override] 圖名 prop -> 新UUID`：巢狀實例，會新增 override（含 script property）。
   - `[直接替換] 圖名 舊->新 (N 處)`：非實例，直接換展開值。
   - `[contentSize] 節點 RAW -> WxH`：換圖後同步的節點尺寸（見下節，**必要動作不是額外功能**）。
   - `[contentSize] 節點 CUSTOM→raw -> WxH`：該節點掛的是 CUSTOM，但原尺寸剛好等於舊圖原始尺寸，
     判定為「其實該跟著圖」而一併更新。要完全不碰 CUSTOM 加 `--strict-custom`。
   - `[contentSize 略過] 節點 原因`：TRIMMED 但新圖還沒匯入、或同節點沒有 UITransform，要人工處理。
   - `[注意] 節點 展開值 sizeMode=… 與來源 … 不符`：展開值被前一台機的編輯器汙染過，
     腳本依**來源**處理。看到這條表示該 prefab／樣板帶著殘留，值得回頭把來源修乾淨。
   - `[跳過] …找不到同名舊圖`：新圖沒有對應舊圖被引用，正常（可能全新資產），回報即可。
   - `[警告] subMeta id 不一致`：需人工確認。

4. **實際執行**：指令尾端加 `--apply`。腳本會驗證 JSON 合法性。

5. **重開 Cocos Editor 並重新載入 prefab**（開發者 → 重新載入編輯器，或對資料夾 Refresh），確認畫面。

6. **回報**：列出實際新增/替換數與被跳過的圖，提醒使用者到編輯器確認。

## 換圖後必須同步 contentSize（腳本已內建，預設開啟）

新舊圖尺寸不同時，**只換 SpriteFrame 是不夠的**，而且症狀很容易被誤判：

- **執行期**：`cc.Sprite._spriteFrame` 是 `@serializable` 欄位，反序列化**不走 setter**，
  所以 `_applySpriteFrame` → `_applySpriteSize` 從來沒被呼叫過
  （`engine/cocos/2d/components/sprite.ts`：setter 在 215、`_applySpriteSize` 在 629/715）。
  而 `_resized()` 開頭就 `if (!EDITOR) return`（同檔 646）。
  → **build 後 `sizeMode` 完全不生效，contentSize 停在舊圖尺寸，新圖被縮著畫。**
- **編輯器**：`__preload()` 會呼叫 `_resized()`（同檔 485），一發現 contentSize 與期望不符，
  就把 `_sizeMode` 改成 `CUSTOM`。節點一 active 就發生，不慎存檔就固化成殘留。

原本沒問題是因為來源 prefab 的 contentSize 本來就等於舊圖尺寸；換圖破壞了這個不變式。
腳本因此在換完圖後依**來源 prefab** 的 `sizeMode` 補上 contentSize：

| sizeMode | 取值來源 | 說明 |
|---|---|---|
| `RAW` | 新圖 `.meta` subMeta `f9941` 的 `rawWidth`/`rawHeight` | 即 `spriteFrame.originalSize`，不受 trim / atlas 打包影響 |
| `TRIMMED` | 同處的 `width`/`height` | 即 `spriteFrame.rect`。`.meta` 若 `imported:false` 則 trim 不可信 → 略過並警告，請先讓 Cocos 匯入一次再跑 |
| `CUSTOM` 且 CS == 舊圖 `rawSize` | 新圖 `rawWidth`/`rawHeight` | **其實該是 RAW**，只是 sizeMode 沒設對，報告標 `CUSTOM→raw` |
| `CUSTOM` 且 CS == 舊圖 trim rect | 新圖 `width`/`height` | **其實該是 TRIMMED**，報告標 `CUSTOM→trim` |
| `CUSTOM`（CS 與圖尺寸無關） | **不動** | 真正刻意設計的尺寸，動了就破壞設計 |

巢狀實例走 `_contentSize` override，非實例直接改該節點的 `cc.UITransform`。

### 為什麼 CUSTOM 也要處理

SlotCommon 有些節點被設成 `CUSTOM`，但 contentSize **剛好等於舊圖的原始尺寸**——那表示
它的意圖本來就是「跟著圖走」，只是 sizeMode 沒設對。共用模組不方便改，所以在這裡補救。
本專案下 bar 就有 3 個（`Buttons/Auto`、`Buttons/Bet`、`Buttons/Setting`，contentSize 都是
76×76 = 舊圖 76×76，而同組同尺寸的 `SpeedA`／`MoreGame`／`SetButton_infor` 全是 RAW）。

判定條件很嚴格（**剛好相等**才算），真正刻意的 CUSTOM 尺寸不會恰好等於圖的原始尺寸，
所以誤判機率低。舊圖 `raw == trim` 時無從區分兩種意圖，取 `raw`（按鈕類的慣例）。
改 CUSTOM 的 contentSize 沒有副作用：`_resized()` 在 CUSTOM 分支的 `expected` 就等於
`actualSize`，永遠相等，不會像 RAW/TRIMMED 那樣觸發 sizeMode 變動。

要完全不碰 CUSTOM 就加 `--strict-custom`。

⚠️ **`sizeMode` 一律以來源 prefab 為準，不看本檔展開值。** 展開值只是快取（Cocos 依
「來源 + override」還原），而且正是上面那個 bug 最容易汙染的地方——前一台機的編輯器把
`RAW` 改成 `CUSTOM` 存檔後，該節點就會被誤判成「刻意的尺寸」而跳過。只有 `_sizeMode`
**override** 才算刻意指定。不一致時腳本會印 `[注意]`。

真的只想換圖不動尺寸時加 `--no-content-size`。

## 注意事項

- 腳本**冪等**：已 override 過的引用會自動跳過，可重複執行；contentSize 也一樣（值已正確就不動）。
- override 是 append 到陣列末端、不動既有 `__id__`，比在編輯器裡逐一手動改乾淨。
- 只改引用，不動圖片檔本身，也不需改 `.meta`。
- 若某顆按鈕重載後仍是舊圖：確認它的圖是不是由**執行期程式碼**動態指定（那就不在 prefab 靜態引用內，需改程式）。
- Windows 上用 `python`。輸出中文在 PowerShell 可能顯示亂碼，但寫入檔案是 UTF-8，不影響結果。
- 保險起見執行前可先 `git diff` / 備份目標檔。
