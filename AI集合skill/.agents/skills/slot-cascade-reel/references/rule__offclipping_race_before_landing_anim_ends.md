---
id: rule__offclipping_race_before_landing_anim_ends
title: isOffClipping（Scatter）上層靜態張只能在「symbol 真的就定位」時建立
type: rule
source_files:
  - assets/Game/Script/G1028_DropSymbolPrefabController.ts
  - assets/Game/Script/Feature/G1028_Combo.ts
  - assets/SlotModule/Wheel/DropSymbolPrefabController.ts
  - assets/SlotModule/Wheel/DropModuleDroping.ts
  - assets/SlotModule/Wheel/DropSymbolPrefabItems.ts
source_cocos: []
last_verified: 2026-09-03
confidence: high
tags: [rule, drop, cascade, scatter, offclipping, animation, race-condition]
status: verified
---

## Facts

### 症狀
FreeGame 消除補牌（cascade）時，Scatter 落地播放「停轉(掉落)」動畫（`EnumWheelStop`，spine 動畫名 `Frame_In`）的過程中，畫面上會提早出現一張**最上層的靜態圖**（`isOffClipping` 複本），疊在還在播放的落地動畫上面，把動畫擋住。

### `isOffClipping` 是什麼
`DropSymbolShowSetting.isOffClipping`（目前只有 Scatter 設為 true）代表「這個 symbol 需要在 `offClippingRoot`（不受轉輪遮罩裁切的上層）複製一張靜態圖」，用途是讓 Scatter 在跨越遮罩邊界時不被裁切。這張複本（`info.offClipping`，一個 `cc.Sprite`）**畫在 `offClippingRoot`，比 `animaRoot`（落地動畫 prefab 所在層）更上層**——這正是它會蓋住動畫的原因。

### 建立時機被 `dropModule.eventDropEnd` 的觸發順序坑了
`DropModuleDroping.singleWheelDropingAsyncImpl` 對每顆掉落中的 symbol 排了一串 tween：
```
drop到定位 → call(若prewin則notify ShowAnimation(EnumWheelStop))
           → bounce up → bounce down
           → call(若j===0則notify EndAnimation + eventDropEnd)
```
`ShowAnimation(EnumWheelStop)` 在 symbol **一到定位**就送出（bounce 播放**之前**），而 `eventDropEnd` 要等 bounce up + bounce down **都播完**才送出。只要落地動畫（spine `Frame_In`）本身的時長比 `bounceUpTime + bounceDownTime` 長，`eventDropEnd`（進而觸發 `G1028_DropSymbolPrefabController.onDropEnd()`）就會在落地動畫還沒播完時提前發生。

### 兩個獨立呼叫點都沒檢查動畫是否還在播（不是只有一個）
第一次修的時候只看到 `onDropEnd()`，後來實測（Hierarchy 上 `DropOffClippingRoot` 下的複本節點還是提早出現）才發現還有**第二個**呼叫點，兩個都要修：

1. **`G1028_DropSymbolPrefabController.onDropEnd()`**（由 `dropModule.eventDropEnd` 訂閱觸發，見上一節時序）。
2. **`G1028_DropSymbolPrefabController.hideOffClipping(bingoMap, rebuild=true)`**：由 `G1028_Combo.dropReel()` 呼叫——
   ```ts
   await this.startDropSingle(bingoSymbol, index);
   SlotGDK.event(DropSymbolPrefab.HideOffClipping).notify(bingoSymbol, true);
   ```
   `startDropSingle` 的 Promise 就是靠 `finishCallBack`（跟 `eventDropEnd.notify(i)` 同一個 tween `.call()` 觸發）resolve 的，所以這裡等於是**同一個搶跑時間點**又呼叫了一次會建立 offClipping 的邏輯（`hideOffClipping` 內的 `rebuild` 分支），跟 `onDropEnd()` 是各自獨立、互不知道對方存在的兩條路。

兩者舊寫法都一樣：只檢查 `!info.offClipping`（還沒建過複本），完全沒檢查 `info.haveAnima()`／`info.type`。落地動畫還在播放時（`info.anim` 非空、`info.type === EnumAnimaType.EnumWheelStop`），照樣立刻建立 offClipping 複本，複本疊在 `offClippingRoot`（比動畫所在的 `animaLayer` 更上層），視覺上就是「動畫還在播，但已經看得到上層靜態張」。

### 修法：offClipping 的建立時機延後到動畫真的播完
1. `onDropEnd()` 加一道守衛：若該格 `info.haveAnima() && info.type === EnumAnimaType.EnumWheelStop`（落地動畫還在播），這一格先跳過，不建立 offClipping。
2. `hideOffClipping()` 的 `rebuild` 分支也加同一道守衛（`landingAnimPlaying`），理由與寫法都跟 `onDropEnd()` 一致。
3. `spawnAnimation()` 的 `EnumWheelStop` 分支裡，`finishStop()`（動畫真正播完/逾時保險觸發時呼叫）原本只會 `showStaticSymbol(capturedSymbol)`；改成先判斷 `setting.isOffClipping`：
   - 是 → 建立 `capturedInfo.offClipping = this.createOffClipping(capturedSymbol, setting.offClippingLayer)`（`capturedSymbol` 從動畫開始播放前就已經 `hide()`，這裡不用再關一次）。
   - 否 → 維持原本的 `showStaticSymbol(capturedSymbol)`。

這樣不論 bounce 比動畫快還是慢、也不論是哪一條呼叫路徑先跑到，offClipping 複本都只會在動畫真正結束（`finishStop` 執行）的那一刻才出現，不會再搶跑。

### 為什麼不能反過來讓兩個呼叫點等動畫完再跑
`onDropEnd()` / `hideOffClipping()` 一次要處理一整輪（甚至全盤）所有可視格，沒有「動畫完成」這個訊號可以掛（它們是被一次性事件觸發，不是逐格的動畫回呼）。改成讓已經有動畫回呼機制的 `finishStop`（逐格、本來就知道動畫何時真正播完）接手建立 offClipping，才是對得上時機的地方；這兩個呼叫點只需要負責「動畫已經不在播」的格子。

### 真正的主因（2026-09-03 第三輪才找到）：對「還在掉落中的輪」建立複本
前兩輪只處理了「時間差」（動畫還沒播完就建立），但真正會讓 Scatter **出現在不可視區**的是**空間**問題：

- `G1028_Combo.dropReel()` 是在**單一輪**掉完時才發 `HideOffClipping(bingoSymbol, rebuild=true)`（它自己的註解也寫「此時**單列** drop 已結束，symbol 已就位」），
- 但 `hideOffClipping()` **完全不看是哪一輪**，會掃全盤、對每一輪都重建。
- 而六輪掉落是**間隔 0.15 秒錯開啟動、彼此重疊**的（`dropReel` 沒有被 await，只 `await waitForSeconds(0.15)` 就啟動下一輪），所以「A 輪掉完時 B 輪還在半空中」是常態。
- 掉落途中，`DropModule.setSingleDropSymbolPos()` 已把該輪 symbol 節點**往上位移到緩衝格甚至畫面外**，等 tween 拉回定位；同時 `dropSingleWheel()` 在動畫開始前就先 `setWheelData()` 把資料切成掉落後的最終盤面 —— 也就是**那顆還在半空中的節點，資料上已經是 Scatter**。
- `createOffClipping()` 用 `align()` 抓 symbol 節點的**當下**世界座標做快照，複本又掛在不受遮罩裁切的 `offClippingRoot` → **一張靜態 Scatter 被釘在半空中／畫面外**。

連鎖後果（這才是「後面流程大亂」）：
1. 同一段還會 `symbol.hide()`，還在掉的那顆 Scatter 真身當場消失；
2. `info.offClipping` 被寫入，等該輪自己掉完、`onDropEnd()` 要重建時，因 `!info.offClipping` 不成立而**跳過** → 真身永遠不顯示、假複本永遠留在畫面外。

**修法**：遊戲層自己記錄「哪些輪正在掉落」——`G1028_DropSymbolPrefabController.markReelDropping(reelIdx, bool)`（內部 `droppingReels: Set<number>`），由 `G1028_Combo.dropReel()` 在 `startDropSingle` 前後以 `try/finally` 標記；`hideOffClipping()` 的 rebuild 分支加上 `!this.droppingReels.has(wheelIndex)`。`clearAllPrefab()`（每手 prepare spin）順手 `clear()`，避免掉落被中斷時殘留。

不能改成「只重建剛掉完的那一輪」：沒有掉落的輪（這一輪 RemovePos 全 0）本來就該保留它的複本，用「排除掉落中的輪」才兩邊都對。

**重現條件**：需要 Scatter 剛好落在「比別輪晚掉完」的輪上。`dev_mode_41_full_packet.json` 就是這種盤：各輪高度 3/4/5/5/4/3、上下各 1 緩衝，reel 3／reel 4 帶著 Scatter（含緩衝格），而它們掉得比前面幾輪晚。

### 一般 spin 停輪也有同一個毛病（另一套 offClipping）
專案裡有**兩套互不相干的 offClipping 機制**，兩套都犯了「靜態複本比動畫先出現」：

| | cascade 掉落 | 一般 spin 停輪 |
|---|---|---|
| 負責元件 | `DropSymbolPrefabController`（遊戲層 `G1028_DropSymbolPrefabController`） | `SymbolShowPrefabController`（遊戲層 `G1028_SymbolShowPrefabController`） |
| 建立複本的方法 | `createOffClipping()` | `createOffClippingTform()` |
| 複本所在層 | `offClippingRoot` | `symbolShowSetting.offClippingLayer` |

共用層 `SymbolShowPrefabController.spawnWheelStopAnimaPrefab()` 的順序寫死是：
```ts
if (offClipping) { this.createOffClippingTform(...); }  // ← 先建立上層靜態張
...
else { /* 才播停輪動畫 */ }
```
所以一般 spin 一停輪，Scatter 的上層靜態張就立刻蓋在停輪動畫上面。

**修法（遊戲層 override，共用層不能動）**：把建立時機延後到「這格的靜態張本來就要重新顯示」的那一刻。
1. override `createOffClippingTform()` → 不建立，改記進 `_pendingOffClipping`（用該格的 `SymbolShowInfo` 物件當 key）。
2. override `showSymbol(info)` → 先把延後的複本建出來再呼叫 `super`。**`showSymbol()` 是共用層唯一的「這格靜態張要重新顯示」收斂點**，三個 `hideXXXAnimaPrefab(showSymbol=true)` 都會經過它，所以一個 hook 就涵蓋停輪／Loop／Bingo 全部收尾路徑，不需要自己複製判斷條件。
3. override `spawnWheelStopAnimaPrefab()` → `super` 之後補償：該格若三種動畫節點都沒有（例如 Scatter 數量不足時 `checkSymbolShow()` 回 false，共用層直接 `continue` 不生動畫），代表沒東西會擋住，維持原本「停輪就馬上出現」的行為。
4. `clearAllPrefab()` 清空 `_pendingOffClipping`，避免跨手殘留。

### 排查這類問題的方法
光看程式碼容易漏掉「還有第二個呼叫點」——這次是靠 Cocos Editor 的 Hierarchy 面板實際看到 `DropOffClippingRoot` 下的複本節點（子節點命名為 `setting.sortIndex` 對應的數字，例如 Scatter 是 `"0"`）在動畫播放中就已經出現，才確認第一次的修法沒有完全解決。**看到同一症狀在修過一次後仍重現，要先假設「還有另一個呼叫點做同樣的事」，而不是懷疑第一次的修法邏輯錯了**——搜尋 `createOffClipping` 的所有呼叫點（含遊戲層 override）逐一檢查，會比重新推理一次時序更快。

## Inference
- 任何「一個 symbol 同時有『落地動畫』與『需要疊在動畫層之上的靜態複本』」的設計，複本的建立都必須綁在動畫的完成回呼上，不能綁在另一個獨立的、時間點不保證晚於動畫時長的事件（如這裡的 `eventDropEnd`）。
- 診斷「動畫還在播但被靜態圖擋住」這類問題時，除了檢查是不是兩套 owner 打架（見 `rule__wheel_stop_animation_single_owner.md`），也要檢查「擋住它的那張圖是不是由另一個時間點不同步的事件提前建立」。

## Related
- `07_rules/rule__scatter_layers_and_owners.md`（Scatter 三層顯示物件、兩套系統、各流程 Owner 總表與修改檢查清單）
- `07_rules/rule__wheel_stop_animation_single_owner.md`
- `07_rules/rule__spine_animation_callback_binding.md`

## Open Questions
- `DropSymbolPrefabController`（共用模組）的 `showOffClipping()`（由 `SlotGDK.instance.hideSpecialSymbol` 觸發）有同樣「沒檢查 haveAnima() 就建立 offClipping」的寫法，目前沒有證據顯示這條路徑也會在 cascade 落地動畫進行中被觸發；若之後也出現同樣症狀，需要在遊戲層對應 override 加上同樣的守衛。
