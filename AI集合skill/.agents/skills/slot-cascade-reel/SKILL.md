---
name: slot-cascade-reel
description: 老虎機「轉輪＋消除連消（cascade）」的建立、移植與除錯 — 轉輪場景結構（WheelBlock／Mask／緩衝格）、停輪與停輪動畫、中獎消除（Bingo）、掉落補牌（Drop）、逐輪再判獎、FeatureRemote 驅動的 Combo 迴圈、Scatter 上層靜態張（offClipping）、cascade 看門狗。當使用者要「做消除／連消／cascade／掉落／補牌」「建轉輪／轉輪場景」「停輪動畫」「消牌動畫」「symbol 掉下來不對／消失／疊靜態圖／卡住」「FG 跑幾手後流程亂掉」「Scatter 被裁切／被釘在畫面外」，或要把 WildFrontier 的 cascade 搬到別的 Slot_Client_* 專案時一定要使用。適用於所有使用本套 SlotModule 底層的專案；遊戲 ID、類別名、節點與數值於執行時從專案推導。
---

# 老虎機轉輪＋消除連消（Cascade）

這份知識來自 **Slot_Client_WildFrontier（G1028）** 實際做完、並反覆返工過的 cascade 實作。底層是共用的 SlotModule（`assets/SlotModule/Wheel/`、`Feature/`），遊戲層寫在 `assets/Game/Script/<G####>_*.ts`。

## 鐵則（違反就會重做）

1. **共用模組絕對不改**：`assets/0_Common/`、`Common/`、`CommonModule/`、`SlotCommon/`、`SlotModule/` 都是 submodule。修正一律寫在遊戲層子類別，override 已開放的 `protected`／`public` 方法。沒有 override 點時先問使用者。
2. **場景／prefab 用 Cocos MCP 操作**，不直接改 `.scene`／`.prefab`／`.meta`。查接線看 MCP 的 live 值：跨 prefab 的引用存在 `cc.TargetOverrideInfo`，`.scene` 欄位是 null 不代表沒接。
3. **先確認目標專案的「實況」**：
   - 遊戲層子類別有沒有真的掛在節點上（G1028 的 `G1028_Wheel`、`G1028_WinEffectManager` 都寫了卻沒掛）。
   - 封包 key（場景 `FeatureController.featureRemoteList` 的 key）與欄位名，以程式和既有假資料為準，不以協定文件為準。
4. **編譯驗證**：`npx tsc --noEmit -p . --pretty false | grep 'error TS' | grep '^assets/Game/'`。不加 `--pretty false` 時色碼會讓 grep 永遠是 0。進不了遊戲時查 `temp/logs/project.log` 的 `is missing or invalid`、`__unresolved_N`。

## 工作流程

### A. 新做一套 cascade（或移植到新專案）
1. 讀 `references/g1028-reference-impl.md` 第 2～4 節，掌握完整時序、封包欄位、場景結構。
2. 盤點目標專案：盤面（每輪可視格數、緩衝格）、封包裡 cascade 資料的 key 與欄位（`RemovePos`／`FallWheelExtra`／贏分欄位）、`LocalGameData` 假資料。
3. 場景骨架（MCP）：
   - `GameRoot` 底下依序建 `AnimaRoot` → `OffClippingRoot` → `DropOffClippingRoot`（順序就是圖層）。
   - `MainGameHost` 底下建 `FeatureController`（key 對上封包），把 `<G>_Combo` 掛在同一節點。
   - 再建 `DropModule`、`DropSymbolPrefabController`（每個 symbol 一筆 `DropSymbolShowSetting`）、`SymbolShowPrefab`。
4. 遊戲層程式，以 G1028 的通用部分為範本（第 5 節）：
   - `<G>_Combo extends FeatureRemote`：`startFeature`（換世代、reset）→ `playCombo` 迴圈（消除 → 掉落 → 同步緩衝格 → 報分）→ `waitForLandingAnimations` → `playEnding`。
   - `<G>_DropSymbolPrefabController`：Spine 版 `spawnAnimation`，加上 Bingo 保護、offClipping 守衛。
   - `<G>_SymbolShowPrefabController`：延後建立上層複本、`holdForExternalBingo`／`releaseExternalBingo`。
5. FG 也有 cascade 時，FG 的 Drop state 要有**閒置看門狗＋心跳＋世代 token**（`references/rule__cascade_watchdog_must_be_idle_based.md`）。
6. 用假資料逐一驗證（見下方「驗證情境」），再請使用者實機跑。

### B. 除錯（「消失」「卡住」「疊靜態圖」「太早／太慢」）
1. **先補齊六要素**：對象（遮罩內真身？上層複本？動畫節點？）、時機（錨定哪個事件）、條件、歸屬（哪一套物件池）、結束訊號（spine complete／節點回收／秒數／事件）、例外（等不到時怎麼放行）。
2. 對照下方「既知陷阱速查」，命中就讀對應的 rule 檔。
3. **同一問題修兩次仍沒好，或使用者說「完全沒變」** → 停止改參數，改埋 log 拍時間軸快照，請使用者跑一次。「完全沒變」通常代表那段程式根本沒被執行到。
4. 診斷用 `console.log` 事後要刪掉。

## 既知陷阱速查

| 症狀 | 很可能的原因 | 讀這份 |
|---|---|---|
| 停輪動畫在播，底下疊一張靜態圖 | `eventSingleWheelStopped` 有兩個訂閱者（Show 套＋Drop 套） | `references/rule__wheel_stop_animation_single_owner.md` |
| 第一手正常，第二手起每格動畫一開始就被判播完 | pool 重用節點殘留 spine listener；拿 `end` 當播完 | `references/rule__spine_animation_callback_binding.md` |
| 有些格動畫卡最後一格、該格留白 | 等 `end` 而不是 `complete`，且沒有秒數保險 | 同上 |
| cascade 落地動畫被上層靜態張蓋住；Scatter 被釘在畫面外 | 上層複本在落地動畫播完前、或在「還在掉落的輪」上建立 | `references/rule__offclipping_race_before_landing_anim_ends.md` |
| 任何 Scatter 問題（停輪、聽牌 Loop、掉落、報獎 Bingo、FG 再觸發） | 五種顯示物件 × 兩套系統，Owner 不唯一 | **`references/rule__scatter_layers_and_owners.md`（必讀，含檢查清單與可照抄模式）** |
| FG 跑幾手後愈來愈亂、演出播一半；log 有 `timeout, forcing transition` | 看門狗用總時長，且逾時後舊 async 鏈沒中止 | `references/rule__cascade_watchdog_must_be_idle_based.md` |
| 消掉的格子又冒回來 | 底層 `endAnimation(Bingo)` 會 `symbol.show()` | `references/g1028-reference-impl.md` §6 |
| 消除動畫被截斷 | 落地 `EnumWheelStop` 的 `showAnimation` 先 despawn 了 Bingo；`setClearEffect` 只等 `bingoTime` | 同上 |
| 下一輪掉下來的圖不對 | 沒消除的輪，緩衝格沒同步 `FallWheelExtra` | 同上（`syncHiddenRowsOfStillReels`） |
| 下一手帶著上一手的贏分 | 0 combo 的手沒 `resetSpinData` | 同上 |
| 某個元件「改了沒反應」 | 場景 `@property` 沒接 → `onLoad` 拋錯 → 整個元件靜默停用；或子類別根本沒掛上 | 用 MCP 查 live 值 |
| 想在某一軸剛停下時加表演 | 錨點是 `eventSingleWheelStopped`；只想加工每顆 symbol 時 override `onSymbolStopAnimSpawned()` | `references/event__single_wheel_stopped.md` |
| 聽牌、轉輪變速、聽牌縮放 | — | 改用 **`slot-prewin-effect`** skill |

## 動畫與完成訊號的通用寫法

- spine：`setAnimation` **之前**先清 `setCompleteListener(null)`／`setEndListener(null)`；只對這次拿到的 TrackEntry 掛 `setTrackCompleteListener`。完成一律聽 `complete`，另外加 `scheduleOnce(duration + 0.1)` 保險，並用 `fired` 旗標保證只觸發一次。`setAnimation` 回 null 時直接呼叫 callback。
- `getRuntimeData()?.findAnimation()?.duration` 可能拿到 0 → 一律給保底秒數。
- 一段表演只能有**一個 Owner** 決定播完後開哪一層（動畫／上層複本／真身三選一）；播動畫的 API 不要自己開靜態張（`hideStatic=false`），由 Owner 在完成回呼裡還原。
- 長 async 演出鏈一定要有取消管道（世代 epoch，每個 await 後檢查）。逾時語意要用「閒置多久」，不要用「總共多久」。
- 秒數放在設定（WheelRotateSetting／WheelDropSetting／HostSetting JSON／@property），不要寫死。

## 驗證情境（假資料）

至少要涵蓋以下情境（G1028 的檔名可參考 `assets/resources/Game/LocalGameData/`，假資料用 `slot-fake-data` skill 或專案自己的產生器）：
- 一般中獎，多輪 cascade（≥ 4 combo，總時長超過 15 秒，用來測看門狗）。
- 最後一筆是 Terminal Cascade（`RemovePos` 全 0）。
- 0 combo 的手，接著一手有獎。
- Scatter 隨掉落往下移；Scatter 落在「比別輪晚掉完」的輪上。
- 停輪就有 Scatter／觸發 FG；FG 中 Scatter 在最後一輪 cascade 才補齊（再觸發）。
- FG 連跑多手（看是否一手比一手亂）。

## 參考檔

- `references/g1028-reference-impl.md`：G1028 完整實作。內容包括類別對照、一手 spin 的時序、完成訊號、時間參數位置、封包欄位、場景接線，以及通用部分與專屬部分的區分。
- `references/rule__*.md`、`references/event__single_wheel_stopped.md`：WildFrontier llm-wiki 的規則卡原文（2026-10-07 複製）。原始最新版在 `Slot_Client_WildFrontier/llm-wiki/llmwiki/`。
- 報獎（下 bar 滾分、大獎彈窗、AwardController、FG 總贏分）：改用 **`slot-award-presentation`** skill。
