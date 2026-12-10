---
name: create-game-downbar
description: 幫老虎機專案建立客製化下 bar（GameDownBar bundle）：建 bundle 資料夾、把客製圖放進 Atlas 並建 AutoAtlas、（選配）放動態 spin 按鈕的 spine、設壓縮、建巢狀 SlotUI.prefab、關掉預設底圖並掛上客製底圖、換掉下 bar 同名圖、設定 SpinButtonLoader 參數。當使用者要「做客製化下bar」「建 GameDownBar」「換下bar的圖」「下bar要用自己的美術」「客製動態 spin 按鈕」時使用。
---

# 建立客製化下 bar（GameDownBar bundle）

## 這個 skill 產出什麼

```
assets/Bundle/GameDownBar/        ← 沒有 assets/Bundle 時放 assets/GameDownBar（目錄 .meta 要 isBundle: true）
  Atlas/
    <客製下bar圖>.png             ← 檔名要跟 SlotCommon 原圖同名，type = sprite-frame
    auto-atlas.pac                ← AutoAtlas（cc.SpriteAtlas）
  Spine/                          ← 只有客製動態 spin 按鈕才需要
    <原檔名>.skel / <原檔名>.atlas / <原檔名>.png   ← 照搬，不改名
  Prefab/
    SlotUI.prefab                 ← SlotCommon 那顆 SlotUI.prefab 的**巢狀實例**
```

成品可參考 `G:\Project\Macross\Git\Slot_Client_BrawlRooster\assets\Bundle\GameDownBar`。

**整個流程可以在 Cocos Editor 關閉的狀態下跑完，最後才開編輯器驗收一次。**
腳本會自己產生 `.meta`（含圖片的 subMetas），所以不需要中途開編輯器等匯入。
編輯器開著也跑得動，但有幾個要注意的地方，見「編輯器開著跑會怎樣」。
唯一需要人手的是「這個專案還沒有 prefab 樣板」時，要請使用者手拖一次（見步驟 5）。

## ⚠️ 這些名字是寫死在程式裡的，不能改

`assets/Common/Script/LoadingPageManager.ts`：

| 名字 | 出處 | 說明 |
|---|---|---|
| bundle 名 `GameDownBar` | `LoadingPageManager.ts:46` | 資料夾名就是 bundle 名，改了載不到 |
| prefab 路徑 `Prefab/SlotUI` | `LoadingPageManager.ts:225` | 所以一定要有 `Prefab/` 子資料夾、檔名 `SlotUI.prefab` |
| `useCustomDownBar` | `LoadingPageManager.ts:157` | **沒開就整包不會被用到**（見步驟 8） |
| `useSpinButtonAnim` | `SpinButtonLoader.ts:53` | 沒開就不建 spine、維持靜態美術 |

spine **不改名**，`skeletonPath` 反過來跟著檔名走：檔案放 `Spine/Spin_Button.skel`
就設 `skeletonPath = Spine/Spin_Button`（腳本會自己推，不用手算）。

## 開始前

1. `git status` 確認工作區乾淨，方便用 `git diff` 檢查腳本改了什麼。
2. **建議先關掉 Cocos Editor**（不是硬性要求，但開著有幾個風險，見下節）。
3. **問清楚三件事**（不要自己假設）：
   - 客製下 bar 圖的來源路徑
   - 有沒有客製的**動態 spin 按鈕**（沒有 → 步驟 3、7 整段跳過）
   - 有的話，spine 三件套（`.skel`／`.atlas`／`.png`）的路徑
4. 腳本**預設乾跑**，一律先給使用者看報告再加 `--apply`。

不需要 cocos-mcp-server。（曾經試過用它自動化步驟 5，全部失敗；
細節與別再重試的理由記在 `references/mcp-notes.md`。）

## 編輯器開著跑會怎樣

多數情況沒事，但有三個真實風險，**嚴重度差很多**：

| 風險 | 會發生什麼 | 現在的處理 |
|---|---|---|
| 那顆 prefab 的分頁開在編輯器裡 | **一定會被蓋掉**（不是機率問題）。編輯器手上有記憶體版本，它一存檔就覆蓋步驟 5/6/7 寫的東西 | 沒辦法自動避開 → **絕對不要開著 `GameDownBar/Prefab/SlotUI.prefab` 分頁跑步驟 5~7** |
| 新資產的 uuid 被編輯器另配 | asset-db 一看到新的 `.png` 就匯入；如果 `.meta` 還沒寫好，它會自己配一個 uuid，我們寫的 uuid 就白費，步驟 6 寫進 prefab 的 `@f9941` 引用全部對不上（畫面還是舊圖） | 腳本已改成**先寫 `.meta` 再放資產檔**，窗口縮到幾乎沒有 |
| 目錄 `.meta` 的 `isBundle` | 編輯器可能拿快取版本回寫，`isBundle` 掉了整包載不到 | 跑完用 `setup_downbar.py --check` 確認 `isBundle = True` |

所以「開著跑」的安全做法是：

1. 步驟 5~7 之前，**關掉編輯器裡所有 GameDownBar 的 prefab 分頁**（場景分頁沒關係）。
2. 步驟 1~3 跑完，在編輯器按一下重新整理，等它匯入完成再跑步驟 6。
3. 全部跑完做兩個複驗：
   ```bash
   python .claude/skills/create-game-downbar/scripts/setup_downbar.py --check
   python .claude/skills/create-game-downbar/scripts/make_nested_prefab.py --verify
   ```
   `--check` 抓 `isBundle` 與圖的 type，`--verify` 抓 prefab 被蓋掉／override 失效。
   步驟 6 的結果懷疑被蓋掉時，直接重跑 `replace-atlas-sprites`（它讀當下的 `.meta`，冪等）。

要省事就關掉編輯器跑，不必記上面這些。

## 執行順序

| # | 做什麼 | 指令 |
|---|---|---|
| 1 | 步驟 1~3：bundle 骨架 ＋ 圖 ＋ spine ＋ 全部 `.meta` | `setup_downbar.py` |
| 2 | 步驟 5：建 `Prefab/SlotUI.prefab`（巢狀實例） | `make_nested_prefab.py` |
| 2b | 步驟 5b：關掉預設底圖、掛上客製底圖 | `set_downbar_bg.py` |
| 2c | 步驟 5c：固定屬性微調（Take 按鈕 `setGray=false`） | `set_downbar_tweaks.py` |
| 3 | 步驟 4：壓縮設定 | `set-texture-compress` skill |
| 4 | 步驟 6：換掉下 bar 同名圖 | `replace-atlas-sprites` skill |
| 5 | 步驟 7：spin 按鈕參數（有客製 spine 才做） | `set_spin_button.py` |
| 6 | 步驟 8：平台旗標 `useCustomDownBar` | `list_platform_flags.py` |
| 7 | **問使用者**要不要加編輯器預覽用的臨時 code | `set_editor_preview_flags.py` |
| 8 | 開 Cocos Editor 驗收 | — |

---

## 步驟 1~3：bundle 骨架 + 圖 + spine

```bash
python .claude/skills/create-game-downbar/scripts/setup_downbar.py --images <客製圖資料夾> --spine <spine資料夾或三個檔>
```

腳本會自動判斷：**有 `assets/Bundle` 就建在它底下，沒有就建在 `assets` 底下**，
設好 `GameDownBar` 目錄 `.meta` 的 `userData.isBundle`，複製圖到 `Atlas/` 並建
`auto-atlas.pac`，複製 spine 到 `Spine/`（**保留原檔名**）。

**每個資產的 `.meta` 都由腳本產生**，所以後面幾步不必等 Cocos 匯入：

- 圖片：`userData.type = sprite-frame`，subMetas 用固定的 `6c48a`（texture）／
  `f9941`（spriteFrame）—— 這兩個 id 是常數，所以 `<uuid>@f9941` 在匯入前就算得出來，
  步驟 6 直接就能換圖。trim / vertices 先寫「不裁切」的自洽值，
  `.meta` 標 `imported: false`，Cocos 開專案時會自己重算。
- spine 骨架：`userData.atlasUuid` 直接指到那份 `.atlas`
  —— 省掉「到編輯器點 skeleton 檔、手動把 Atlas 欄位指過去」那一步。
- 刻意**不寫** `compressSettings`，留給步驟 4 決定 preset。

**報告要看的重點**：

- `檔名比對：N/M 張在 SlotCommon 原圖找到同名` — 步驟 6 是**靠檔名**對應新舊圖。
  出現 `原圖沒有同名的：xxx.png` **多半是正常的**（美術常多給幾張全新資產，
  沒有舊圖可換，就只是進 atlas 待用）。**照樣全部複製，不要為此停下來問**，
  只在報告裡列出來；除非名字看起來像打錯（少了 `_lg`、大小寫不同）才提醒使用者。
  這個比對只掃 `SlotCommon/Components/SlotDownBar/Texture/`，而步驟 6 是掃全專案找同名舊圖
  ——所以比對沒中的圖，步驟 6 仍有可能換到。
- `步驟 7 要用的 skeletonPath = Spine/xxx` — 記下來（步驟 7 的腳本也會自己推同一個值）。
- `.atlas 內找不到圖名` — spine 三件套對不起來的警訊，要人工確認。

常用參數：`--atlas-max`（AutoAtlas 最大邊長，預設 1024）、`--project-root`、`--apply`。
沒有客製動態 spin 按鈕時**不要給 `--spine`**，腳本就不會建 `Spine/`。

事後想確認圖的 type：`setup_downbar.py --check`（必要時 `--check --fix-type --apply`）。

## 步驟 5：建立 `Prefab/SlotUI.prefab`

```bash
python .claude/skills/create-game-downbar/scripts/make_nested_prefab.py --apply
```

要建的是**巢狀 prefab**：外層自己的節點 `SlotUI`，裡面塞
`assets/SlotCommon/Components/SlotDownBar/Prefab/SlotUI.prefab` 的實例
（結構 `SlotUI/SlotUI/DownBar/...`，步驟 7 的節點路徑就是這樣來的）。

腳本從 `templates/SlotUI.nested.prefab` 產生，並**先驗證樣板跟本專案的 SlotCommon
對得上**（每個 override 的 localID 都要在來源 prefab 群裡找得到）才寫檔。
logo 變體用 `--name SlotUI_playgd` / `--name SlotUI_joya` 產生（見常見坑）。

### 沒有樣板、或樣板被驗證擋下來時（每個 SlotCommon 版本只需做一次）

樣板是**綁 SlotCommon 版本**的：升版後 `fileId` 會變，舊樣板的 override 會全部失效，
所以腳本會擋下來並印出「樣板取自哪個 commit、本專案現在是哪個 commit」。
這時請使用者手拖一份新的：

1. 開任一場景（例如遊戲主場景），在 Hierarchy 建一個**空節點，命名 `SlotUI`**。
2. 把 `assets/SlotCommon/Components/SlotDownBar/Prefab/SlotUI.prefab`
   拖進 Hierarchy，成為上面那個 `SlotUI` 的**子節點**。
3. 把外層的 `SlotUI` 節點拖到任一資料夾 → 產生 `SlotUI.prefab`。
4. 從場景刪掉那個節點，**場景不要存檔**，關掉編輯器。

然後把它收成樣板（會清掉那一台機的客製痕跡：換過的圖、spin 參數、失效的 override）：

```bash
python .claude/skills/create-game-downbar/scripts/make_nested_prefab.py --seed <剛拖出來的.prefab> --apply
```

之後同一個 SlotCommon 版本就不必再手拖。

🚫 **這一步的「拖」無法自動化，別花時間再試**（Cocos 3.8.8 實測失敗三種做法，
見 `references/mcp-notes.md`）。但**產生 prefab 這件事已經不需要編輯器**——
那個檔案幾乎都是 override 記帳，跟哪一台機無關，所以能做成樣板複製。
原理見 `references/nested-prefab.md`。

### 驗收（步驟 6、7 之前先確認，不然後面兩步會白做）

```bash
python .claude/skills/create-game-downbar/scripts/make_nested_prefab.py --verify
```

四項全過才算成功。`cc.PrefabInstance` 不是 1、或沒指到 SlotCommon 來源，
表示拖出來的是「攤平的獨立 prefab」，override 會失去意義，刪掉重來。
**SlotCommon 升版後也用這支檢查既有的 prefab**（override 靜悄悄失效是真實發生過的狀況）。

## 步驟 5b：關掉預設底圖、掛上客製底圖

```bash
python .claude/skills/create-game-downbar/scripts/set_downbar_bg.py
```

做兩件事，都是**每台機都要做**的固定動作：

1. **關掉 SlotCommon 預設底圖／分隔線的 `cc.Sprite`**（寫 `_enabled: false` override）：

   ```
   SlotUI/SlotUI/DownBar/BG
   SlotUI/SlotUI/DownBar/BG/SharedUI_BackBoard_p01_3
   SlotUI/SlotUI/DownBar/SharedUI_divider1
   SlotUI/SlotUI/DownBar/SharedUI_divider2
   SlotUI/SlotUI/DownBar/SharedUI_BackBoard_p03
   ```

   客製底圖是一整張，預設那組拼出來的底圖與分隔線要收掉，不然會疊在一起。
   要改清單用 `--hide <路徑> ...`，整段不做用 `--no-hide`。

2. **`Atlas/` 裡有 `SharedUI_BackBoard.png` 時**，在 `DownBar/BG` 底下掛一個新節點
   （名稱＝圖檔主檔名），內容照抄 BG 的 `cc.UITransform` ＋ `cc.Sprite`
   （720x294、anchor (0.5, 0)、`_type = 1` SLICED），Sprite 的圖換成那張客製底圖。
   **沒有那張圖就整段跳過**（這張是選配）。檔名大小寫不同也算找到。
   圖名可用 `--bg-image` 改，整段不做用 `--no-bg-node`。

節點路徑 → `localID` 是**每次從本專案的 SlotCommon 來源 prefab 現讀**的，
所以 SlotCommon 升版也不會指錯。冪等，可重複執行。

⚠️ 掛節點是走 `cc.PrefabInstance.mountedChildren`（照抄 SlotCommon 自己
`SlotUI.prefab` 裡 `ExitHint` 那個 mounted 節點的格式）。**第一次在新的
SlotCommon 版本上跑完，記得開編輯器確認那個節點真的出現在 BG 底下**；
沒出現就手動加一次，然後告知要修腳本。

底圖是 SLICED，邊框（borderTop/Bottom/Left/Right）在腳本產生的 `.meta` 裡都是 0，
等同整張拉伸。要九宮格就在編輯器裡設圖的 border，或把 Sprite 的 `_type` 改成 SIMPLE。

## 步驟 5c：固定屬性微調

```bash
python .claude/skills/create-game-downbar/scripts/set_downbar_tweaks.py
```

跟圖與 spine 無關、但每台機都要設的小東西放這裡。目前清單只有一項：

| 節點 | 元件.欄位 | 值 | 為什麼 |
|---|---|---|---|
| `SlotUI/SlotUI/DownBar/Buttons/Take` | `SlotUIBtn.setGray` | `false` | Take（收分）按鈕不要變灰。SlotCommon 來源是 `true` |

元件的定位方式是「節點路徑 ＋ **誰擁有這個欄位**」，不寫死 script 的 class id
（那是壓縮 uuid，script 換位置就會變）。`localID` 照樣每次從本專案的 SlotCommon
來源 prefab 現讀。override 與展開值都會寫（override 才是生效的，展開值一起改只為編輯器顯示一致）。

要臨時改別的屬性可以直接用參數，不必改腳本：

```bash
python .claude/skills/create-game-downbar/scripts/set_downbar_tweaks.py \
  --set 'SlotUI/SlotUI/DownBar/Buttons/Take:setGray=false' --apply
```

值會自動解析 `true`/`false`/`null`/數字，其餘當字串。冪等，可重複執行。
報告裡的 `[注意] 來源本來就是 X` 表示這筆 override 其實多餘（仍會寫入，
好處是 SlotCommon 之後改了也不受影響）。

## 步驟 4：設定壓縮

把 GameDownBar 整個資料夾餵給 **`set-texture-compress`** skill：

```
路徑：assets/Bundle/GameDownBar
```

該 skill 會自己分辨 AutoAtlas（`auto-atlas.pac` 才是實際被壓的對象）、spine 圖，
被 atlas 合走的散圖只檢查 type。記得跟使用者確認 preset 選對。

## 步驟 6：換掉下 bar 的圖

把 prefab 和 Atlas 資料夾餵給 **`replace-atlas-sprites`** skill：

```bash
python .claude/skills/replace-atlas-sprites/scripts/replace_atlas_sprites.py \
  --atlas   assets/Bundle/GameDownBar/Atlas \
  --targets assets/Bundle/GameDownBar/Prefab/SlotUI.prefab
```

因為 `SlotUI.prefab` 是巢狀實例，該 skill 會自動走 **override** 路線（不是直接替換）——
這是對的，改到 SlotCommon 來源會影響所有遊戲。
報告裡的 `[跳過] 找不到同名舊圖` 對照步驟 1~3 的檔名比對結果一起看。

它同時會補上 `cc.UITransform` 的 **contentSize**（`[contentSize] 節點 RAW -> WxH`）。
這是必要動作不是額外功能：Cocos 3.8.8 在執行期完全不會套用 `sizeMode`，
不補的話新圖會被縮成舊圖尺寸畫出來，編輯器裡還會把 `sizeMode` 偷偷改成 `CUSTOM`。
詳細機制與取值規則見 `replace-atlas-sprites` 的 SKILL.md。

⚠️ 看到 `[注意] … 展開值 sizeMode=… 與來源 … 不符` 就表示**樣板帶著前一台機的殘留**
（`_resized()` 把 RAW 改成 CUSTOM 後存檔固化的）。腳本會依來源正確處理，
但請回頭把樣板也修乾淨，否則下一台機還會中。同一類殘留也會出現在 `_spriteFrame`
（樣板指到別台機換過的圖），那個 `--verify` 抓不到 —— 見「常見坑」。

## 步驟 7：設定動態 spin 按鈕參數（有客製 spine 才做）

`--skel` 要指到 **bundle 裡**那份骨架檔（`skeletonPath` 就是從它的位置推出來的）：

```bash
python .claude/skills/create-game-downbar/scripts/set_spin_button.py \
  --prefab assets/Bundle/GameDownBar/Prefab/SlotUI.prefab \
  --skel   assets/Bundle/GameDownBar/Spine/<原檔名>.skel
```

腳本做的事：

- 解析 spine 骨架（`.skel` 二進位或 `.json`），把名為 `Num` 的骨頭往上串成 `bonePath`
  （例如 `root/Scale0.667/Num`）。會印出完整骨頭列表，**要看一眼是否合理**。
- 從 `--skel` 的路徑推 `skeletonPath`。
- 在 `SlotUI/SlotUI/DownBar/Buttons/Spin` 上的 `SpinButtonLoader` 寫入
  `bundleName` / `skeletonPath` / `bonePath`，**用 override 寫**
  （`localID` 每次從 SlotCommon 來源 prefab 讀，不寫死），同時更新展開值。
- **冪等**：已經設對的值只回報 `[已是正確值]`，可重複執行。

骨架解析不出來時用 `--bone-path` 直接指定（例如 `--bone-path root/All/Num`）；
此時沒有 `--skel` 就要一併給 `--skeleton-path`。
其他參數：`--bone`（改骨頭名，預設 `Num`）、`--bundle-name`、`--source-prefab`。

## 步驟 8：開啟 `useCustomDownBar`（別漏掉，但**不要全部平台一起改**）

前面七步做完，**沒開這個旗標的話遊戲仍然載 `SlotDownBar` 而不是 `GameDownBar`**。

⚠️ `Plugin/` 底下每個資料夾是一個營運平台（本專案有 Legi / Macross / SSSAPI），
其中只有 **Macross 是自家的**；Legi、SSSAPI 屬於其他平台、**由不同人負責**，
要不要開客製下 bar 是他們決定的，擅自改會動到別人的設定。

先列現況給使用者選：

```bash
python .claude/skills/create-game-downbar/scripts/list_platform_flags.py
```

**問清楚要改哪幾個平台**，只改他點名的：

```bash
python .claude/skills/create-game-downbar/scripts/list_platform_flags.py --set Macross --apply
```

使用者沒特別說時，預設只改 `Macross` 並回報「其他平台沒動，需要的話再說」。
改完把 `git diff` 給使用者看。

## 步驟 9：編輯器預覽用的臨時 code（**跑完一定要問使用者**）

前面都做完後，**主動問使用者**：

> 要不要加臨時 code，讓在 Cocos Editor 裡執行時也吃客製下 bar？
> （改的是 `assets/0_Common` submodule，驗完要收回）

為什麼需要：步驟 8 那兩個旗標放在
`Plugin/<平台>/<GameName>/Plugin/GameSetting.json`，**只有正式 build 會讀到**。
用編輯器預覽時 `gameSetting` 是 `assets/0_Common/Script/Editor/RemotePlugin.ts`
的 `onLoad()` 當場組出來的（`PlatformData.gameSetting = { … } as any;`），
沒有這兩個旗標 → 預覽看到的還是 SlotCommon 的預設下 bar，會誤判成「做壞了」。

使用者說要，就在那個物件字面值的結尾插三行：

```bash
python .claude/skills/create-game-downbar/scripts/set_editor_preview_flags.py --add --apply
```

```ts
      // [create-game-downbar] 臨時：讓編輯器預覽走客製下 bar（勿 commit 進 0_Common）
      useCustomDownBar: true,
      useSpinButtonAnim: true,
```

⚠️ **這是臨時 code，而且 `assets/0_Common` 是跨遊戲共用的 submodule**
（CLAUDE.md：submodule 視為唯讀，改動屬於上游）。所以：

- **不要 commit 進 submodule**，也不要順手 `git -C assets/0_Common commit`。
- 驗完就收回：
  ```bash
  python .claude/skills/create-game-downbar/scripts/set_editor_preview_flags.py --remove --apply
  ```
  `--remove` 只刪這支腳本加的那三行（用開頭那行標記認），實測可還原成 byte-identical。
- 不給參數就只印現況（在哪幾行、旗標在不在），可以隨時查。
- 交付前提醒使用者這三行還在不在：
  `git -C assets/0_Common diff -- Script/Editor/RemotePlugin.ts`

## 驗收清單

- [ ] `GameDownBar.meta` 的 `userData.isBundle` 是 `true`
- [ ] `Atlas/` 裡有 `auto-atlas.pac`，所有圖 `.meta` 的 `userData.type` 是 `sprite-frame`
- [ ] `auto-atlas.pac.meta` 有 `compressSettings` 且 presetId 是本專案有效的 preset
- [ ] `make_nested_prefab.py --verify` 四項全過
- [ ] 步驟 6 重跑一次是 `合計：0 處`，**而且沒有 `[注意] … sizeMode … 不符`**
      （有的話樣板帶殘留，要修樣板；`--verify` 抓不到這種）
- [ ] 樣板／新 prefab 的展開值與 SlotCommon 來源一致：`_spriteFrame` 比圖檔名、`_sizeMode` 比值
      （按 `__prefab.fileId` 配對；這兩種殘留都會讓步驟 6 靜默做錯）
- [ ] RAW 的 `cc.Sprite` 都有對應的 `_contentSize` override，值等於新圖的 `rawWidth`/`rawHeight`
      （`CUSTOM→raw` 標記的那幾個也算——SlotCommon 有節點 sizeMode 沒設對，腳本會補救）
- [ ] 預設底圖／分隔線那 5 個 `cc.Sprite` 都是 `_enabled: false`（`set_downbar_bg.py` 重跑一次應全是「已是正確值」）
- [ ] `Buttons/Take` 的 `SlotUIBtn.setGray` 是 `false`（`set_downbar_tweaks.py` 重跑應全是「已是正確值」）
- [ ] （有 `SharedUI_BackBoard.png`）編輯器裡 `DownBar/BG` 底下看得到那個節點，圖是客製底圖
- [ ] （有 spine）骨架 `.meta` 的 `userData.atlasUuid` 指到那份 `.atlas`
- [ ] **使用者指定的那些平台**的 `GameSetting.json` `useCustomDownBar` 是 `true`
      （沒被指定的平台維持原樣，並在回報時說明沒動）
- [ ] 開編輯器：點下 bar 按鈕，Sprite 的 SpriteFrame 來源指向 `GameDownBar/Atlas`
      而不是 `SlotCommon/.../Texture`；Spin 節點的 `SpinButtonLoader` 三個欄位顯示成 override 樣式
- [ ] （加了步驟 9 的臨時 code）驗完已經 `--remove` 收回，
      `git -C assets/0_Common diff -- Script/Editor/RemotePlugin.ts` 是乾淨的
- [ ] 進遊戲看下 bar 是客製美術、spin 按鈕會動、auto 次數數字位置正確

## 常見坑

- **圖名不同名就不會被換**。步驟 6 全靠檔名對應，美術給的檔名要跟
  `assets/SlotCommon/Components/SlotDownBar/Texture/` 下的原圖一致。
- **編輯器開著跑腳本**：prefab 分頁開著時，步驟 5~7 的改動一定會被存檔蓋掉。
  詳見「編輯器開著跑會怎樣」；最省事的做法還是關掉再跑。
- **SlotCommon 升版後 override 失效**：`fileId` 會變，畫面會靜悄悄跑回舊圖。
  用 `make_nested_prefab.py --verify` 檢查；真的失效就重做樣板 ＋ 重跑步驟 6、7。
- **`SlotUI.prefab` 不是巢狀實例**：override 全部失效。用 `--verify` 確認。
- **編輯器預覽看不到客製下 bar**：`GameSetting.json` 的旗標只有正式 build 讀得到，
  預覽要靠步驟 9 的臨時 code。別因為預覽沒變就回頭懷疑前面幾步做錯。
- **客製底圖疊在預設底圖上**：步驟 5b 沒跑，或 `--hide` 清單被改過。
  重跑 `set_downbar_bg.py` 應該全部回報「已是正確值」。
- **BG 底下的客製底圖節點不見了**：那個節點是走 `mountedChildren` 掛上去的，
  SlotCommon 升版後 BG 的 `fileId` 變了就會掛不到 → 重跑步驟 5、5b。
- **logo 變體**：`LoadingPageManager.ts:225` 會依 `ShowLogo` 參數 / `socialAPI` 去找
  `Prefab/SlotUI_playgd`、`Prefab/SlotUI_joya`。要支援就
  `make_nested_prefab.py --name SlotUI_playgd --apply` 多產一份，再跑步驟 6、7。
- **auto 次數數字跑掉**：`bonePath` 指錯骨頭。回步驟 7 用 `--bone-path` 指定正確路徑。
- **spine 沒出來、跑回靜態美術**：`SpinButtonLoader` 載不到 bundle 內的 SkeletonData 時會
  fallback 回舊圖（`SpinButtonLoader.ts:74`）。八成是 `skeletonPath` 跟實際檔名對不上——
  spine 事後被改名 / 搬位置，就要重跑步驟 7。
- Windows 上用 `python`。中文輸出在 PowerShell 可能顯示亂碼（寫入檔案都是 UTF-8，不影響結果），
  要看清楚可加 `PYTHONIOENCODING=utf-8`。

## 參考資料

- `references/nested-prefab.md` —— 巢狀 prefab 檔案裡到底裝了什麼、為什麼能做成樣板、
  為什麼樣板綁 SlotCommon 版本。
- `references/mcp-notes.md` —— cocos-mcp-server 能做什麼、以及三種「把節點存成 prefab」
  的自動化嘗試為什麼全部失敗（別再重試）。
- `templates/README.md` —— 樣板從哪來、什麼時候要重做。
