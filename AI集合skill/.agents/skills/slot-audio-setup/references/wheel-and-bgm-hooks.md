# 場景上可填的音效欄位，以及規格對不上掛點的四個地方

這份是「接完 clip 清單之後」的第二層工作：底層已經有現成掛點的，填欄位就好；
底層掛點做不到規格要求的，就得在遊戲層自己播。**所有修改都在
`assets/Game/Script/G####_*.ts` 或場景欄位，不要改 submodule。**

行號以本專案目前的 submodule commit 為準，改版後請重新確認。

## 一、填欄位就好的（不用寫程式）

這些 `@property` 都是「clip 名稱字串」，用 Cocos MCP 填進場景即可。
留空的行為都在表格最後一欄。

| 元件 | 欄位 | 播什麼 | 留空時 |
|---|---|---|---|
| `MainGameHost` | `mainGameBGM` | MG BGM，由 `MainGameHostBgm.playMainGameBgm()` 用 `playMusic` 播 | 不播 |
| `OpeningController` | `audioName` | 開場 BGM（開場時會把 MG BGM 暫停） | 不播 |
| `WheelBlockController` | `wheelSpinAudioName` | 輪帶開始旋轉音 | 不播 |
| `WheelBlockController` | `wheelStopAudioName` | 停輪音，**init 時廣播給每一輪** | fallback 播保留 key `wheel_stop` |
| `DropModule` | `wheelStopAudioName` | cascade 掉落定位音（每一波播一次） | 不播 |
| `DropModule` | `splitAudioName`／`bingoAudioName` | 分裂／中獎音 | 不播 |
| `WinEffectManager` | `winSoundList[]`：`winType` + `clipName` + `audioFadeOutTime` + `volumeBegin` | 各等級大獎音 | 該等級不播 |
| `JpWinEffectManager` | 同上 | JP 報獎音 | 不播 |

`WinType` 的數值（場景裡是數字）：
`0 NoWin / 1 NormalWin / 2 LightWin / 3 SmallWin / 4 BigWin / 5 MegaWin / 6 SuperWin / 7 SpecialWin`。

> 本專案現況：場景 `winSoundList` 有 3 筆（winType 4/5/6），`clipName` **全是空字串**；
> `WheelBlockController` 與 `DropModule` 的 audio 欄位也都是空的。也就是說停輪音
> 現在走 fallback `wheel_stop`、大獎音完全沒播。

## 二、規格要求 vs 底層掛點：四個對不上的地方

### 1. 六輪要不同的停輪音 —— 單一欄位做不到

`WheelBlockSpin.initImpl()` 把 `host.wheelStopAudioName`（一個字串）
**廣播給 `wheelAry` 每一輪**：

```ts
for (let i = 0; i < host._wheelAmount; i++) {
  if (host.needPlayAudio) host.wheelAry[i].wheelStopAudioName = host.wheelStopAudioName;
}
```

每輪的 `Wheel.playSoundWhenStop()` 才是實際播的地方，它讀的是**自己那輪的**
`wheelStopAudioName`。所以要 `ReelStop_1~6`：在 **init 之後**（這個賦值只在 init 跑一次，
不會每手被蓋回去）從遊戲層逐輪覆寫：

```ts
// G1028_*.ts，拿到 WheelBlockController 之後
wheelCtrl.wheelAry.forEach((w, i) => {
  w.wheelStopAudioName = G1028_Audio.Clips[`MG_SFX_ReelStop_${i + 1}`];
});
```

注意兩件事：`setMute(!needPlayAudio)` 也是在 init 裡設的；急停時底層會呼叫
`setNoStopWheelSound()` 把該輪的停輪音關掉（避免重疊），那是底層行為不要動。

### 2. 補牌掉落要分輪 —— 同樣是單一欄位

`DropModuleDroping` 用 `soundFlag` 讓**每一波掉落只播一次**
`host.wheelStopAudioName`（DropModule 自己那個欄位，跟上面那組是**兩套互不相干的擁有者**，
見 `rule__wheel_stop_animation_single_owner.md`）。規格要 `Drop_1/2/3` 依輪號分三種的話，
要嘛遊戲層在掉落前改那個欄位、要嘛自己在掉落事件上播。

### 3. BGM「Intro 接 Loop」 —— 底層只吃一個 clip 名

`MainGameHost.mainGameBGM` 只有一個欄位，`playMainGameBgm()` 直接
`playMusic(host.mainGameBGM)`。規格要求 Intro（短）播完**無縫**接 Loop（長）時，
底層幫不上，要遊戲層自己做：

- `mainGameBGM` 填 Loop，Intro 自己用 `play()` 疊一層；或
- 用 `setFinishCallback(introId, ...)` 接 Loop（注意 Intro 只有 2~3 秒，
  callback 的延遲會聽得出來）；或
- `playMusic(loop, {isCrossFade: true})` 做交叉淡入

**不要用「等 Intro 秒數」的寫法**：規格長度欄常與實際差一倍以上（用
`probe_audio.py` 量出來的才是真的）。

### 4. FG BGM 分級（x32 / x128 換曲）—— 底層沒有這個概念

規格的條件寫在「需求說明」欄，是**資料條件**（任一手乘倍達到 x32／x128），
不是演出時機。要在遊戲層自己判斷並換曲：

```ts
const id = am.playMusic(key, {isCrossFade: true});  // 換級時 crossFade，別硬切
```

換曲一定要存 `audioId`，離開 FG 時 `stop`；`AwardController` 在 FG 沿用時要自己
`reset()`（CLAUDE.md 既知陷阱 #5），BGM 也同理——沒有人會幫你停。

另外規格的 `BigWinLoop` 是 **Big / Mega / Super 三段串在一個音檔裡**（本專案實測 26.75 秒，
LOOP=X），配三支獨立的 `*_Out`。等級升級時是「同一支音檔繼續往下播」，
不是換 clip；`winSoundList` 三個等級填同一個 `clipName` 會變成**從頭重播**，
要改成只在 BigWin 那一級播、後續等級不重播。這點一定要先跟企劃／音效師確認做法。

## 三、想換掉底層演出的音色：用同名 key 蓋掉

底層寫死的那幾個 key（`wheel_stop`、`win_count_loop`、`win_count_end`、
`trigger_alarm1`）不是禁區 —— 把自己的音檔在 clip 清單裡取成同名，底層播的就是你的音。
這比繞過底層自己播安全得多。做了要在對帳報告寫清楚，否則
`check_audio.py` 的保留 key 警告會讓下一個人以為撞名。
