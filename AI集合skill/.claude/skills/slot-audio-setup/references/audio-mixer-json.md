# AudioMixer json 的規則

位置各專案不同：腳本沿用場景已接的那份（常見 `assets/Game/Audio/AudioMixer.json`），
沒有才新建 `assets/Game/game/Sound/AudioMixer_<遊戲名>.json`。場景上的 `AudioMixerFileLoader`
在 `onLoad` 後 0.5 秒把它餵給 SoundManager（`loadJsonData`）。

所有內容都由 `gen_audio_mixer.py` 從 `audio_manifest.json` ＋
`audio_data/audio_overrides.json` 產生。**不要手改產生出來的 json** ——
下次重跑就沒了，而且查不到當初為什麼要那樣設。

```jsonc
{
  "MasterVolume": 1,
  "Clips": { "<音檔資產名>": { …見下 } },
  "Group": { "<群組名>": {"volume": 1, "limit": 0, "limitType": "first"} },
  "Duck":  { "<觸發群組>": {"<被壓的群組>": {"volCut": -90, "begUnduck": 100, "unduckTime": 1}} }
}
```

---

## 規則 1：`Clips` 的 key 是「音檔資產名」，不是 clipName

`play(clipName)` 是兩段查表，**兩段用的 key 不一樣**：

```
play('MG_SFX_SpinStart')
  → audioClipMap : clipName -> AudioClip        // AudioClipContainer 餵的
  → playMixerClip(audioClip.name)               // sceneClips : 資產名 -> MixerClip
```

key 填 clipName 的話，那筆設定會**安靜地失效**，clip 退回 `MixerClip` 的預設值
（volume 1、不 loop、無群組）。症狀是「BGM 只響一次」而且沒有任何錯誤訊息。

驗證：BrawlRooster 62 筆裡有 14 筆 clipName 與檔名不同（`MultiHit` vs
`BrawlRooster_FG_SFX_MultiHit`、`wheel_stop` vs `Reel_Stop_3`…），那 14 筆在 json 裡
**只有檔名那個 key**。

推論：**alias 不需要、也不能有自己的 mixer 設定** —— alias 與 target 是同一支音檔，
查設定時走同一個資產名，target 那筆就涵蓋了。`gen_audio_mixer.py` 會主動刪掉
誤加的 alias 設定。

`check_audio.py` 會抓「key 是 clipName 而不是資產名」並報錯。

## 規則 2：clip 欄位

| 欄位 | 意義 | 產生器怎麼決定 |
|---|---|---|
| `listKey` | 要跟 `AudioClipContainer` 餵進來的一致 | 固定 `"AudioMixer"` |
| `volume` | 0~1 | **一律 1**。規格的「強度」是音色設計（混音時就做進音檔），不是播放音量 |
| `loop` | `-1` 無限、`0` 不循環、`n` 播 n 次 | 規格 LOOP 欄 `O` → `-1` |
| `fadeIn` / `fadeInTime` | 淡入（秒，會被夾在音檔長度內） | 預設 false/0；要 crossFade 才設 |
| `fadeOut` / `fadeOutTime` | 淡出 | 同上 |
| `limit` / `limitType` | 同一 clip 最多同時幾個實例；`first` 保留先播的 | 固定 `1` / `"first"` |
| `group` | 群組名，空字串＝不分組 | 音樂（或檔名含 `_BGM_`）→ `"BGM"` |

**音量平衡不要在這裡猜**。正式數值請音效師在遊戲內用 AudioMixer 面板調，調完在
console 執行 `SoundManager.exportAudioMixerJsonFile()` 匯出覆蓋。所以產生器對
**已存在的 json 預設只補新 clip、不覆蓋既有數值**，要重設才加 `--overwrite`。

## 規則 3：Duck —— 彈窗不該自己處理 BGM

大獎彈窗、結算面板**不要在程式裡去 pause / stop BGM**。用 `Duck` 讓 mixer 自己壓：

```jsonc
"Duck": {
  "WIN": { "BGM": {"volCut": -90, "begUnduck": 100, "unduckTime": 1} }
}
```

讀法：**`WIN` 群組有 clip 在播的時候，把 `BGM` 群組壓低。**

| 欄位 | 單位／語意 |
|---|---|
| `volCut` | **dB**（`getVolumeFromDb()`）。`-90` ≈ 靜音、`-5` ≈ 稍微讓路 |
| `begUnduck` | **觸發音自己的播放進度百分比**。進度小於它就維持壓低；到了才開始淡回 |
| `unduckTime` | 淡回秒數 |

所以 `-90 / 100 / 1` = 「大獎音樂播放全程 BGM 靜音，播完（100%）後用 1 秒淡回」。

實作在 `AudioMixerStructure.DuckedGroup`，由 `SoundManager.updateDuckVolume()`
每幀依「正在播的 clip 的 group」觸發。

## 規則 4：crossFade 要先設 fade 秒數

`playMusic(key, {isCrossFade: true})` 的行為是 `fadeIn(新)` + `fadeOut(舊)`，
並在 `fadeOutTime` 毫秒後才 `stopMusic(舊)`。

**fade 秒數是 0 的話等於硬切**，而且 `SoundManager.playMusic` 那段程式碼上方就寫著
`//TODO: 修正 未設定漸變時造成的音樂播放音量異常`。要用 crossFade 換曲（例如 FG BGM
分級），先在 overrides 給那幾支 BGM 設 `fadeIn/fadeOut` 與秒數（0.5 秒是實測堪用值）。

---

## 群組配置樣板（BrawlRooster / WildFrontier 相同）

```jsonc
"groups": {
  "WIN":     {"clips": ["<大獎音樂>", "<FG宣告面板音樂>", "<FG結算音樂>"]},
  "WIN_OUT": {"clips": ["<大獎 Out>", "<結算 Out>"]},
  "line":    {"clips": ["<滾分>", "<滾分結算>"]}
},
"duck": {
  "WIN":     {"BGM": {"volCut": -90, "begUnduck": 100, "unduckTime": 1}},
  "WIN_OUT": {"BGM": {"volCut": -90, "begUnduck": 88,  "unduckTime": 0.1}},
  "line":    {"BGM": {"volCut": -5,  "begUnduck": 40,  "unduckTime": 0.1}}
}
```

| 群組 | 放什麼 | 為什麼 |
|---|---|---|
| `BGM` | MG / FG 的背景音樂 | 被壓的對象。產生器自動歸類，不用手寫 |
| `WIN` | **有旋律**的大獎／面板／結算音樂 | 疊在 BGM 上會混濁，播放全程要靜音 BGM |
| `WIN_OUT` | 那些音樂的收尾音 | 很短，讓 BGM 在它快播完（88%）時就開始淡回，銜接才順 |
| `line` | 跑馬燈滾分 | 只降 5 dB 讓數字聲出得來，不是靜音 |
| （空字串） | 其餘音效 | 不影響 BGM |

**判準是「有沒有旋律」**（規格表的「旋律」欄 O/X），不是「是不是大獎」。
無旋律的版本要留在 BGM 之上，例如 retrigger 用的無音樂版宣告面板
（`MG_SFX_Board_re`）就**不該**進 `WIN`，否則 FG BGM 會被它壓掉。

## 怎麼改

全部寫在 `audio_data/audio_overrides.json`，改完重跑：

```bash
python <skill>/scripts/gen_audio_mixer.py --apply --overwrite
```

```jsonc
{
  "clips":   { "<clip>": {"loop": 0, "fadeIn": true, "fadeInTime": 0.5, "_why": "…"} },
  "aliases": { "wheel_stop": {"target": "MG_SFX_ReelStop_1", "_why": "…"} },
  "groups":  { "WIN": {"clips": ["…"], "volume": 1, "limit": 0, "limitType": "first"} },
  "duck":    { "WIN": {"BGM": {"volCut": -90, "begUnduck": 100, "unduckTime": 1}} }
}
```

- `clips` 的 key 可以寫資產名或 clipName，兩種都認
- `groups` 裡的 `clips` 只是歸屬清單，不會寫進 json 的 `Group` 區
- `_` 開頭的欄位是註解，不會寫進 json —— **偏離規格時一定要寫 `_why`**
