# 踩雷紀錄（實測得來，每條都花過時間）

## 預覽與擷取

| 症狀 | 原因 | 解法 |
|---|---|---|
| 預覽停在 InitScene，console 有 `DownloadRemotePlugin error, game name is null` | 預覽網址沒帶遊戲名 | 開 `http://localhost:7456/?game=<專案名>`（例：`?game=Mayari2000`） |
| 瀏覽器面板隱藏時，場景一直載不完、`cc.director.getTotalFrames()` 幾乎不動 | 隱藏分頁的 rAF 不觸發、setTimeout 被降速 | navigate 後**立刻**執行 `scripts/preview-raf-patch.js`；引擎啟動後才換無效 |
| 改完 TS、refresh 後，聯絡表和上一版一模一樣 | 預覽頁還在跑舊的編譯結果；編輯器重新編譯完會**晚幾秒**才自動重整頁面 | 等一下再 navigate；擷取前用 `fxClass("GXXXX_CodeFx").prototype.方法.toString().includes("新數字")` 確認是新版 |
| 自動重整後遊戲又不動了 | 重整會丟掉 rAF 修補 | 重新 navigate＋立刻執行修補 |
| `addComponent: Type must be non-nil` | 預覽頁全域 `cc` 沒有 `UITransform` 等類別 | `fxClass("cc.UITransform")`（＝`cc.js.getClassByName`） |
| 聯絡表只拍到 Loading 頁 | Loading 頁蓋在盤面上面 | `fxHideLoading()` |
| `cc.director.getScene()` 一直是 null | 預覽工具列按了 Pause | `cc.game.resume()` |
| 拖尾／跟隨的位置函式不動 | 拿元件的累計時間 `time` 當 0 起算（`clear()` 不會歸零它） | 觸發時記下 `t0 = fx.time`，用 `fx.time - t0` |
| javascript 工具逾時（約 45 秒） | 一次等太久（等場景載入） | 用 `fxWait(test, 40000)` 分次呼叫 |

## 視覺

| 症狀 | 原因 | 解法 |
|---|---|---|
| 收尾一團灰灰髒髒蓋在數字上 | 灰色煙（一般混合）壓在得分上 | 煙換暖淺色、alpha ≤ 0.25，或大獎類不加煙 |
| 中心上方一小撮光點，像雜點 | 餘燼出生半徑太小 | 半徑拉到 15～110 像素（隨 power），數量少一點、尺寸大一點 |
| 蓄力看不出來 | 收束線 1.5～3 像素在 720 寬盤面太細 | 3～5 像素、20 條、中心光線性漸亮（不是平方） |
| 小閃光幾乎看不到 | 星芒 30 像素太小 | 720 寬盤面至少 60 像素 |
| 加色光在亮背景上不明顯 | 加色疊在亮色上本來就加不了多少 | 背後墊一層低 alpha 的暗色（color 層），或改用飽和一點的中間色階 |

## 效能

| 症狀 | 原因 | 解法 |
|---|---|---|
| 平均幀時間不高，但偶爾頓 10～160 ms | 記憶體回收：每幀 `Graphics.clear()` 重畫、每幀 new 物件 | 改成重複使用的 Sprite（範本做法）；`fx-check.mjs` 會標出來 |
| `copyExternalImageToTexture` 錯誤 | 程式產生的 SpriteFrame 進了動態合圖 | `spriteFrame.packable = false` |
| 加色 sprite 很多時 draw call 暴增 | 每顆用不同貼圖或不同材質，無法合批 | 所有程式貼圖放同一張圖（範本的 atlas）、共用同一個加色材質 |
| 演出中第一次觸發時頓一下 | 第一次用到才建 sprite 節點 | `prewarm` 設成常態用量 |
| 調了 `@property` 預設值沒效果 | 場景／prefab 已序列化舊值，場景值蓋過程式預設值 | 改場景值，或檢查 .scene／.prefab 裡有沒有存該欄位 |
