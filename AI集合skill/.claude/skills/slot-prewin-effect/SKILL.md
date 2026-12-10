---
name: slot-prewin-effect
description: 老虎機「聽牌（Prewin／Near Win）」演出的製作與調整 — 聽牌轉輪由快變慢的變速曲線、聽牌期間整個場景縮小／拉近再彈回、每輪聽牌特效（spine）與音效、聽牌時 Scatter Loop。當使用者提到「聽牌」「prewin」「near win」「轉輪變慢／由快變慢／減速停輪」「聽牌時畫面縮小／拉近／震動」「聽牌特效沒出來」「一般轉速／轉輪速度調整」「聽牌時間太短／太長」時一定要使用，即使只是要改一個速度數字或秒數也要先讀 —— 這裡記錄了改了卻沒生效的多個陷阱。適用於所有使用本套 SlotModule 底層的 Slot_Client_* 專案；遊戲 ID、類別名、節點與數值於執行時從專案推導。
---

# 聽牌（Prewin）演出

聽牌演出由五層組成（第 ⑤ 層另有專屬 skill），彼此獨立，使用者的一句話常同時牽涉好幾層：

| 層 | 誰負責 | 本 skill 位置 |
|----|--------|--------------|
| ① 轉輪變速（由快變慢） | 遊戲層 `GXXXX_WheelBlockController` 覆寫 `fixedUpdate` | 步驟 3 |
| ② 場景縮放（縮小／拉近→彈回） | `GXXXX_GameManager` 的 tween + Controller 的 `showPrewin`/`hidePrewin` | 步驟 4 |
| ③ 每輪聽牌特效＋音效 | `PrewinController`（共用）→ 遊戲層子類別補播 spine | 步驟 5 |
| ④ 聽牌時已停輪上的 Scatter Loop | Controller 的 `showPrewin`/`hidePrewin` | 先讀 `llm-wiki/llmwiki/07_rules/rule__scatter_layers_and_owners.md` |
| ⑤ 聽牌輪以外壓暗＋黑張底 | Controller 的 `applyPrewinDim` + WheelMaskController 的 mask prefab | 改用 `slot-prewin-dim-mask` skill |

修正一律寫在遊戲層 `assets/Game/Script/GXXXX_*.ts`，共用模組（`SlotModule`、`SlotCommon`、`0_Common`、`Common`、`CommonModule`）只讀不改。

## 步驟 0：先看清楚現況（每次都做）

改任何東西之前，在專案根目錄跑：

```bash
node .claude/skills/slot-prewin-effect/scripts/inspect_wheel_setup.js --fields "prewin|shrink"
```

它會列出三件「看程式看不出來、但決定改了有沒有效」的事：

1. **轉輪節點實際掛的是哪支腳本。** 遊戲層常有 `GXXXX_Wheel extends Wheel`，但 prefab 上掛的可能還是底層 `Wheel`（WildFrontier 就是）——那時覆寫 `GXXXX_Wheel` 的任何方法都不會執行，使用者會回報「完全沒變」。只有出現在清單裡的類別才能當覆寫點。
2. **轉速設定的實際值**（prefab 預設 + 場景覆寫合併後）。Normal／Prewin／SpecialGame 三筆各自獨立，FG 用的是 SpecialGame 那筆。
3. **哪些自訂 `@property` 已被序列化進場景。** 已序列化的欄位，改程式預設值完全沒用，要改場景值（見步驟 6）。

另外讀 `references/base-prewin-flow.md`，裡面是底層聽牌流程的時間線與每個設定欄位的真實意義（例如 `breakSneakingTime` 實際是幀數、`addForce`/`initRotateSpeed` 底層根本沒用到）。

## 步驟 1：把需求講清楚（先補齊再動手）

聽牌需求的用語特別容易有多種解讀，下面每一項不同解讀會做出不同東西。能從程式確定的自己確定；不能的，挑最可能的做並**在回覆裡明講採用的解讀**，讓使用者一眼能糾正。

| 使用者說 | 可能的意思 | 這次最後確認的說法（WildFrontier） |
|---------|-----------|-------------------------------|
| 「聽牌由快變慢」 | ① 聽牌那段等速但比較慢（底層現況：一幀內直接切速）② 平滑減速 | 前 15% 維持一般轉速 → 後 85% smoothstep 煞到 6 → 換結果圖維持 6 |
| 「一般速度」 | ① MG Normal ② FG SpecialGame ③ 兩者 | 「全部改」= Normal + SpecialGame 兩筆；聽牌起始速度跟著走 |
| 「最後一輪聽牌」 | ① 第 N 輪（盤面最後一輪）② 這一手最後一個聽牌輪 | 縮小在「這一手第一次進聽牌」開始，復原在「最後一個聽牌輪停穩」 |
| 「縮小 5%」 | ① 原 scale × 0.95 ② 原 scale − 0.05 | 相對值 × ratio；原 scale 取場景上設定的值（可能不等比，如 0.93/0.95），不是 1 |
| 「聽牌結束後才回復」 | ① 輪停下那一刻 ② 回彈完 ③ 報獎後 | `hidePrewin` = 該聽牌輪 `stopped()` 之後（回彈完） |
| 「sinin 的感覺」「要有力道」 | 曲線名稱／手感 | 縮小 `sineIn`；復原 `quartIn`（前段幾乎不動、尾段猛彈）。若要「撞一下」再提 backOut／過衝方案 |
| 「好像沒變」 | ① 預覽沒重整 ② 數值差距肉眼看不出 ③ 場景沒存進檔 ④ 程式根本沒執行 | 依序排查，見步驟 7 |

使用者通常會連續好幾輪微調數字。所以：**所有數值都做成 `@property`，回覆一律用「階段 | 速度 | 時間」表格呈現**——使用者會直接複製表格改數字回傳，表格格式就是溝通介面。

## 步驟 2：決定時間軸（共用一個時間來源）

聽牌輪「多轉的時間」由 Prewin 設定的 `wheelStopGapTime` 決定（底層在 `doWheelsStop` 用它當該輪的停輪延遲）。變速曲線的總長直接讀這個值，不要另外寫死秒數，否則曲線跑完與實際停輪對不上。

一個聽牌輪從開始到停穩 ≈ `wheelStopGapTime` + 換結果圖時間（結果張數 × 圖距 ÷ 最低速度 ÷ 60）+ 回彈 `breakAndBoundTime`。最低速度調很低時，第二項會變成好幾秒，而且高的輪比矮的輪更久——數值要給使用者時把這筆帳算出來。

## 步驟 3：轉輪變速（由快變慢）

有兩種做法，先問使用者要哪一種：

- **A. 時間表驅動（照競品，WildFrontier 目前採用）**：每輪給「主減速起點／慢滑開始／收停開始」秒數和三段速度（H/s）。在 `showPrewin` 時算好每一步的位移，微調比例讓收停那一步剛好轉過換圖點，再反推 `stop()` 該在第幾步呼叫，所以不會有等速換圖的尾段。收停則接管轉輪實例的 `breakAndBound`，改播關鍵影格。完整說明見 `references/timeline-landing.md`。
- **B. 比例曲線（較簡單）**：沿用一般轉速，前段維持、後段用 smoothstep 煞到最低速度，之後等速換結果圖，收停沿用底層。以下說明的是 B。

做法：在遊戲層 `GXXXX_WheelBlockController` 覆寫 `fixedUpdate()`，**在 `super.fixedUpdate()` 之前**改聽牌輪的 `rotationSpeed`。底層 `update` 用 dt 累積、每 1/60 秒呼叫一次 `fixedUpdate`，所以「步數 = 時間」，曲線很穩定。

為什麼不覆寫 `Wheel.rotateMove`：轉輪上掛的未必是遊戲層子類別（步驟 0 第 1 點）；Controller 一定有掛（它就是掛在 WheelBlock 上的那個元件），覆寫它最可靠。

關鍵點（完整程式見 `references/reference-impl.md` 第 1 節）：

- 在 `showPrewin(wheelIndex)` 裡，**呼叫 super 之前**先記下 `wheelAry[i].rotationSpeed`（進聽牌前的速度），super 之後再建曲線。super 會用 `setRotateInfo(Prewin)` 把速度蓋成 Prewin 設定值。
- 曲線分兩段：起始 → 峰值（`prewinAccelRatio` 比例），峰值 → 最低速度。用 smoothstep（頭尾都緩）。不要用 quadOut：它會在前 0.3 秒就把速度降掉大半，看起來跟直接切速度一樣，使用者回報「沒有由快變慢的感覺」。
- 煞完後必須讓 `rotationSpeed` **停在最低速度**。換結果圖階段走的是底層 `rotationSpeed`，沒設的話會彈回 Prewin 設定的速度。
- `prewinStartSpeed` 和 `prewinPeakSpeed` 都支援 `<= 0` 代表「沿用」（起始沿用進聽牌前的速度、峰值等於起始）。這樣使用者改一般轉速時，聽牌會自動無縫銜接；寫死數字的話，一般轉速一改，聽牌就會先頓一下或先加速。
- **速度上限 = 圖距**：每幀最多只換一張圖。速度 ≥ 圖距會跳格，建議上限是圖距 × 0.9，超過就壓回並印 warn。turbo 在 Normal 模式會再乘上 `fastSpinSpeedMultiple`，要一起算進去。
- 輪的狀態變成 `Idle`/`Stop`/`BreakToBound` 時要清掉曲線。`BreakToBound` 之後的煞車和回彈由底層自帶速度處理，不吃 `rotationSpeed`。

## 步驟 4：場景縮放（聽牌期間縮小／拉近，結束彈回）

目標節點用遊戲進場拉近用的那個根節點，通常是 `GXXXX_GameManager.gameRoot`（Canvas/GameRoot）。先在場景確認它有接上。

完整程式見 `references/reference-impl.md` 第 2 節，重點：

- **基準 scale 在 `onLoad` 記下**（`_baseScale = gameRoot.scale.clone()`），不要在縮放當下讀 `root.scale`，因為那時可能還在進場動畫或上一次縮放的半路上。場景上的 scale 常常不是 1 也不等比。
- 拆成三個方法：`playPrewinShrink()`（縮到 base×ratio 後停住）、`restorePrewinShrink()`（從目前大小彈回 base）、`forceResetPrewinShrink()`（保險，直接 setScale 回 base 並印 error）。用 `_prewinShrinking` 旗標避免重複觸發。
- 觸發點都放在 Controller：
  - 開始：`showPrewin` 裡「這一手第一次進聽牌」那個分支。多輪聽牌時 `showPrewin` 會被呼叫多次，不能每次都重縮。
  - 復原：`hidePrewin` 裡「後面沒有其他聽牌輪」時（`hasPrewinAfter(wheelIndex)` 為 false）。`hidePrewin` 是每個聽牌輪停穩都會呼叫一次。
  - 保險：覆寫 `spinAll()`，起轉前呼叫 `forceResetPrewinShrink()`，避免哪天 `hidePrewin` 沒來，畫面一直停在縮小狀態。
- `Tween.stopAllByTarget(root)` 會一併砍掉進場拉近動畫。聽牌不可能發生在進場那一秒內，所以可以接受，但要知道有這個影響。

## 步驟 5：每輪聽牌特效＋音效（PrewinController）

共用 `SlotModule/Wheel/PrewinController` 只做兩件事：播 `prewinAudioKey` 音效，以及把 `prewinObjectAry[wheelIndex].active` 打開或關閉。常見問題：

1. **`wheelBlockController` 沒接，整個元件靜默失效。** 共用 `onLoad` 第一行就對它取值，null 會拋錯，後面的訂閱全都沒掛上。
2. **只開節點、不播動畫。** 聽牌特效的 spine 如果沒設 `defaultAnimation`，節點打開後也不會動。

遊戲層子類別的修法：`onLoad` 先補找 `WheelBlockController`，找不到就 warn 並 return；`onPrewinStart` 呼叫 super 後播 loop 動畫；`onPrewinFinish` 先收動畫再呼叫 super；`onDestroy` 補上解除訂閱。完整程式見 `references/reference-impl.md` 第 3 節。播動畫前先清掉 listener 再 `clearTracks()`，理由見 `rule__spine_animation_callback_binding.md`。

## 步驟 6：改數值（程式預設 vs 場景值）

先看步驟 0 的第 3 點輸出：

- **欄位還沒被序列化**：改程式預設值就會生效。
- **欄位已經序列化**：要改場景值。用 Cocos MCP 修改，路徑寫法見 `references/pitfalls.md` 的「MCP 改場景」一節。

**固定順序**：先改完所有 `.ts` → 等 Editor 編譯完 → 再用 MCP 改場景值 → 存檔 → **讀場景檔確認數值和修改時間都已更新**。

順序顛倒會出事：改 `.ts` 會觸發 Editor 重新編譯，並從場景檔重新載入，還沒存檔的 MCP 修改會被舊值蓋回。MCP 存檔回報 success 也不代表真的有寫檔。

轉速設定（`wheelRotateInfoList`）是 prefab 實例上的覆寫值，巢狀欄位要用 `node_set_node_property` 搭配 `__comps__.N.wheelRotateInfoList.<i>.wheelRotateSpeed` 路徑來改。

## 步驟 7：驗證

1. 編譯：`npx tsc --noEmit -p . --pretty false | grep 'error TS' | grep '^assets/Game/'`。沒加 `--pretty false` 的話，色碼會讓 grep 抓不到錯誤。
2. 重跑步驟 0 的腳本，確認實際值是你預期的。
3. 請使用者**重新整理預覽頁**再看。場景是在預覽載入時讀進去的。
4. 使用者說「沒變」時，依序排查：
   - 預覽有沒有重新整理？
   - 場景檔裡的值對不對？（重跑腳本）
   - 數值差距是不是肉眼本來就看不出來？60 和 40 px/幀在 90px 圖距下都是一片模糊，可以先給一個極端值（例如 20）確認有生效，再往回調。
   - 程式有沒有被執行？確認覆寫的類別真的有掛上。必要時埋一行 log 請使用者跑一次，事後要移除。
5. **瀏覽器預覽黑畫面、Console 出現 `Can not find class 'cc.animation.AnimationController'`**：這跟聽牌程式無關，是共用的預覽引擎快取把 Marionette 關掉了。見 `references/pitfalls.md` 第 6 點。

## 回報格式

每次改完都用表格回報**實際生效的值**，並標出值來自程式預設還是場景：

| 階段 | 速度（px/幀） | 時間 |
|------|------|------|
| 維持 | 30 | 前 15%（約 0.15 秒） |
| 煞車 | 30 → 6 | 後 85%（約 0.85 秒） |
| 換結果圖 | 6 | 依輪高約 1～2 秒 |

最後附上：改了哪些檔、場景是否已存檔且讀檔確認過、要使用者重新整理預覽。

## 參考檔

- `references/base-prewin-flow.md`：底層聽牌時間線、設定欄位真實意義、可覆寫點清單
- `references/reference-impl.md`：WildFrontier（G1028）的完整參考實作，換成目標遊戲的前綴即可使用
- `references/pitfalls.md`：這次實際踩過的坑與排查方式
- `scripts/inspect_wheel_setup.js`：步驟 0 的檢查腳本
