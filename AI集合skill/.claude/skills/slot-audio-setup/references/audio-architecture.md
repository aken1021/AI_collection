# 音效底層機制（共用模組，只讀不改）

路徑都在 submodule 裡，**不要改**（CLAUDE.md 最高優先規範）。要調整行為一律在
`assets/Game/Script/G####_*.ts` 覆寫。

## 誰負責什麼

| 檔案 | 職責 |
|---|---|
| `CommonModule/Script/Manager/SoundManager.ts` | 唯一入口。singleton，掛在 persist root node 上，也放在 `globalThis.SoundManager` |
| `CommonModule/Script/Manager/AudioTool/AudioEngine.ts` | 包 `cc.AudioSource`，實際播放與實例上限 |
| `.../AudioTool/AudioPool.ts` | 播放實例池 |
| `.../AudioTool/AudioMixerStructure.ts` | `MixerClip` / `MixerGroup` / `MixerDuck` / `PlayingInfo` —— mixer json 的欄位語意都在這 |
| `.../AudioTool/AudioMixerFileLoader.ts` | 掛在場景節點上，`onLoad` 後 0.5 秒把 `JsonAsset` 餵給 SoundManager |
| `.../AudioTool/ClipLoader.ts` | 另一種餵 clip 的方式（子類別自己提供 clipsSource），本流程不用 |
| `CommonModule/Script/Audio/AudioClipContainer.ts` | 場景／prefab 上的 `clipName ↔ AudioClip` 清單，`start()` 時餵給 SoundManager |
| `SlotModule/Host/MainGameHostBgm.ts` | MG BGM 的 play / fadeOut / pause / resume / stop |

取用一律透過 mediator：`SlotGameMediator.instance.audioManager`（就是 SoundManager 實體）。

## 常用 API

```ts
const am = SlotGameMediator.instance.audioManager;

am.play(key)                       // 找一個閒置頻道播，回傳 audioId（-1 = 失敗）
am.playOn(chID, key, {needOccupy}) // 指定頻道，會擠掉該頻道原本的音
am.playMusic(key, {isCrossFade})   // 音樂頻道，播放中的記在 lastMusic
am.stop(audioIdOrKey)
am.stopMusic(audioId?)
am.pause(id) / am.resume(id)
am.fadeIn(id) / am.fadeOut(id) / am.fade(id, FadeType.None)
am.setFinishCallback(id, cb, priority?)   // 播完的通知
am.getDuration(id)
am.setGroupMute(groupName, mute)
```

**簽章是 `play(audio, options)`**。`options` 只有 `isMute`（`playOn` 多一個
`needOccupy`、`playMusic` 多 `isCrossFade` / `stopAudioID`）。
舊專案裡的 `play(name, false, 1)` 是更早版本的殘留，第 2、3 個參數現在會被忽略 ——
**音量與 loop 一律寫在 AudioMixer json**。

回傳的 `audioId` 對循環音很重要：滾分、聽牌 loop、BGM 都要自己存 id 再 `stop`。

## ⚠️ mixer json 的 key 是「音檔資產名」，不是 clipName

`play(clipName)` 的實際路徑是兩段查表，**用的 key 不一樣**：

```
play('MG_BGM_Loop')
  → getAudioClipByParam('MG_BGM_Loop')   // audioClipMap：clipName -> AudioClip
  → playMixerClip(audioClip.name)        // sceneClips：資產名 -> MixerClip
```

`audioClip.name` 是**音檔的資產名稱**（檔名去掉副檔名）。所以：

- `AudioClipContainer` 的 `clipName` = 程式呼叫用的名字
- **AudioMixer json 的 key = 音檔檔名**

兩者不同時，json 那筆設定會**安靜地失效**，clip 走 `MixerClip` 的預設值
（volume 1、不 loop、無群組）—— 症狀是「BGM 只響一次」而且沒有任何錯誤訊息。
`loadAudioClipList()` 也是用 `audio.name` 建 sceneClips，所以是同一套規則。

參考專案 BrawlRooster 可以驗證這件事：它 62 筆裡有 14 筆 clipName 與檔名不同
（`MultiHit` vs `BrawlRooster_FG_SFX_MultiHit`、`wheel_stop` vs `Reel_Stop_3`…），
那 14 筆在 json 裡**只有檔名那個 key**。

**推論**：alias（同一支音檔掛多個 clipName）不需要、也不能有自己的 mixer 設定 ——
查設定時大家都走同一個資產名。

## AudioMixer json 欄位

> 完整規則（Duck、群組配置、crossFade）見 `audio-mixer-json.md`，這裡只列結構。

```jsonc
{
  "MasterVolume": 1,
  "Clips": {
    "MG_BGM_Loop": {
      "listKey": "AudioMixer",   // 要跟 AudioClipContainer 餵進來的 listKey 一致
      "volume": 0.5,             // 0~1
      "loop": -1,                // -1 無限、0 不循環、n 播 n 次
      "fadeIn": false,
      "fadeInTime": 0,           // 秒，會被夾在音檔長度內
      "fadeOut": false,
      "fadeOutTime": 0,
      "limit": 1,                // 同一 clip 最多同時幾個實例
      "limitType": "first",      // first 保留先播的；last 砍掉先播的
      "group": "BGM"             // 空字串 = 不分組
    }
  },
  "Group": { "BGM": { "volume": 1, "limit": 0, "limitType": "first" } },
  "Duck":  { "<觸發群組>": { "<被壓低的群組>": { "volCut": 0.5, "begUnduck": 80, "unduckTime": 0.3 } } }
}
```

- `Clips` 沒列到的 clip **不是不能播**，而是走 `MixerClip` 的預設值：
  volume 1、不 loop、無群組。BGM 漏列的症狀就是「只響一次」。
- `Duck` 是「某群組在播時把另一群組壓低」，報獎蓋掉 BGM 就用這個，不要去改 BGM 的 volume。
- 這份 json 可以從遊戲內匯出：console 執行
  `SoundManager.exportAudioMixerJsonFile()`，會下載成 `AudioMixer.json`（依 `listKey` 命名）。
  音效師在面板調完之後用這個匯出回寫最準。

## bundle 載入路徑

`assets/Common/Script/LoadingPageManager.ts` 的 `loadAudioBundle()` 寫死兩個名字：

| 寫死的東西 | 位置 |
|---|---|
| bundle 名 `GameAudio` | `LoadingPageManager.ts` 的 `bundleName` |
| prefab 路徑 `Prefab/AudioClipList` | 同一個函式 |

所以資料夾一定要叫 `GameAudio`、prefab 一定要是 `Prefab/AudioClipList.prefab`，
而且目錄 `.meta` 的 `userData.isBundle` 要是 `true`。

BGM 若要早於 bundle 就位，做法是把音樂檔放 `assets/Game/game/Sound/`（隨場景載）
並在場景上另掛一顆 `AudioClipContainer` —— 參考專案 BrawlRooster 就是這樣，
場景那顆只放 `MG_bgm` / `FG_bgm` / `OpeningBgm` 三筆。

## 底層寫死的保留 clip key

這些 key 由共用模組自己呼叫，遊戲層拿去當別的用途會被搶著播：

| key | 誰在播 |
|---|---|
| `wheel_stop` | `SlotModule/Wheel/Wheel.ts`（`wheelStopAudioName` 沒填時的 fallback） |
| `trigger_alarm1` | `SlotModule/Award/AwardController.ts` |
| `win_count_loop` / `win_count_end` | `SlotModule/Award/WinEffectManager.ts` 滾分 |
| `SLOT_setting` 等 `SLOT_*` / `CM_*` | `SlotCommon/.../SlotUIBtn.ts` 下 bar 按鈕 |

反過來說：**想沿用底層演出又要換音色，最省事的做法就是用同名 key 蓋掉**
（把自己的音檔取名 `win_count_loop` 放進清單）。這是刻意的，不是 bug；
但要在報告裡寫清楚，不然下一個人會以為撞名了。

共用音檔本體放在 `SlotModule/Resources/Audio/`、
`SlotCommon/Components/SlotDownBar/Audio/`、`assets/resources/Common/Audio/`。

## 共用音清單為什麼一堆空的

`GameAudio/Prefab/CommonAudioClipContainer.prefab` 有 60 筆，
但參考專案 BrawlRooster 裡也只有 19 筆真的接了音檔，其餘 41 筆是空的 ——
那些名字（`line_win1_v01`、`Lobby_JP`、`CM_AutoSpin`…）只是先佔位，
音檔由平台或其他 bundle 提供、或這台根本不播。**照搬過來看到一堆空欄位是正常的**，
不需要去補；只有這台真的要播的才接。
