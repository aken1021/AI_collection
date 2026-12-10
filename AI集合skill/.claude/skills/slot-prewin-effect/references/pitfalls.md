# 聽牌製作踩過的坑

每一條都是 WildFrontier 實際發生、浪費過一輪以上的問題。格式：症狀 → 原因 → 怎麼查 → 怎麼做。

## 1. 覆寫了遊戲層子類別，但完全沒效果

- **症狀**：在 `GXXXX_Wheel.rotateMove` 寫了減速，使用者回報「沒有由快變慢的感覺」。
- **原因**：`WheelBlock.prefab` 上 6 個轉輪掛的是底層 `SlotModule/Wheel/Wheel.ts`。`GXXXX_Wheel` 雖然存在，但沒掛在任何節點上（連它的 `init` 依 rowConfig 設輪高那段也從沒執行過）。
- **怎麼查**：`scripts/inspect_wheel_setup.js` 的第一段輸出。手動比對的話：prefab 裡 `__type__` 是 23 碼的壓縮 uuid，前 5 碼等於腳本 `.ts.meta` 裡 uuid 的前 5 碼。
- **怎麼做**：改從一定有掛的 Controller 下手（覆寫 `fixedUpdate`）。不要順手把轉輪元件換成遊戲層子類別：換了以後子類別的 `init` 等覆寫會一起生效，連帶影響很大，要先跟使用者確認。

## 2. 「由快變慢」做了但看不出來

- **原因 A**：用了 quadOut。速度在前 0.3 秒就降掉大半，看起來跟底層「一幀切速」差不多。改用 smoothstep，並在前段維持原速。
- **原因 B**：快和慢的差距太小（60 → 25）。最低速度要壓到個位數（例如 6）才明顯。
- **原因 C**：程式根本沒執行，見第 1 點。

## 3. 改一般轉速後，聽牌先「頓一下」或「先加速」

- **原因**：聽牌的起始或峰值速度寫死成數字（例如峰值 60），一般轉速改成 40 或 30 後，聽牌一開始就會先減速或先加速。
- **怎麼做**：`prewinStartSpeed` 和 `prewinPeakSpeed` 預設給 0，代表「沿用進聽牌前的速度」。

## 4. 速度調太高會跳格、閃爍

- 每個 fixed step 最多只換一張圖（`checkOverSymbolChangingPos` 一次只判斷一次）。速度 ≥ 圖距時，位移就會追不上換圖。
- turbo 在 Normal 模式會再乘 `fastSpinSpeedMultiple`（WildFrontier 是 1.5）。舊設定 60 × 1.5 = 90，剛好等於圖距。
- 圖距用 `wheel.rotationDistance` 取，或看腳本最後一段輸出的建議上限。

## 5. Cocos MCP 改場景的坑

- **巢狀欄位**：`component_set_component_property` 不支援 `list.0.field` 這種路徑。要用 `node_set_node_property`，property 填 `__comps__.<元件 index>.wheelRotateInfoList.<i>.wheelRotateSpeed`。元件 index 可以從 `component_get_components` 的順序看出來。
- **改 `.ts` 會讓場景重新載入**：Editor 重新編譯後，會從場景檔重新載入，還沒存檔的 MCP 修改會被蓋回舊值。之後存檔，存進去的就是舊值。
- **存檔回報 success 不代表有寫檔**：`query_scene_dirty` 可能一直回 clean，存檔就被略過。改成跟記憶體裡相同的值、或用 snapshot、undo recording，都沒辦法把場景標成有變更。
- **新加的 `@property` 一旦場景被存過，就會被序列化**：存下的是當時 Editor 編譯版本的預設值，之後再改程式預設值不會生效。WildFrontier 的縮放時間因此卡在 0.8／0.2 秒很久，使用者在預覽看到的一直不是他調的數字。
- **先確認 Editor 開的是哪個場景**：Editor 重開後可能停在 `scene-2d`（預設空場景）。這時對舊 uuid 做 `set-property` 會回報 success，但實際上什麼都沒改。用 `scene_get_current_scene` 確認；必要時用 `scene_open_scene` 打開遊戲場景，再用 `node_find_node_by_name` 重新取 uuid（場景改過後節點 uuid 可能會變）。
- **固定流程**：改完所有 `.ts` → 等 Editor 編譯完 → MCP 改場景值 → 存檔 → 讀場景檔確認數值和修改時間（或重跑 `inspect_wheel_setup.js`）。真的存不進去，就請使用者在 Inspector 手動改一下該欄位再按 Ctrl+S。

## 6. 瀏覽器預覽黑畫面：`Can not find class 'cc.animation.AnimationController'`

- **症狀**：Editor 內預覽正常；瀏覽器預覽（測試大廳 → localhost:7456）黑畫面，Console 依序出現：
  - `Can not find class 'cc.animation.AnimationController'`
  - `SlotUI.prefab is invalid ... reading '__prefab'`
  - `deserializeAsset ... setting '_uuid'`
  - `isConnectServer` 改成 true 或 false 都一樣。
- **原因**：瀏覽器預覽用的引擎是 Creator 安裝目錄裡**所有專案共用**的快取（`C:\ProgramData\cocos\editors\Creator\<版本>\resources\resources\3d\engine\bin\.cache\dev\preview\import-map.json`）。它被某次以「Marionette 關閉」的設定重新產生後，會把 `marionette/runtime-exports.js` 導向 `index-empty.js`。下 bar 的 `SlotUI.prefab` 用到 AnimationController，於是整個 prefab 失效。常見觸發情境是開過或預覽過另一個沒開 Marionette 的專案。另外本專案的打包設定（`profiles/v2/packages/builder.json` 的 `engineModulesConfigKey`）本來就指向一組沒開 Marionette 的設定。
- **怎麼查**：
  - 在預覽頁 Console 執行 `!!cc.js.getClassByName('cc.animation.AnimationController')`，回傳 false 就是這個問題。
  - 或在上述 `import-map.json` 裡 grep `index-empty`。
- **怎麼做**：在 Editor 的「專案設定 → 功能裁剪」確認選的是預設那組設定，把 Marionette 取消勾選、存檔，再勾回來、存檔，強制重新編譯預覽引擎；不行就重開 Editor。這跟聽牌程式無關，不要去改程式。

## 7. 聽牌相關的既有邏輯不要蓋掉

- 遊戲層的 `showPrewin`/`hidePrewin` 通常已經有 Scatter 聽牌 Loop 的邏輯（`_prewinPlaying`、`_loopingCells`、`buildScatterMap`、等停輪動畫播完才開 Loop）。新功能要合併進去，順序是：先變速，再縮放，最後才是既有的 Scatter 邏輯。
- 動到 Scatter 前，先讀 `llm-wiki/llmwiki/07_rules/rule__scatter_layers_and_owners.md`：同一格有兩套系統、五種顯示物件。
- `showPrewin` 裡可能有 `if (!hasNew) return;` 這類提早 return，新加的程式要放在它**之前**。

## 8. 使用者說「好像沒變」的排查順序

1. 預覽有沒有重新整理？
2. 場景檔裡實際的值對不對？重跑 `inspect_wheel_setup.js`。
3. 是不是肉眼本來就看不出差別？先給極端值確認有生效，再往回調。
4. 程式有沒有執行？見第 1 點；必要時埋 log 請使用者跑一次，事後要移除。
