---
name: slot-maxwin-replace-bigwin
description: 老虎機 MaxWin（贏分上限）改用遊戲自己的看板 prefab，並在「最後報獎」時取代 Big／Mega／Super Win 播出；系統 MaxWin 文字彈窗（下 bar InputControllerBase.onCheckMaxWin 的「恭喜！您已经达到最高奖金…倍 #Max」）一律不跳；共用模組一行都不改、也不照抄 flowShowAward。做法：遊戲層 <G>_WinEffectManager 接管 SlotGDK.eventCheckMaxWin（執行期包 notify、移除系統訂閱）、記 pending、playEffect 時改播 <G>_MaxWin 看板、點掉才送 finishEvent；看板場景上沒有就從 Game bundle 載入。當使用者說「MaxWin prefab 取代系統 maxwin」「MaxWin 最後報獎」「中 MaxWin 不要跑 BigWin／MegaWin／SuperWin」「系統 MaxWin 彈窗不要跳」「MaxWin 看板」「hit_max_win 改播自己的動畫」，或做完後又出現「還是跳系統窗」「還是跑了 Big Win」時使用。適用所有用 SlotModule／SlotCommon 底層的 Slot_Client_* 專案；遊戲前綴、路徑於執行時從專案推導。
---

# MaxWin 看板：最後報獎取代 Big／Mega／Super Win

知識來自 **Slot_Client_Mayari2000（G1111）**，2026-12-07 落地、使用者在 PreviewInEditor 實測通過。
共用層呼叫鏈、為什麼這樣做、瀏覽器預覽測試腳本見 `references/flow.md`；範本程式在 `templates/`，體檢／放場景的腳本在 `scripts/`。

全程用繁體中文回報。

## 跟團隊 `max-win` skill 怎麼選

toolkit 的 `slot-client:max-win`（logeryang）是另一套做法，**兩套不要同時裝在同一個專案**（會一手跳兩次）：

| | 本 skill | 團隊 `max-win` |
|---|---|---|
| MG 播出時機 | 最後報獎，**取代** Big／Mega／Super Win | 報獎**前**跳大板，點掉後照常報 Big Win |
| 接法 | 子類 `<G>_WinEffectManager` 接管 `eventCheckMaxWin` | 子類 `Game_MainGameHost` 照抄 `flowShowAward` |
| 看板 | `Game` bundle 的 prefab（從專案 BigWin 複製換骨架） | 獨立延遲載入 bundle `GameMaxWin` |
| FG | 不處理（見「限制」） | 有 FG 插入點、封頂協助 |

使用者要的是「中 MaxWin 那手不要 Big Win、改報 MaxWin」就用本 skill；要 FG 觸及上限也跳、或報獎前先跳大板，用團隊版。說不清楚時問一句。

## 鐵則

1. **不改共用模組**（`assets/SlotModule`、`SlotCommon`、`CommonModule`、`Common`、`0_Common`）。所有東西只放 `assets/Game`。
2. **接管只放在報獎管理器子類 `<G>_WinEffectManager`**，不放在看板上。看板節點可能根本沒執行（PreviewInEditor 沿用舊場景快取時，場景新加的節點不會出現），報獎管理器一定在場景上、一定會跑。看板腳本只負責演出。
3. **場景的 WinEffectManager 元件一定要是子類**。只寫了子類、場景還掛共用類別 → 覆寫完全不生效（`check_maxwin.js` 會抓）。要換腳本用 `slot-client:win-effect` skill 的「換成客製腳本、欄位對欄位搬值」。
4. **系統彈窗靠「每次 notify 前移除」擋**，不是開場移除一次：下 bar 可能比報獎管理器晚註冊、也可能重新註冊。辨識條件是「訂閱的 func 就是 owner 自己的 `onCheckMaxWin`」，不 import 下 bar 類別（它在 SlotDownBar bundle，Game bundle 靜態 import 會讓打包後載入失敗）。
5. **報獎管理器沒在清單上時不移除**（保底走系統彈窗），否則 `showAward` callback 沒人呼叫，遊戲卡住。
6. **金額用 server 給的值**：最後報獎用 `awardData.thisWin`；`win_type` 0 的保底用 `total_win_amount`。client 不自己算截斷。
7. 寫場景檔用 Node `JSON.stringify(d, null, 2)`（不要用 Python，浮點格式不同會整份 diff）。

## 步驟

### 1. 先看專案現況

```bash
node <skill>/scripts/check_maxwin.js <專案根目錄>
```

會列出：共用層前提（`flowShowAward` 送 `eventCheckMaxWin`、Delegate 有 `_callbacks/owner`）、有沒有 WinEffectManager 子類、場景掛的是哪個、看板 prefab、衝突的 MaxWin 程式、假資料。
- 共用層前提 ❌ → 停下，共用模組版本不同，做法要重新評估。
- 衝突（其他檔案有 `onCheckMaxWin`／`eventCheckMaxWin`／`Game_MaxWin`／`MaxWinCtrl`）→ 逐筆列給使用者，確認要拿掉哪套。

### 2. 看板 prefab（`assets/Game/Prefab/WinEffect/MaxWin.prefab`）

通常使用者會自己從專案的 BigWin prefab 複製一份、換成 MaxWin 骨架。沒有的話照這個結構做（用 cocos MCP 或編輯器）：

```
MaxWin（根，UITransform；掛 <G>_MaxWin）
├─ BlackNode   全螢幕黑底：Sprite＋UIOpacity（opacity 就是壓暗程度）
├─ MAX_WIN     sp.Skeleton（動畫 In／Loop／Out，名稱可在元件改）
├─ NumberObj   數字容器：UIOpacity（退場淡出用）
│   └─ WinNum  Label＋NumberAnimation（從 BigWin 帶過來的那個）
└─ TouchBtn    只有 UITransform，蓋滿畫面含下 bar（例：20000×20000），放最後一個
```

從 BigWin 複製來的要：**移除原本的報獎元件**（`WinEffectCtrl*`、`SpineData` 之類）→ 加 `<G>_MaxWin` → 綁 `spine`、`winLabel`、`numberRoot`、`blackNode`、`touchBtn` → `NumberObj` 補 `UIOpacity`。
音效欄位預設借 BigWin 的 key（`audioIn`／`audioOut`），有專屬音檔再換（`music-sfx` skill）。`autoCloseTime` 0＝一定要點才關（跟系統彈窗一樣會停住 autospin）。

### 3. 看板腳本 `<G>_MaxWin.ts`

複製 `templates/G____MaxWin.ts`，`G____` 全部換成「遊戲前綴＋底線」（例 `G1111_`）。放在專案慣用的腳本資料夾；共用模組的相對 import 是以 `assets/Game/Script/<資料夾>/` 的深度寫的，放更深要調整。

### 4. 報獎管理器 `<G>_WinEffectManager.ts`

- **專案還沒有子類**：複製 `templates/G____WinEffectManager.ts`，換前綴；`import {G____MaxWin} from './G____MaxWin'` 改成看板實際位置。`MAX_WIN_BUNDLE`／`MAX_WIN_PREFAB_PATH` 對到 prefab 所在 bundle 與 bundle 內路徑（不含副檔名）。然後照鐵則 3 把場景元件換成子類。
- **專案已經有子類**：不要整支覆蓋。把範本標 `[MaxWin]` 的幾行（`onLoad`／`start`／`onDestroy`／`playEffect` 開頭）、三個欄位、`// ── MaxWin ──` 以下整段方法、`CheckMaxWinDelegate` 型別與兩個常數合進去。原本有 `onLoad`／`start` 就把那幾行加在裡面。
- 寫完讓編輯器匯入（cocos MCP `project_refresh_assets` 刷資料夾），確認 `.meta` 產生、編譯沒紅字。

### 5. 放進場景（選配）

報獎管理器執行期會自己從 bundle 載入看板，不放場景也能動。要放（方便在編輯器看位置、或想省第一次載入）：

```bash
node <skill>/scripts/add_scene_instance.js <場景.scene> <MaxWin.prefab> [--after WinEffectManager]          # 乾跑
node <skill>/scripts/add_scene_instance.js <場景.scene> <MaxWin.prefab> [--after WinEffectManager] --write  # 寫入
```

以 prefab 實例放在 WinEffectManager 節點的下一個位置（蓋過報獎特效）。編輯器開著這個場景時，寫完要 reimport 場景＋重新開場景，不要讓編輯器用舊內容存回去。之後使用者在編輯器存一次場景。

### 6. 驗收

1. `node <skill>/scripts/check_maxwin.js <專案根目錄>` 沒有 ❌。
2. 瀏覽器預覽自測（不需要使用者操作）：`references/flow.md`「瀏覽器預覽測試」那段，驗 ① 早／晚註冊的假系統訂閱都被移除、彈窗 0 次 ② pending 設定 ③ `playEffect(SuperWin)` 沒呼叫父類、沒產生 Big Win ④ 看板 In→Loop、點擊後 Out、之後才送 `finishEvent` ⑤ 一般 Big Win（沒 pending）照常。
3. 請使用者在 PreviewInEditor 用 MaxWin 假資料（例 `resources/Game/LocalGameData/Protocol/SPIN-MAXWIN`，`hit_max_win: true`、`win_type` ≥ 4；沒有就用 `slot-fake-data` skill 做）跑一手，**先重開場景或重啟預覽**。console／`temp/logs/project.log`（前綴 `[PreviewInEditor]`）要依序出現：
   - `[<G>_WinEffectManager] 已接管 MaxWin 檢查…`
   - `[<G>_WinEffectManager] 移除系統 MaxWin 彈窗訂閱 N 筆`
   - `[<G>_WinEffectManager] 中 MaxWin，win_type: … → 最後報獎時播`
   - `[<G>_WinEffectManager] MaxWin 取代報獎特效, winType: …`
   - `[<G>_MaxWin] play, win: …`
4. 畫面：線獎／前段演出照常 → 最後報獎直接是 MaxWin 看板（沒有 Big／Mega／Super Win、沒有系統 MESSAGE 窗）→ 點畫面關閉 → 下 bar 可以再 Spin。

## 排錯

| 症狀 | 原因 | 處理 |
|---|---|---|
| 還是跳系統 MESSAGE 窗「…最高奖金…倍 #Max」 | 接管程式根本沒跑 | 查 project.log 有沒有「已接管」那行。沒有 → 場景元件不是子類（鐵則 3），或接管寫在看板上而看板沒執行（鐵則 2）；PreviewInEditor 先重開場景 |
| 有「已接管」但沒有「移除系統 MaxWin 彈窗訂閱」，還是彈窗 | 下 bar 的處理函式不是 `owner.onCheckMaxWin`（共用版本不同） | 看 `eventCheckMaxWin._callbacks` 實際的 func／owner，調整 `stripSystemMaxWin` 的辨識條件 |
| 跑完 Big／Mega／Super Win 才出 MaxWin，或兩個都出 | pending 沒設（`win_type` 是 0？）或 `playEffect` 沒覆寫到 | 看「中 MaxWin，win_type」那行；確認 `playEffect` 是 public 覆寫、場景是子類 |
| 看板沒出現、報獎直接結束 | bundle 名／prefab 路徑不對，載入失敗會改播原本報獎特效並印 error | 對 `MAX_WIN_BUNDLE`／`MAX_WIN_PREFAB_PATH`；`check_maxwin.js` 會比對 |
| 點了看板不會關 | `touchBtn` 沒綁、太小、或被別的節點擋住 | TouchBtn 放 prefab 最後、蓋滿畫面；看板在場景要排在 WinEffectManager 後面 |
| 看板關掉後 Spin 按不動 | `finishEvent` 沒送 | `play` 的 callback 要接 `stopEffect()`；看 `close()` 有沒有跑完 |
| 銷毀時 `Cannot read properties of null (reading 'off')` | 整個看板一起銷毀，子節點先清掉 | `onDestroy` 裡 `touchBtn?.isValid` 才 `off`（範本已處理） |
| 場景加了 MaxWin 實例，PreviewInEditor 沒有 | 編輯器場景快取 | 重開場景／重啟預覽；不影響接管（看板會從 bundle 載） |

## 限制

- **只處理 MG 的最後報獎**。FG 觸及上限：共用層沒有觸發點，要在 FG 流程自己呼叫 `<G>_MaxWin.instance.play(win, cb)`；FG 每手報獎也走 `playEffect`，但 pending 只在 `eventCheckMaxWin`（MG `flowShowAward`）設定。需要 FG 時參考團隊 `max-win` skill 的 FG 插入點章節。
- 平台訊息框不跳後，平台那筆 BQ 彈窗統計（`BQLogger.sendPopupMessage`）也不會送；數據組有用要先確認。
- `win_type` 為 0 卻 `hit_max_win`（理論上不會）時在報獎前直接播，點掉才放行報獎。

## 參考實作

- Mayari2000：`assets/Game/Script/Override/G1111_WinEffectManager.ts`、`assets/Game/Script/OtherScript/G1111_MaxWin.ts`、`assets/Game/Prefab/WinEffect/MaxWin.prefab`、場景 `Canvas/MaxWin`（WinEffectManager 後面）。
- 報獎整體流程：`slot-award-presentation` skill；換報獎腳本：`slot-client:win-effect`；下 bar 贏分：`slot-downbar-win-balance`。
