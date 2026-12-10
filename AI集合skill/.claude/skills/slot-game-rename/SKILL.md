---
name: slot-game-rename
description: 修改 Cocos slot 遊戲專案（Slot_Client_*）的遊戲名（GameName）或遊戲 ID（GameID）。當使用者說「改遊戲名」「改遊戲ID」「換 GameID」「rename game」「這台機改成 XXX」「GameName 要改」「這專案要改名」或提到要把某個 slot 專案改成新的名字/編號時，一定要使用這個 skill——即使使用者只說「改一下設定」但講的是遊戲名或 ID。名稱與 ID 分散在四個互相耦合但彼此不推導的位置，漏改任何一個會導致 build 找不到設定或執行期載不到資源。
---

# Slot 遊戲改名（GameName / GameID）

## 為什麼這件事容易做錯

直覺上「改遊戲名」像是全域搜尋取代，但在這類專案裡有兩個反直覺的事實：

**1. 名稱與 ID 有多個獨立的真實來源，彼此不推導。** Plugin 設定檔、Plugin 目錄名、CI 參數、主場景元件各存一份。改一半不會有任何錯誤訊息——build 會安靜地找不到設定檔，或執行期組出錯誤的資源 URL。

**2. 大量看起來該改的東西其實不能改。** `G1077GameManager.ts`、`Scene_G1077_XBombFiesta.scene` 這些檔名與 class 名裡的遊戲 ID 前綴，在 Cocos 裡由 `.meta` 的 UUID 綁定；改檔名或 class 名會打斷場景與 prefab 的參照，是一場災難。**遊戲 ID 前綴通常是凍結的 legacy，不追隨實際 GameID。**

所以這個任務的正確形狀不是「取代所有出現處」，而是「精準改那幾個 load-bearing 的值，並明確保留其餘」。

## 為什麼這些值是 load-bearing

理解執行期怎麼用這些值，才知道漏改會怎麼壞（路徑以各專案的 submodule 為準，通常在 `assets/0_Common/Script/Game/Core/GameInit.ts`）：

- `PlatformData.gameName` → 組遠端資源 URL（`../../../{gameName}/{version}/{gameName}/assets/resources`），也會以 `&game=` 傳給伺服器辨識機台
- `PlatformData.gameFolderName` → 抓 Plugin 設定的路徑（`./Game/{gameFolderName}/Plugin/...json`）
- CI 的 `game-list` → 傳給 `Common_Client_CICD`，決定 build 去哪個 repo、讀哪個 Plugin 目錄

## 步驟 0：先跟使用者確認範圍（不要跳過）

改名有兩種截然不同的做法，選錯會白做或搞壞專案。**在動手前問清楚**：

> **要不要連同檔名、class 名、資產名一起改？**
> - **否（絕大多數情況，預設建議）**：只改實際生效的設定值，所有 `G{舊ID}*.ts` / `Scene_G{舊ID}_*.scene` / prefab / `.meta` 維持原樣。安全、可逆、當天就能出 build。
> - **是**：等於重做一次專案骨架，要同步處理 Cocos `.meta`、UUID 參照、場景內的元件參照。工作量與風險高一個數量級，通常只有全新專案才這樣做。

同時確認：

- 新舊 **GameName** 與 **GameID** 各是什麼
- **Plugin 目錄名要不要跟著改**（見下方「三方耦合」——強烈建議跟著改）
- 程式碼註解裡提到的 **server 端 repo 名**（如 `Slot_Server_XBombFiesta`）要不要一起改，還是等 server 端確認

## 動手前：記錄 baseline

這類 repo 幾乎不會是乾淨的——五個 submodule 的指標經常是 modified 狀態，加上編輯器產生的未追蹤檔案。動手前先存一份基準：

```bash
git status --short | tee /tmp/baseline-status.txt; git status --short | wc -l
```

這件事之所以重要，是因為它決定了**出錯時怎麼還原**：

- ❌ `git reset --hard`——會把 submodule 指標一起重設，破壞使用者原本的工作狀態，而那些變更跟改名毫無關係
- ✅ `git reset HEAD <你動過的路徑>` 然後 `git checkout -- <你動過的路徑>`，再 `rm -rf` 掉 `git mv` 產生的新目錄

還原後拿 `git status --short` 跟 baseline 逐行比對，筆數與內容都要一致才算乾淨。

## 步驟 1：探索式盤點（不要依賴固定清單）

每個專案的 vendor 數量、目錄結構、有沒有 CI、有沒有 `gameInfo/` 子專案都不同。**先掃描再決定改哪些**，不要照抄別的專案的清單：

```bash
git grep -Il "<舊GameName>" -- .
```

```bash
git grep -n '"GameID"\|"GameName"\|"GameScene"' -- Plugin
```

```bash
git grep -n '"gameId"' -- "assets/**/*.scene" "assets/**/*.prefab"
```

```bash
git grep -rn "game-list" -- .github
```

再確認遊戲 ID 有沒有被硬寫進程式碼（多數專案沒有，但要驗證而不是假設）：

```bash
git grep -n "<舊ID>" -- "assets/Game/**/*.ts" | grep -v "G<舊ID>[A-Za-z_]"
```

> 掃 `<舊ID>` 時務必排除 `G<舊ID>` 前綴的識別字，否則會被幾百筆 class/檔名雜訊淹沒。另外別對 `.scene`/`.prefab` 直接搜數字——裡面的座標、UUID 會大量誤中。

### 怎麼讀第一個掃描的結果

`git grep -Il` 的命中檔案數在不同專案差異極大——實測過 11、18、108 三種量級。**這個數字不代表工作量。** 多出來的部分幾乎都是「遊戲名被當成資產檔名前綴」：`{GameName}_Loading.atlas`、`{GameName}_FG_num.fnt`、`{GameName}_BG_BG.jpg.meta`、`{GameName}_CollectTail.prefab`……在不改檔名的模式下**一個都不用動**。

看到上百筆不要慌，也不要開始逐檔取代。先把結果分成三類：

1. **設定值**——`Plugin/**/GameSetting.json`、主場景的 `gameId`。要改的只有這類，通常 4～6 筆
2. **資產檔名與其 `.meta`**——不動，理由見步驟 3
3. **編輯器本機快取**——`profiles/` 底下，不動，理由見步驟 3

判斷方式很簡單：**這個字串是「設定值」還是「檔名的一部分」？** 是檔名就不要碰。

## 步驟 2：實際要改的位置

以下是各專案共通的核心改動面。用步驟 1 的掃描結果對照，確認每一項在這個專案的實際路徑：

| # | 位置 | 改什麼 | 備註 |
|---|---|---|---|
| 1 | `Plugin/{Vendor}/{GameName}/Plugin/GameSetting.json` | `GameID`、`GameName` | **每個 vendor 各一份**，數量因專案而異（Legi / Macross / SSSAPI / GD…），全部都要改 |
| 2 | `Plugin/{Vendor}/{GameName}/` | 目錄名 | 必須等於 `GameName`，用 `git mv` 保留歷史 |
| 3 | `.github/workflows/*.yml` | `game-list` 參數值 | 必須等於 `GameName`。**很多專案根本沒有 `.github`**，沒有就跳過，不要為此新建 |
| 4 | 主場景 `Canvas/Scripts/MachineHost` | `gameId` 欄位 | **這個欄位存的是「遊戲名」不是 ID** ← 最常漏 |
| 5 | `README.md` / `CLAUDE.md` | 專案描述 | 存在才改。順手把凍結的 legacy 前綴寫清楚，避免下次有人誤改 |

### 4 號的陷阱值得單獨講

主場景裡 `MachineHost` 元件有個 `@property(CCString) gameId` ——**名字叫 gameId，值卻是遊戲名**。`MachineHost.ts` 裡：

```ts
if (PlatformData.gameFolderName === PlatformData.gameName)
  PlatformData.gameName = this.gameId;
```

也就是場景會在執行期覆寫 `PlatformData.gameName`，讓它成為 GameName 的**第二個真實來源**。它必須與 `GameSetting.json` 的 `GameName` 完全一致，否則兩邊打架、資源 URL 組錯。

這是純資料值，不牽涉 `.meta` / UUID，即使在「不改檔名」的模式下也**應該**改。用 Edit 直接改 `.scene` 的 JSON 是安全的。

這不是個案：在四個不同專案（XBombFiesta、EyeStrike、GoldenExpress、WolfMoreHuff）的主場景裡都是同樣的 `"gameId": "{GameName}"`，確定是框架層的設計而非某台機的特例。所以**每次改名都要去主場景撈這一行**，用 `git grep -n '"gameId"' -- "assets/Game/**/*.scene"` 就找得到。

### 2 + 3 + 4 是三方耦合

Plugin 目錄名 = `GameSetting.json` 的 `GameName` = CI 的 `game-list` = 場景 `MachineHost.gameId`。這四者必須同時一致。只改其中幾個，build 會找不到設定檔而失敗，或執行期抓錯資源路徑。

若遠端 repo 已改名為 `Slot_Client_{新GameName}`（用 `git remote -v` 確認），那 `game-list` 幾乎必然要改成新名字，因為 CI 通常用它去推導 repo 名。

## 步驟 3：明確不要動的東西

在「不改檔名」模式下，這些即使含有舊名/舊 ID 也**保持原樣**：

- `G{舊ID}*.ts` 檔名、class 名、`@ccclass` 名稱，以及對應的 `.meta`
- 主場景檔名 `Scene_G{舊ID}_{舊GameName}.scene`，以及 `GameSetting.json` 裡的 `GameScene` 值——**這個值指的是實際場景檔名**，場景沒改名它就不能改
- `G{舊ID}_HostSettingJson*.json` 檔名
- `{舊GameName}_N.prefab`（BuyBonus 用）及其內部的 `_name` 欄位——Cocos 的 prefab `_name` 必須與檔名一致，只改一邊反而製造不同步。**路徑每個專案都不同**（實測過 `assets/BuyBonus/Prefab/`、`assets/Bundle/BuyBonus/Prefab/`、`assets/Bundle/buyBonus/Prefab/`——連大小寫都不一致），所以認命名模式 `{GameName}_數字.prefab`，不要記路徑
- 貼圖 `.meta` 裡的 `displayName`——同樣綁定檔名
- **`.fnt` 與 Spine `.atlas` 內部指向圖檔的字串**，例如 `.fnt` 裡的 `page id=0 file="{GameName}_FG_num_0.png"`。這類參照是**用檔名而非 UUID**，Cocos 不會自動維護；不改檔名就不用動，但如果哪天真要改資產名，這些得手動同步，漏了會變成缺字型／缺圖
- prefab 內部的節點 `_name`（如 `{GameName}_FeatureCoin_Trail`）——純顯示用的節點名稱，不是設定值
- `.eslintrc.spellcheck.json` 字典裡的 `G{舊ID}`——識別字沒改就還需要它

**已知的假陽性**（掃描時會中，但不該改）：

- **`profiles/` 底下的所有東西**，特別是 `profiles/v2/packages/builder.json` 與 `web-mobile.json`。這是 Cocos 編輯器的**建置設定快取，會在下次建置時重新產生**，不是專案的真實來源。

  這條要特別小心，因為它**看起來很像該改**——裡面有 `"name": "{GameName}"` 和 `"url": "db://assets/Game/Scene/Scene_G{ID}_{GameName}.scene"`，長得就是設定值的樣子。判斷它是快取的依據不是「路徑很像本機路徑」，而是**同一個檔案裡混著其他遊戲的殘留**：實測在某專案的 `builder.json` 裡同時看到 `"name": "WolfMoreHuff"`、`"name": "G90_FortuneGems"`、`"name": "G89_GoldenJoker"`，外加另一位開發者的絕對路徑。一個檔案裡有三台機的名字，就說明它是誰在本機建置過的流水帳，不是設定。

  掃到這裡時的正確動作是**在回報中提一句「這是編輯器快取，未修改」**，而不是默默略過——使用者看到掃描結果裡有它，會想知道你為什麼沒動。

- `assets/0_Common/Scene/FakeLobby.scene` 的 `gameName`——在 submodule 裡的本機測試用假大廳，常年殘留其他遊戲的名字（實際看過 `QinShiHuang2`），不是每台機維護的
- `assets/SlotCommon/**` 裡的 `gameId` 數字清單——共用元件的跨機台資料，不屬於本專案

> Submodule（`assets/0_Common`、`Common`、`CommonModule`、`SlotCommon`、`SlotModule`）一律視為唯讀。若掃描結果指向 submodule 內部，先向使用者回報再決定，不要逕行修改。

## 步驟 4：驗證

改完後確認語法沒壞、值都到位：

```bash
for f in Plugin/*/*/Plugin/GameSetting.json; do node -e "JSON.parse(require('fs').readFileSync('$f','utf8'));console.log('OK $f')"; done
```

```bash
node -e "JSON.parse(require('fs').readFileSync('<主場景路徑>','utf8'));console.log('scene JSON OK')"
```

`.scene` 就是 JSON，parse 過了才代表沒有手滑破壞結構。接著複查一致性：

```bash
git grep -n '"GameID"\|"GameName"' -- Plugin; git grep -n "game-list" -- .github; git grep -n '"gameId"' -- "assets/Game/**/*.scene"
```

四處的名字應該完全一致，ID 是新的。最後用 `git status` 確認目錄改名被辨識成 rename（`R`）而不是刪除＋新增。

## 步驟 5：回報

交付時明確說明三件事，因為使用者需要判斷後續動作：

1. **改了什麼**——表格列出每個檔案與新舊值
2. **刻意沒改什麼**——特別是凍結的 `G{舊ID}` 前綴，並說明理由（`.meta` / UUID 參照）
3. **這個 repo 之外的相依**——`Common_Client_CICD` 那邊若有以舊 GameName 為 key 的設定（部署目標、bundle 路徑），必須一併更新，否則第一次 push 會 build 失敗。這個從遊戲 repo 內看不到，只能提醒。

順手把「名稱與 ID 實際存在哪幾處」的對照表寫進該專案的 `CLAUDE.md`，特別是 `MachineHost.gameId` 存的是名字這件事。下一個人（或下一次的你）會需要它。

## 補充：一次性專案的參考

某些專案（如 `Slot_Client_EyeStrike`）帶有 `slot-gen` 產生器與 `.claude/skills/slot-spec-converter`。那套工具是**從規格書產生新專案骨架**用的，它決定了 `Scene_{gameId}_{gameName}.scene`、`{gameId}{Class}.ts`、`Plugin/{Vendor}/{gameName}/` 這些命名規則的來源。改名時可以拿它當「命名規則的權威參考」，但**不要用它來改既有專案**——它是生成器，不是重構工具。
