---
name: slot-audio-setup
description: 幫老虎機專案把音效師交付的音樂音效接進遊戲：規格表（xlsx）× 音檔資料夾對帳、匯入 GameAudio bundle 並產生 .meta、產生 AudioMixer json（volume/loop/group）、更新 AudioClipList.prefab 的 clip 清單、產生 <G####>_AudioClipNames.ts、算出場景接線要填的 uuid，最後做五邊對齊驗收。當使用者要「匯入音樂音效」「接音效」「建 AudioMixer」「音效對帳」「換 BGM」「音效沒聲音」「音效師交了新的音檔」時使用。
---

# 老虎機音樂音效接線（GameAudio）

## 這個 skill 做到哪裡

**做**：音檔 → 專案資產 → 混音設定 → clip 名稱常數 → 驗收。做完之後，程式裡
`play(G1028_Audio.Clips.MG_SFX_SpinStart)` 就會出聲。

**不做**：決定「哪個演出在哪個時機播哪一支」。那要逐項確認時機／歸屬／結束訊號
（AGENTS.md「演出需求的接收與診斷」六要素），屬於埋播放點的工作，由使用者指定後另外做。

## 為什麼要這樣接：四個檔案缺一不可

| 東西 | 負責什麼 | 漏掉的症狀 |
|---|---|---|
| `assets/GameAudio/`（bundle） | 音檔本體。目錄 `.meta` 要 `isBundle: true` | 整包載不到，全部沒聲音 |
| `GameAudio/Prefab/AudioClipList.prefab` | `clipName ↔ AudioClip` 對照表。`AudioClipContainer.start()` 把它餵給 SoundManager | `play('X')` 只印一行 warn，畫面照跑 |
| `assets/Game/game/Sound/AudioMixer_<遊戲名>.json` | volume / loop / group / limit / duck | clip 走預設值：volume 1、**不 loop**（BGM 只響一次） |
| 場景的 `AudioMixerFileLoader.audioMixerFile` | 把上面那份 json 接上 | json 完全沒生效，症狀同上 |

`clipName` 是程式用的 key，跟音檔檔名無關；音量與 loop 完全由 json 決定，
**不要傳給 `play()`**（現行簽章是 `play(audio, options)`，舊碼那種
`play(name, false, 1)` 的第 2、3 個參數早就失效了）。

## 開始前

1. `git status` 確認工作區乾淨，之後用 `git diff` 檢查腳本改了什麼。
2. 跟使用者要兩樣東西（通常已經在 `audio_data/`）：
   - **規格表**：`.xlsx`／`.csv`，至少要有「檔名」欄；有「類型／LOOP／強度／聲音長度／需求說明」更好
   - **音檔資料夾**：音效師交付的 `.mp3`／`.m4a`／`.wav`
3. **建議關掉 Cocos Editor**。非必要，但步驟 4 會改 prefab，
   編輯器開著那顆 prefab 的分頁時**一定會被蓋掉**（同 `create-game-downbar` 的坑）。
4. 所有腳本**預設乾跑**，先把報告給使用者看，再加 `--apply`。

## 執行順序

| # | 做什麼 | 指令 |
|---|---|---|
| 1 | 對帳：規格 × 交付音檔 → `audio_manifest.json` | `audio_manifest.py --apply` |
| 2 | 匯入音檔進 bundle ＋ 產生 `.meta` | `import_audio.py --apply` |
| 3 | 產生／補齊 AudioMixer json | `gen_audio_mixer.py --apply` |
| 4 | 更新 `AudioClipList.prefab` 的 clip 清單 | `update_clip_list.py --apply` |
| 5 | 產生 `<G####>_AudioClipNames.ts` | `gen_clip_names.py --apply` |
| 6 | 場景接 AudioMixer json（**用 Cocos MCP**，腳本只算 uuid） | `wire_scene_mixer.py` |
| 6b | 場景的 SoundManager / AudioClipList 節點（`--bgm scene` 才需要） | `build_scene_clip_list.py` ＋ MCP |
| 7 | 驗收 | `check_audio.py` |

腳本都在 `.Codex/skills/slot-audio-setup/scripts/`，一律從**專案根**執行；
`--root` 可指向別的專案。步驟 1 是其他每一步的資料來源，
**規格或音檔有更新就從步驟 1 重跑**。

---

## 步驟 1：對帳

```bash
python .Codex/skills/slot-audio-setup/scripts/audio_manifest.py --apply
```

`audio_data/` 下剛好各有一個規格表與一個音檔資料夾時會自動認；否則用
`--spec` / `--audio` 指定。產出 `audio_data/audio_manifest.json` ＋
`audio_data/audio_report.md`。

**clip key 規則**：預設是「檔名去掉遊戲代號前綴」，`1024_MG_SFX_SpinStart.mp3`
→ `MG_SFX_SpinStart`。一對一、不需要人工決策、日後回查得到是哪支檔案。
加 `--short-keys` 會把 SFX 縮成 `SpinStart`（BGM／MIX 不縮，因為要靠 `MG_`／`FG_` 區分），
撞名的那筆自動退回長名。**key 一旦進了程式就不要再換**，換了要同步改所有播放點。

**報告要看的四件事**：

- **未交付**：規格有、檔案沒有。這些 clip 不會進 mixer json、prefab、TS 常數
  （要一起產出並標 TODO 就加 `gen_clip_names.py --include-missing`）。
- **檔名不符**：規格寫 `X_1~3` 或 `X_in/_loop/_out`，實際只交一支 `X`。
  腳本會把那列規格掛到實際交付的檔上（否則 LOOP／強度／說明全漏掉），
  但**要回去問是少交變化版還是規格寫錯** —— 這會改變演出能不能做（例如聽牌
  拆不出 in→loop→out 就只能單發）。
- **長度落差**：規格的「聲音長度」多半是粗估，實測差一倍以上很常見。
  **程式裡的等待一律用實際長度或完成回呼，不要抄規格欄**（AGENTS.md 既知陷阱 #4）。
- **保留 key 衝突**：撞到 `wheel_stop`／`trigger_alarm1`／`win_count_loop`／
  `win_count_end`／`SLOT_setting` 會被底層搶著播，詳見
  `references/audio-architecture.md`。

## 步驟 2：匯入音檔

```bash
python .Codex/skills/slot-audio-setup/scripts/import_audio.py --apply
```

複製音檔到 `assets/GameAudio/Audio/`、產生 `audio-clip` 的 `.meta`
（`downloadMode: 0`）、設好目錄的 `isBundle`，並把 uuid 寫回 manifest。

- **冪等**：目標已存在且大小相同就沿用原 uuid，重跑不會讓 prefab／場景的引用斷掉。
- 先寫 `.meta` 再放音檔 —— 編輯器開著時才不會自己配一個 uuid。
- `--purge`：刪掉 bundle 裡不在 manifest 的音檔。從參考專案照搬過來的舊音檔
  （例如 BrawlRooster 那批）用這個清；不加只會警告。
- `--bgm scene`：把音樂類另外放 `assets/Game/game/Sound`（檔名不變），
  讓它跟場景一起載、不用等 bundle。BrawlRooster 就是這樣做。
  預設 `--bgm bundle`，全部一起走 bundle。

  ⚠️ **AudioMixer json 也必須放在 bundle 外**（就放 `Game/game/Sound`）。
  `AudioMixerFileLoader` 是場景元件、用 @property 直接引用那份 json；json 在 bundle 裡的話，
  主場景載入時 bundle 還沒載完 → `loadJsonData()` 不會被呼叫 →
  **整份混音設定失效、所有 clip 退回 volume 1 / 不 loop**，而且沒有任何錯誤訊息。

  ⚠️ 用了 `--bgm scene` 就**一定要接著做步驟 6b**，把那些音檔掛到場景的
  `AudioClipContainer`，否則它們既不在 bundle prefab、也沒人餵給 SoundManager，
  變成完全播不到（`check_audio.py` 會報錯）。

## 步驟 3：AudioMixer json

```bash
python .Codex/skills/slot-audio-setup/scripts/gen_audio_mixer.py --apply
```

輸出 `assets/Game/game/Sound/AudioMixer_<遊戲名>.json`。
**完整規則見 `references/audio-mixer-json.md`**（key 命名、欄位語意、Duck、crossFade、
群組配置樣板）。推導規則：

| 欄位 | 來源 |
|---|---|
| `loop` | 規格 LOOP=O → `-1`（無限），否則 `0` |
| `group` | 類型是音樂（或檔名含 `_BGM_`）→ `"BGM"`，其餘 `""` |
| `volume` | 一律 `1`。規格的「強度」是音色設計（音效師混音時就做進音檔了），不是播放音量 |
| `limit`／`limitType` | 一律 `1` / `"first"` |

⚠️ **`Clips` 的 key 是「音檔資產名」，不是 clipName。** `play()` 走
`playMixerClip(audioClip.name)` 查設定，key 用 clipName 的話那筆設定會**安靜地失效**
（clip 退回 volume 1 / 不 loop 的預設值，沒有任何錯誤訊息）。`check_audio.py` 會抓這個。

### 偏離規格、群組、Duck 都寫在 overrides

不要手改產生出來的 json（下次重跑就沒了、也查不到理由）。全部寫在
`audio_data/audio_overrides.json`，改完用 `--overwrite` 重跑：

```jsonc
{
  "clips":   { "MG_BGM_Intro": {"loop": 0, "_why": "Intro 播一次就接 Loop，規格 LOOP 欄填錯"} },
  "aliases": { "wheel_stop": {"target": "MG_SFX_ReelStop_1", "_why": "底層停輪音 fallback"} },
  "groups":  { "WIN": {"clips": ["MG_MIX_BigWinLoop"], "volume": 1, "limit": 0, "limitType": "first"} },
  "duck":    { "WIN": {"BGM": {"volCut": -90, "begUnduck": 100, "unduckTime": 1}} }
}
```

`_` 開頭的欄位是註解，不會寫進 json —— **偏離規格時一定要寫 `_why`**。

**大獎彈窗／結算面板不要在程式裡 pause / stop BGM**，用 `duck` 讓 mixer 自己壓：
`volCut` 單位是 dB（-90 ≈ 靜音、-5 ≈ 讓路），`begUnduck` 是**觸發音自己的播放進度
百分比**，到了才用 `unduckTime` 秒淡回。群組怎麼分（`WIN` / `WIN_OUT` / `line`）
見 `references/audio-mixer-json.md` 的配置樣板 —— 判準是規格表的「**旋律**」欄，
不是「是不是大獎」。

**要用 crossFade 換曲（例如 FG BGM 分級）就得先設 fade 秒數**：`isCrossFade` 靠
`fadeInTime` / `fadeOutTime`，是 0 的話等於硬切，而且底層原始碼註記未設漸變時
有音量異常。

**`volume` 一律產生 1**。正式數值請在遊戲內用 AudioMixer 面板調，調完在 console 執行
`SoundManager.exportAudioMixerJsonFile()` 匯出並覆蓋這個檔。因此**已存在的 json
預設只補新 clip、不覆蓋既有數值**（覆蓋掉等於讓音效師白調一輪）；
真的要重設才加 `--overwrite`。既有值與規格推導不一致時（例如規格改成 LOOP 了）
會列在報告的「不一致」段落，改不改由人決定。

## 步驟 4：更新 AudioClipList.prefab

```bash
python .Codex/skills/slot-audio-setup/scripts/update_clip_list.py --apply
```

⚠️ **跑之前關掉編輯器裡這顆 prefab 的分頁**，否則結果會被編輯器存檔蓋掉。

一顆 prefab 上常掛**兩個** `AudioClipContainer`：一個放這台遊戲的音、
一個放共用音（UI／報獎／JP）。腳本用共用音標記
（`wheel_stop`、`SLOT_spin`、`line_win*`…）辨認，**只改遊戲那一個，共用那個完全不碰**；
認不出來會要你用 `--component <id>` 指定。沒有這顆 prefab 時會直接建一顆
（script 元件的 `__type__` 由 `AudioClipContainer.ts.meta` 的 uuid 壓縮算出）。

跑完回編輯器重新整理，開這顆 prefab 確認清單長度與內容。

### alias：讓底層寫死的 key 有聲音

底層會主動呼叫 `wheel_stop`、`CM_Spin`、`trigger_alarm1` 這些 key（清單見
`references/audio-architecture.md`）。清單裡沒有同名 clip 就**完全沒聲音**（只印 warn）。
在同一份 `audio_data/audio_overrides.json` 裡加 `aliases`，讓同一支音檔多掛一個 clipName：

```json
{
  "aliases": {
    "wheel_stop":     {"target": "MG_SFX_ReelStop_1", "_why": "Wheel.ts 停輪音 fallback"},
    "CM_Spin":        {"target": "MG_SFX_SpinStart"},
    "trigger_alarm1": {"target": "MG_SFX_FreeGameTrigger"}
  }
}
```

`gen_audio_mixer.py`（mixer 設定沿用 target 的）與 `update_clip_list.py`（prefab 多一筆）
都會處理，`check_audio.py` 會逐筆確認 alias 真的在清單裡。這比繞過底層自己播安全，
也不用改 submodule。

## 步驟 5：clip 名稱常數

```bash
python .Codex/skills/slot-audio-setup/scripts/gen_clip_names.py --apply
```

產出 `assets/Game/Script/<G####>_AudioClipNames.ts`，每筆帶「場景／秒數／LOOP」註解。
播放點一律用它，不要寫字串字面值 —— **打錯字只會印 warn，不會報錯**，很難發現。

```ts
import G1028_Audio from './G1028_AudioClipNames';
SlotGameMediator.instance.audioManager.play(G1028_Audio.Clips.MG_SFX_SpinStart);
```

寫完跑 `npx tsc --noEmit`。

## 步驟 6：場景接線（Cocos MCP）

```bash
python .Codex/skills/slot-audio-setup/scripts/wire_scene_mixer.py
```

`.scene` 只能透過 Cocos MCP 操作（AGENTS.md），所以這支**不改檔案**，
只把難算的算好：節點路徑、元件、要填的 json uuid，並印出可直接用的
`component_set_component_property` 呼叫。MCP 不通就在編輯器裡把 json 拖到該欄位。

用 MCP 前**一定要先 `project_get_project_info` 確認連的是這個專案** ——
一台 Cocos 只開一個專案，很容易連到旁邊的參考專案去改別人的 repo。

## 步驟 6b：場景上的 SoundManager / AudioClipList（--bgm scene 才需要）

場景結構照 BrawlRooster：

```
Canvas/.../MainGameHost/SoundManager      ← SoundManager 元件
└─ AudioClipList                          ← AudioClipContainer 元件，放 bundle 外的音檔（BGM）
```

`SoundManager` 就算不放在場景上也會由 singleton 自己建一顆 persist node，
但放在場景上 onLoad 就註冊、順序確定，而且 `monitor` 欄位可以接。
`AudioClipList` 則是**必要的** —— bundle 外的音檔只有靠它才會被餵給 SoundManager。

### 節點與元件（MCP）

```
node_create_node      {"name":"SoundManager","parentUuid":"<MainGameHost uuid>","nodeType":"2DNode"}
component_attach_script {"nodeUuid":"<新節點>","scriptPath":"db://assets/CommonModule/Script/Manager/SoundManager.ts"}
```

⚠️ `component_attach_script` 會回
`Script 'SoundManager' was not found on node after addition`，**那是假的失敗** ——
它用類別名去找，但場景裡存的是壓縮 uuid（`8edd7B2jbFKY4NA3n0UrG/t`）。
回應裡的 `Available components` 有那串 id 就代表掛上了，用
`component_get_component_info` 複驗即可。

### clip 清單：MCP 設不了，用「暫時 prefab + unlinkPrefab」

`listAudioSetting` 是自訂類別（`CommonAudioSetting`）的陣列，
`component_set_component_property` 兩種寫法都不行：

| 寫法 | 結果 |
|---|---|
| 整個陣列（propertyType `asset`） | `asset value must be a string UUID` |
| 單一元素 `listAudio.0` | `Property 'listAudio.0' not found` |

可行的做法是**讓 prefab 幫忙帶資料進場景，再解除連結**：

```bash
python .Codex/skills/slot-audio-setup/scripts/build_scene_clip_list.py --apply
```

它會寫出暫時 prefab `assets/Game/Prefab/_SceneAudioClipList.prefab`
（一顆 `AudioClipList` 節點 + AudioClipContainer + 那幾筆 clip），然後照它印的做：

```
1. project_refresh_assets   {"folder":"db://assets/Game/Prefab"}
2. node_delete_node         <舊的空 AudioClipList 節點>
3. node_create_node         {"name":"AudioClipList","parentUuid":"<SoundManager uuid>",
                             "assetPath":"db://assets/Game/Prefab/_SceneAudioClipList.prefab",
                             "unlinkPrefab": true}
4. scene_save_scene
5. project_delete_asset     "db://assets/Game/Prefab/_SceneAudioClipList.prefab"
```

**`unlinkPrefab: true` 是關鍵**：實例化後立刻解除連結，場景裡留下的是一顆**普通節點**
（`_prefab: null`、沒有 `cc.PrefabInstance`），跟 BrawlRooster 手拉出來的結構一模一樣，
所以暫時 prefab 可以直接刪掉。

跑完用 `check_audio.py` 確認「bundle 外的 N 支音檔都掛在場景的 AudioClipContainer 上」。

> 也可以純手動：把音檔拖到 `AudioClipContainer` 的「快速拉音效用」，再勾「取得音效」，
> 它會用**檔名**當 clipName 自動填進清單 —— 這也是為什麼 `--bgm scene` 會把檔案
> 改名成 clip key。

## 步驟 7：驗收

```bash
python .Codex/skills/slot-audio-setup/scripts/check_audio.py
```

六邊對齊：bundle `isBundle`、prefab 的 uuid 是否指到存在的音檔、
**mixer json 的 key 是不是音檔資產名**（用 clipName 會安靜失效）、
LOOP clip 是否真的 `loop: -1`、場景有沒有接 json、
**bundle 外的音檔有沒有掛在場景的 AudioClipContainer 上**、
程式裡的字面值 clip 名是否都在清單內。有錯誤回傳 exit 1。

判讀時注意：**共用音清單有一堆空欄位是正常的**（參考專案 BrawlRooster 的
`CommonAudioClipContainer` 60 筆裡也有 41 筆沒接音檔，那些只是先佔名字），
所以腳本把「這台遊戲的 clip 沒接好」算錯誤、共用清單的只算警告。

---

## 常見狀況

**「音效師交了新的一批／改了幾支」** → 把新檔丟進同一個音檔資料夾，
從步驟 1 重跑到步驟 5，再跑步驟 7。既有 uuid 與既有 volume 都會保留。

**「完全沒聲音」** → 先跑 `check_audio.py`。最常見是場景沒接 json、
或 bundle 的 `isBundle` 掉了。都過了還是沒聲音就去看 preview console 有沒有
`[SoundManager] play: audioClip is null`（＝clip 名不在清單裡）。

**「BGM 只播一次就停」** → mixer json 的 `loop` 不是 `-1`。規格 LOOP 欄有標的話
`check_audio.py` 會直接報錯。

**「某支音太大聲／太小聲」** → 不要改程式，改 mixer json 的 `volume`；
最好請音效師用遊戲內 AudioMixer 面板調完再匯出。

**「同一個音疊在一起」** → mixer json 的 `limit`／`limitType`，或該用
`playOn` 佔頻道。循環音（滾分、聽牌 loop）**一定要存 audioId 再 `stop`**，
不要靠它自己停。

**「六輪要不同的停輪音」** → 底層 `WheelBlockController.wheelStopAudioName`
是**一個名字廣播給全部輪**，做不到分輪。見 `references/wheel-and-bgm-hooks.md`。

## 相關

- `references/audio-mixer-json.md` — **AudioMixer json 的完整規則**：key 命名、
  欄位語意、Duck（彈窗不碰 BGM）、crossFade、群組配置樣板
- `references/audio-architecture.md` — 底層機制：SoundManager API、
  clipName vs 資產名的兩段查表、保留 key、bundle 載入路徑
- `references/wheel-and-bgm-hooks.md` — 停輪音／掉落音／BGM intro 接 loop／
  FG BGM 分級這幾個「規格要求 vs 底層掛點」對不上的地方
- `/local-preview-test` — 跑起來實聽
- `create-game-downbar/references/mcp-notes.md` — Cocos MCP 哪些能用、哪些別再試
