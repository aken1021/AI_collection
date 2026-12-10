# 聽牌壓暗＋黑張底：踩過的坑

全部是 WildFrontier（G1028）2026-10-08 實作時實際遇到的。格式：症狀 → 原因 → 怎麼做。

## 1. 以為 WheelMaskController 已經在聽牌時運作

- **症狀**：使用者問「聽牌時有用 WheelMaskController 把不需要的 symbol 打黑嗎？」——答案是沒有。
- **原因**：`WheelMaskController` 唯一的入口是 `AwardSet.showWheelMask()`／`hideWheelMask()`，呼叫端全在報獎流程（AwardController、AwardBingoFrame、DropSymbolPrefabController、遊戲層 AwardController）。而且整套被 `bingo.useWheelMask` 擋住，WildFrontier 兩份 HostSetting json 都是 false。共用層的 `PrewinController` 只播音效和開特效節點，沒有任何壓暗。
- **怎麼做**：聽牌壓暗要在遊戲層 Controller 自己做。

## 2. 不要靠打開 `useWheelMask` 來做聽牌黑張

- **原因**：它是全域開關，一打開，報獎時 `SymbolShowPrefabController.spawnBingoAnimaPrefab` 的「沒中獎壓黑」分支、`AwardSet.init` 的 spawnMask 全都會啟動，改變報獎行為。
- **另一個原因**：`WheelMaskController.spawnMask(row, col, wheelNode)` 取的是 `wheelNode` **當下**的世界座標。聽牌時後面的輪還在轉，轉輪節點在移動，位置會偏。
- **怎麼做**：只借用它的 `mask` prefab、`maskPool`、節點（圖層），黑張自己 spawn、自己定位、自己開關。`mask`、`maskPool` 都是 public 欄位；`maskArray` 是 protected，不要去碰。

## 3. 黑張位置：要用「靜止位置」

- 轉動時移動的是**轉輪節點**（`wheel.node`），符號在轉輪內的 local 位置不變；轉過換圖點時轉輪跳回原位、換圖。
- 靜止位置 = `wheel.originWheelPos + symbol.node.position × wheel.node.scale`（轉輪父節點座標系），再用 `getNodeSpaceFromOtherNode(maskCtrl.node, wheel.node.parent, restLocal)` 轉到黑張父節點。
- 聽牌期間 GameRoot 會縮放／平移（`slot-prewin-effect` 第 ② 層），但黑張和轉輪都在 GameRoot 底下，用世界座標中轉當下換算就不受影響。

## 4. `setColor` 壓不到停輪動畫

- **原因**：`NodeProperty.setColor(node, c)` 只改**節點本身**的第一個 Sprite／Skeleton／Label。停輪動畫 prefab 的 spine 常掛在子節點上。
- **怎麼做**：用 `node.getComponentsInChildren(UIRenderer)` 逐一改 `color`（Sprite、sp.Skeleton、Label 都是 UIRenderer）。效果等同 setColor。

## 5. 物件池重用把暗色帶到別格

- **症狀風險**：停輪動畫節點被壓暗後還回物件池，下次被取出播別格（甚至下一手）時還是暗的。
- **怎麼做**：
  - 記錄 `renderer → 原色`，**已記過的不重記**（同一個節點被重用後再壓一次，不能把暗色當成原色）。
  - Show 套在 `hideStopAnimaPrefab`（以及任何自己 despawn 的路徑）**之前**呼叫 `undimNode` 還原。
  - `hidePrewin` 的全部還原要涵蓋已還給物件池的節點（照記錄還原，不是只還原畫面上的）。
  - `spinAll` 再保險還原一次並印 error。

## 6. 停輪動畫可能比 showPrewin 晚生

- 輪 W 停下 → `eventSingleWheelStopped` → Show 套 spawn 停輪動畫；同時 `showPrewin(W+1)` 也會被觸發。兩者誰先沒有保證。
- 若 showPrewin 先到，`applyPrewinDim` 只壓到真身，動畫還沒生出來 → 亮的動畫蓋在暗的格子上。
- **怎麼做**：Show 套 `spawnWheelStopAnimaPrefab` 跑完後呼叫 `controller.onStopAnimSpawned(wheelIndex)`，對已壓暗的格子（`_dimmedCells`）補壓。兩種順序都涵蓋。

## 7. Scatter 不壓、也不墊黑張

- Scatter 在聽牌期間播 Loop（Drop 套），而且兩套系統都有上層 offClipping 複本，壓真身 Sprite 壓不到畫面上的那張。使用者也明確要求「已停輪的 Scatter 維持亮」。
- 只改顏色、不動 active，所以完全不會碰到 Scatter 的靜態張開關（`rule__scatter_layers_and_owners.md` 的不變式）。
- 其他專案若有別的符號開了 offClipping（`inspect_dim_mask_setup.js` 第 5 段），那些符號也要比照處理或排除。

## 8. 「其他打暗」的解讀

- 第一版做成「只壓已停輪」，使用者改成「只有聽的那一輪不打暗，其他打暗」。
- 所以還在轉的輪也要壓，而且要**整輪**（含上方緩衝格），否則緩衝格的圖轉進畫面時會亮一張。
- 每次 `showPrewin(w)` 重新套一次：w 還原、其他壓暗。聽牌換輪時，上一個聽牌輪轉為「已停輪」規則，新聽牌輪從「整輪壓暗」還原。

## 9. 黑張 prefab 的兩個隱藏問題

- **圓角**：新建 Sprite 的預設圖是 `default_sprite`（Cocos 內建 40×36 佔位圖，四角透明）。染黑後是圓角黑塊，Simple 拉伸後圓角跟著放大，接縫處四角透出底圖。換成 `default_sprite_splash`（2×2 純白）。
- **尺寸**：WildFrontier 原始 180×180，但一格只有約 120×90 → 大量重疊、超出輪框（黑張不在 WheelBlock 的 cc.Mask 底下，不會被裁切）。
- **各輪間距不一致**（119／123／123／123／124）→ 單一尺寸不可能每個接縫都剛好。半透明黑張重疊處會更深。使用者實際來回試了 120×90 → 125×95 → 122×92 → 123×91 → 124×91 → 125×91。每次回報都附「接縫表」（`inspect_dim_mask_setup.js --sizes`），並提一次「可改成依每輪間距自動設寬」。

## 10. Cocos MCP 改 prefab：`prefab_update_prefab` 是 no-op

- **症狀**：實例化 → 改 UITransform → `prefab_update_prefab` 回 success，但 prefab 檔沒變（mtime 沒動）。
- **原因**：MCP server 送 `apply-prefab` 時傳物件 `{node, prefab}`，3.8 要的是節點 uuid 字串，Editor 安靜略過。
- **可行步驟**：
  1. `sceneAdvanced_query_scene_dirty` 確認遊戲場景是乾淨的
  2. `scene_open_scene("db://assets/.../Mask.prefab")` → 進 prefab 編輯模式
  3. `scene_get_scene_hierarchy` → `should_hide_in_hierarchy` 底下那個就是 prefab 根節點（uuid 每次打開都會變，每次重查）
  4. `component_set_component_property`（`cc.UITransform.contentSize` 用 `size`；`cc.Sprite.spriteFrame` 用 `spriteFrame` + 子資源 uuid `xxx@f9941`）
  5. `scene_save_scene` → **讀 prefab 檔確認值與 mtime**
  6. `scene_open_scene` 打開遊戲場景
- 不要用「實例化到遊戲場景 → update → 刪除」：會把遊戲場景弄髒。萬一做了，刪掉後存檔前先備份場景檔，存完 `cmp` 比對確認內容沒變。

## 11. 改程式的固定順序

- 先改完所有 `.ts` → `npx tsc --noEmit -p . --pretty false | grep 'error TS' | grep '^assets/Game/'` → `project_refresh_assets` → 再做任何場景／prefab 修改。改 `.ts` 會讓 Editor 重載場景，蓋掉未存的 MCP 修改。
- `prewinDimColor` 是新的 `@property`：場景存檔過一次後就被序列化，之後改程式預設值不會生效，要改場景值。
