---
name: slot-code-fx
description: "[client] 用「草稿 → 出聯絡表 → 看 → 修最糟的一點」的迴圈，為 Cocos Creator 3.8 老虎機專案（Slot_Client_*）做程式特效（火花、光暈、衝擊波、星芒、餘燼、煙、蓄力收束、拖尾、撞擊停格與被打中物件的反應）：先找現成特效改參數，再用範本 CodeFx（兩層 sprite 池：一般混合＋加色光、固定步長、有種子亂數、特效時間軸、freeze／shake／punch）寫新特效，在預覽頁用 fx-contact 逐格擷取聯絡表看圖判斷，用 fx-check 靜態檢查掉幀與記憶體回收風險；像素風需求可用 pixelfx 函式庫（244 個像素特效）匯出精靈表轉成 Cocos plist 圖集。方法改寫自 patch-gg/pixelfx。當使用者提到「做特效」「程式特效」「加個爆開／閃光／火花／衝擊波／光暈／拖尾」「特效不夠力／太飄／太糊／太髒」「特效要有打擊感／停格／震動」「看一下特效長怎樣」「特效卡／掉幀」「pixelfx」「像素特效」「精靈表／sprite sheet 匯進 Cocos」時使用。適用於所有 Slot_Client_* 專案；遊戲編號、節點路徑、預覽網址於執行時從專案推導。"
---

# 程式特效（slot-code-fx，Client）

方法來源：[pixelfx](https://github.com/patch-gg/pixelfx)（MIT）與 Hugo Duprez 的
[How to make (good) pixel art effects with Claude](https://www.spritefusion.com/blog/how-to-make-good-pixel-art-effects-with-claude)：
**程式是黏土、相信眼睛、餵參考。** 一次寫好的特效都普通；寫草稿、出圖、看、修，才會好。

`<skill>` ＝本 skill 資料夾；`GXXXX` ＝遊戲編號（看專案 `assets/Game/Script/` 底下腳本的前綴，例如 `G1111_GameManager.ts` → `G1111`）。
給人看的說明（安裝、快速上手、範例圖）在 `<skill>/指導書.md`。

| 檔案 | 用途 |
|---|---|
| `templates/CodeFx.template.ts` | Cocos 程式特效範本：`G0000_CodeFx` 元件（粒子 7 種、兩層 sprite 池、時間軸、停格／震動／彈跳、現成 `burst`／`twinkle`／`trail`） |
| `scripts/preview-raf-patch.js` | 預覽頁 rAF 修補：面板隱藏時場景也能載入（navigate 後立刻執行） |
| `scripts/fx-contact.js` | 預覽頁擷取聯絡表：暫停遊戲迴圈、自己逐格推進、裁切拼成 PNG，回報 tick 毫秒、粒子數、是否清空；附 `fxClass`、`fxHideLoading`、`fxWait` |
| `scripts/fx-sink.mjs` | 本機小伺服器：存聯絡表 PNG（預設系統暫存資料夾）、提供 fx-contact.js 一行載入 |
| `scripts/fx-check.mjs` | 靜態檢查：Math.random、每幀建節點／instantiate／Graphics 重畫／new 向量、沒 `packable=false`、用 setTimeout 編排… |
| `scripts/pixelfx-sheet-to-plist.mjs` | pixelfx 精靈表（Aseprite JSON）→ Cocos plist 圖集，印出 fps、錨點、播放程式片段 |
| `references/quality-bar.md` | **品質標準十條、slot 版「打擊感」對照、症狀 → 修法表、效能預算**（判斷時一定要看） |
| `references/pitfalls.md` | **踩雷紀錄**（預覽跑舊版、rAF、Loading 蓋住、cc 全域缺類別、場景值蓋程式值…），卡住先查 |

**看圖**：步驟 4 需要能讀圖片的 AI（例如 Claude Code 的 Read 可直接看 PNG）。不能看圖的 AI：照樣出聯絡表，把 PNG 路徑交給使用者看，請使用者描述最糟的一點。

## 步驟 0：先找現成的，不要先寫新的

多數需求是「現成特效換參數」。依序找：

1. **專案裡的程式特效**：`grep -rn "class G[0-9]*_.*F[Xx]\b" assets/Game/Script`。
   參考實作：Mayari2000 `assets/Game/Script/Feature/G1111_FeatureFx.ts` 的 `G1111_SparkFX`（`impact`／`clash`／`tick`／`grind`，色盤 forge／gold／moon／ice）、`G1111_BallFocusFX`、`G1111_ExNudgeArcFX`、`G1111_JpBurstFX`、`G1111_JpCoinFX`。
2. **美術給的 spine 特效**：有就用 spine（要「從 A 飛到 B」→ `spine-bone-flight` skill）。
3. **像素風**：pixelfx 函式庫（步驟 6）。

| 需求 | 用什麼 |
|---|---|
| 美術已有、造型固定、要精緻手繪感 | spine／序列圖 |
| 數量、方向、位置、強度每次不同（撞點、輪數、倍數大小） | **程式特效**（本 skill） |
| 要跟著移動物件、要停格、要和數字飛行同步 | **程式特效** |
| 像素風小遊戲、或要現成大量特效素材 | pixelfx 精靈表 |
| 單純持續的背景粒子（漂浮光點） | `ParticleSystem2D` 也可以，但不可重現、不吃停格 |

## 步驟 1：一句話說清楚（含美術方向）

寫下「它是什麼、怎麼動、色盤、節奏、打到誰」，給使用者確認後再動手。例：

> 乘倍球砸進牌匾：先 0.25 秒光線往撞點收、撞的那 2 幀全白並停格 0.1 秒、金色火花往兩側噴、衝擊波環、牌匾震一下彈一下、星芒閃 0.6 秒、餘燼往上飄 1.5 秒消失。

方向還不確定時，做 **2～3 個真的不一樣的版本**（不同編排，不只是不同顏色），出聯絡表並排給使用者挑。

## 步驟 2：找參考

- 專案現有特效（步驟 0）：借它的編排與數字。
- pixelfx 原始碼（`git clone https://github.com/patch-gg/pixelfx`，`node tools/list.mjs <關鍵字>` 搜尋，看 `src/fx/<分類>/<名稱>.js`）：技法可以借（`src/core/sim.js` 的火花、煙、碎片），但它 y 向下、單位是像素、畫面很小，搬到 Cocos 要翻 y、尺寸放大。
- [Sprite Fusion 的特效](https://www.spritefusion.com/pixel-art-vfx)：品質標準。
- 使用者給的參考影片：用 `rhythm-compare` skill 抽格對節奏。

## 步驟 3：寫草稿（用範本）

1. 複製 `<skill>/templates/CodeFx.template.ts` → `assets/Game/Script/Fx/GXXXX_CodeFx.ts`，檔內 `G0000` 全換成遊戲編號（類別名、`@ccclass`、`ensure` 預設名）。已有同名檔就不要覆蓋，先讀它。
2. 取用：`const fx = GXXXX_CodeFx.ensure(parentNode, "GXXXX_CodeFx")`（放在要蓋住的東西的父節點上，會自動移到最上層）。
3. 先試現成的：`fx.burst(target, { power, palette, charge, freeze, target, smoke })`、`fx.twinkle(pos)`、`const s = fx.trail(() => ball.worldPosition); … s.stop()`。位置可給節點、世界座標或每幀回傳世界座標的函式。
4. 新特效：在元件裡加一個方法，照 `burst` 的五段式寫，用 `spawn(FxKind.X, …)` 產生粒子、`at(t, fn)` 排時間。

**合約（範本已做好，新寫的東西也要守）：**

- **兩層**：`color`（一般混合：煙、實體）與 `light`（加色：光暈、火花、星芒）。亮靠 light 層。
- **固定步長 1/120 秒**：30 fps 手機與 60 fps 桌機看起來一樣。
- **可重現**：只用 `FxRng`（有種子），不准 `Math.random`；同種子同畫面才能比對與重現問題。
- **特效時間**：編排用 `at(t, fn)`，不用 `setTimeout`／`scheduleOnce`，才吃得到 `timeScale` 與 `freeze`。
- **清空**：一次性特效在 duration 內結束，`alive()` 變 false、sprite 全隱藏；`onDisable` 會 `clear()`；`await fx.whenIdle()` 等演完。
- **不每幀配置**：sprite 池（開場 `prewarm`）、粒子物件池、程式貼圖全在同一張圖（`packable = false`）、light 層共用一個加色材質（才能合批）。專案有數字飛行池子（例：Mayari2000 `G1111_NumberFlyPool`）就借，不要 instantiate。
- **色盤**：亮→暗（第 0 階最亮），粒子生命中往暗端走；`fitPalette(名稱或 hex 陣列, n)`，內建 gold／fire／moon／ice／jade／ruby／smoke。
- **打擊感**：撞擊時 `freeze(0.03～0.2)`＋`shake(目標)`＋`punch(目標)`，時間對齊撞擊常數或 spine Hit 事件。
- `@property` 的數值（scale、glow…）若場景已存，**場景值會蓋過程式預設值**；調數值先查場景／prefab。
- 共用模組（`SlotModule`、`SlotCommon`、`0_Common`、`Common`、`CommonModule`）只讀不改，特效寫在遊戲層。

## 步驟 4：看、判斷、修（核心迴圈，至少三輪）

### 4-1 開預覽並載入工具

1. 啟動存檔伺服器（背景執行）：`node <skill>/scripts/fx-sink.mjs [輸出資料夾]`（預設系統暫存資料夾的 `fx-records`；**不要**放在專案 `assets` 底下）。
2. 開預覽 `http://localhost:7456/?game=<專案名>`（編輯器要開著、預覽伺服器在跑；連接埠以編輯器為準）。**navigate 後立刻**執行 `<skill>/scripts/preview-raf-patch.js` 的內容。
3. 載入工具：`eval(await (await fetch("http://127.0.0.1:47123/fx-contact.js")).text())`。
4. 等場景：`await fxWait(() => cc.director.getScene()?.name === "<場景名>" && fxClass("GXXXX_CodeFx"))`；`fxHideLoading()` 關掉蓋住盤面的 Loading。

### 4-2 出聯絡表

```js
const fx = fxClass("GXXXX_CodeFx").ensure(cc.find("Canvas/…"), "GXXXX_CodeFx");
fx.clear();
await fxContact({
  name: "slam-v1", node: targetNode, size: [520, 520],       // 擷取中心與範圍（設計像素）
  duration: 2.6, fps: 30, frames: 18, zoom: 0.6,             // 取樣
  play: () => fx.burst(targetNode, { power: 1, target: targetNode }),
  probe: () => fx.particles.length, idle: () => !fx.alive(), show: false,
});
```

回傳的 `saved` 是 PNG 路徑 → **打開看圖**。表頭有 tick 平均／最大毫秒、probe 最大值，第二行是「結束已清空」或警告。

- **取樣模式**（`frames`）：看整體構圖、每段有沒有出來、收尾有沒有清空。
- **逐格模式**（`every: 2.5` ＝ 30 fps 下取 12 fps 連續格）：看動態、停格、震動、蓄力讀不讀得出來。動態問題只在連續格看得到。
- 擷取時遊戲迴圈暫停、每步一樣長，結果可重現；結束後自動恢復。
- 沒有測試舞台時，可在 `Canvas` 下建一個 Label 當目標（`fxClass("cc.Label")`），測完刪掉。
- 改完 TS：cocos MCP `project_refresh_assets` 該資料夾 → 等編輯器重整預覽 → 重做 4-1 第 2～4 步 → **確認跑的是新版**（`pitfalls.md` 第一段）。

### 4-3 判斷與修

像挑剔的特效師一樣看，**一次只修最糟的那一點**，再出一張。對照 `references/quality-bar.md` 的十條標準與症狀表。至少三輪；全場最大的一下要更多輪。
有參考影片時，把參考抽格與自己的聯絡表並排比：參考在同樣大小下有更多細節、光、生命感，就還沒做完。
使用者在場時，把聯絡表（或最好的 2～3 版）給他看再繼續。

## 步驟 5：檢查

```bash
node <skill>/scripts/fx-check.mjs <特效 .ts 檔或資料夾>
```

- **[錯誤]** 一定要修；**[警告]** 逐條確認是不是刻意的（例：流程控制器用 scheduleOnce 等待可以）。
- 搭配 fx-contact 的數字：tick 最大毫秒、probe 最大值、「結束已清空」。
- 上線前在實際流程跑一次（不是只在空場景）：特效和 spine、數字飛行、跑分同時出現時才看得到真正的負擔。

## 步驟 6：像素風／現成素材路線（pixelfx 精靈表）

1. `git clone https://github.com/patch-gg/pixelfx`（Node 18+，不用安裝），`node tools/list.mjs coin` 找、`node tools/render.mjs pickups/coin-spin` 出聯絡表看（`records/<id>/contact.png`）。
2. 換色不用改程式：`--opts '{"palette":["#102","#215","#43a","#8cf","#fff"]}'`（暗→亮）；`seed`、`flip`、`angle`、各特效的 `meta.options` 也可調。
3. 匯出：`node tools/render.mjs pickups/coin-spin --sheet` → `records/pickups/coin-spin/coin-spin.png`＋`.json`。
4. 轉 Cocos：`node <skill>/scripts/pixelfx-sheet-to-plist.mjs records/pickups/coin-spin/coin-spin.json <專案>/assets/Game/Texture/Fx`
   → 產生 `pickups_coin-spin.plist`＋`.png`，並印出 fps、錨點與 `AnimationClip.createWithSpriteFrames` 播放片段。
5. 匯入後：貼圖過濾改 **nearest**、壓縮選無損；Sprite 的 anchor 設成腳本印出的值；用印出的 fps 播放。
6. pixelfx 的光烘在圖裡（暗背景效果最好）；亮背景上可把 Sprite 換成加色材質，或重新換色輸出。
7. pixelfx 是 MIT 授權，可商用；不要拿它重現特定遊戲的造型。

## 交付前自檢

- [ ] 一句話描述與使用者確認過，聯絡表至少三輪，最後一張給使用者看過
- [ ] 符合 `quality-bar.md` 十條；被打中的東西有反應（停格／震動／彈跳）
- [ ] fx-contact：結束已清空、tick 平均與最大毫秒在預算內
- [ ] fx-check：0 錯誤，警告都確認過
- [ ] 可調參數（power、palette、scale、glow）有預設值；場景有存值時已同步
- [ ] 測試用的節點、暫時檔案都清掉；聯絡表 PNG 沒有留在專案 `assets` 裡
