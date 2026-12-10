---
id: rule__spine_animation_callback_binding
title: Spine Animation Callback Binding (SpawnPool 重用節點)
type: rule
source_files:
  - assets/SlotModule/Wheel/SymbolShowPrefabFunctions.ts
  - assets/SlotModule/Wheel/SymbolShowPrefabController.ts
  - assets/CommonModule/Script/UIComponent/SpawnPool.ts
  - assets/Game/Script/G1028_DropSymbolPrefabController.ts
source_cocos:
  - mcp:cocos-creator:debug_search_project_logs(pattern=stopAnim)
  - mcp:cocos-creator:node_find_node_by_name(SymbolShowPrefab)
  - mcp:cocos-creator:component_get_components(qUGDfh1pT11wOVOL1bkLCQ)
last_verified: 2026-08-22
confidence: high
tags: [rule, spine, animation, spawnpool, callback, symbol]
status: verified
---

## Facts

### 節點是重複使用的
- Symbol 的停輪 / StopLoop / Bingo 動畫節點都由 `SpawnPool` 配發。
- `SpawnPool.despawn()` 只做 `node.active = false` 後放回池子，**不重建節點**；節點上 `sp.Skeleton` 的 TrackEntry 與 listener 會原封不動留到下一次 `spawn()`。

### Cocos sp.Skeleton 的 listener 有兩層
| 層級 | API | 作用範圍 |
|------|-----|----------|
| skeleton 層 | `setEndListener` / `setCompleteListener` | 這顆 skeleton 上**任何** TrackEntry 的事件都會打到 |
| TrackEntry 層 | `setTrackEndListener(entry, cb)` / `setTrackCompleteListener(entry, cb)` | 只有**指定那一個** entry 的事件會打到 |

### spine 事件語意（關鍵）
- `complete` = 一次播放結束（loop 動畫則是每播完一輪送一次）。**「動畫播完了」要聽這個。**
- `end` = 該 TrackEntry 被移出 track（被新的 `setAnimation` 中斷、或 `clearTrack`）。非 loop 動畫單純播到尾巴**不保證**會送 `end`。

### 兩個實際踩過的坑（2026-08-22，G1028 狂野邊境）
1. **先掛 skeleton 層 listener 再 `setAnimation`** → 新的 `setAnimation` 會中斷池中節點殘留的上一個 TrackEntry，那顆舊 entry 的 `end` 在**下一幀**送出，打到剛掛上去的 callback。
   - 表現：停輪動畫才剛播就被判定「播完」，底圖（靜態張）提早打開，疊在還在播的動畫底下。
   - 特徵：**第一手正常**（節點是新 `instantiate` 的，沒有殘留 entry），**第二手起每一格必中**。
2. **拿 `end` 當「播完」訊號** → 非 loop 動畫自然播完時 `end` 不一定來，callback 永遠不觸發。
   - 表現：動畫節點沒被回收（卡在最後一格），被它關掉的靜態張也永遠沒補開（該格留白）。
   - 特徵：只有「剛好被別的流程中斷」的那幾格會正常收尾，所以看起來是「**有些**格子沒收」。

### 現行正確寫法（`playAnimation()`）
1. `setAnimation()` **之前**先 `setEndListener(null)` / `setCompleteListener(null)`，清掉池中節點殘留的 skeleton 層 listener。
2. `setAnimation()` 取得本次的 `entry`。
3. listener 只掛在這個 `entry` 上：
   - 非 loop → `setTrackCompleteListener(entry, cb)`。
   - loop → `complete` 重播並把 listener 交棒給新 entry，`callBack` 等 `setTrackEndListener` 送出。
4. `setAnimation()` 回 `null`（spine 沒有這支動畫）→ 直接補呼叫 callback，否則呼叫端會永遠等下去。
5. 用 `fired` 旗標確保 callback 只進一次。

### 同一套模式的正確參考實作
`G1028_DropSymbolPrefabController.spawnAnimation()` 一直是對的，可作範本：
- `spawn` 後第一件事就是 `skeleton.setCompleteListener(null)` 清掉殘留。
- 用 `setCompleteListener` 而非 `end` 判定播完。
- 額外掛 `scheduleOnce(finishStop, duration + 0.1)` 當保險，即使事件沒來也會還原靜態張。
- 用 `capturedInfo.anim !== capturedNode` 判斷「這顆是不是還是我的」，避免誤殺被別人重新 spawn 走的節點。

## Inference
- 任何「從 pool 取出的 spine 節點 + 完成回呼」組合都適用本規則，不限停輪動畫；Bingo / Split / 換牌表演同理。
- 只要回呼負責「補開被自己關掉的顯示物件」，就應該再加一層時間保險（`scheduleOnce(duration + ε)`），因為 spine 事件在節點被中途關閉時可能整個不來。

## Related
- `07_rules/rule__wheel_stop_animation_single_owner.md`
- `05_events/event__single_wheel_stopped.md`
- `04_components/component__wheel_scene_structure.md`

## Open Questions
- `playAnimation()` 的 `skipListener=true` 分支目前全專案無呼叫端；若日後啟用，需確認外部自行掛的 listener 也遵守「綁 TrackEntry、非 loop 用 complete」。
