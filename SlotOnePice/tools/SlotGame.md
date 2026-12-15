# SlotOnePice 本機試玩

使用 Cocos Creator 3.8.8 開啟 `assets/Game/Scene/Scene_Game_SlotOnePice.scene`，預覽「目前場景」。按下方 **SPIN** 或空白鍵開始；長按 SPIN 約 0.5 秒會彈出自動轉選單（20 手／50 手／無限），自動轉中 SPIN 變成「停止」，點一下或按空白鍵即停止。操作介面在執行時建立，因此編輯器的靜態場景不會顯示 SPIN。

## 已實作規則

- 3 輪 × 4 列，停輪依左到右完成；從第 1 輪起，第 2、3 輪的同一圖騰都接在前一輪的相鄰格（同列或斜對角一列）即中獎（相鄰連線，賠率參考 WildFrontier 3 連值）；Wild 可當任何一般圖騰。Scatter 達三個另計獎；第 1、2 輪都有 Scatter 時第 3 輪聽牌（由快變慢、拉近、亮框）。中獎格在最上層循環放大再縮回，直到下一手 Spin；停輪後角色圖騰數量顯示在血條外側上方。
- 上方左方 Spine 依序是 `Symbol05`（Symbol5）→ `Symbol03` → `Symbol01`，右方依序是 `M1` → `M2` → `M3`；某一方血被扣完，下一手開轉時換下一個角色（補滿 3 格血、淡入），第 3 個之後回到第 1 個。
- 比較停輪盤面雙方目前角色圖騰的數量，較多的一方攻擊另一方一次。數量相同（含兩邊皆零）不攻擊、不扣血。
- 攻擊結果明確區分 `hit` 與 `blocked`：被打中播放 `hit_react`（雙手震開、身體後仰）並扣一格血；防守成功播放 `defend_hit`、不扣血。受擊與扣血對齊出拳命中時間，動作結束回到戰鬥呼吸。
- 每次受到攻擊時自動抽一次：**80% 防守成功、20% 被打中**，左右角色適用相同比例。平手不抽取反應；動畫播放與結算不會重新抽取。
- 防守在計算血量與盤面保證之前決定；即使只剩一格血，防守成功也不會擊敗、插入保證圖騰或轉 Wild。原有一般盤面中獎仍正常計算。
- 三格血歸零當手，先停出被擊敗角色的圖騰，再把該角色所有圖騰轉成 Wild；保證至少一筆含該列的 Wild 連線中獎。建立保證盤面時保留攻擊方的數量優勢，畫面數量與攻擊方向一致。
- 零血保留到當手報獎完成，下一手開始恢復三格血。
- Big / Mega / Super Win 分別用 **M3 / M2 / M1 靜態圖**。點擊報獎畫面或按空白鍵可跳過，逾時也會自動關閉。
- 初始 1,000 試玩點數，每手押注 10，開始扣押注、報獎完成後入帳；旋轉途中防止重複下注。停用遊戲元件時取消未完成交易並退回押注。

這是本機試玩，使用專案自行建立的 `assets/SlotModule`，未連線真實服務。派彩、權重與 5 / 10 / 18 倍報獎門檻為暫用設定，集中在 `assets/SlotModule/SlotRules.ts`。防守機率為同檔案的 `DEFAULT_DEFENSE_PROBABILITY = 0.8`，修改後重新整理預覽即可套用。

## 驗證

```powershell
node tools/test-slot-game.cjs
node tools/test-battle-actions.cjs
python tools/validate_battle_spine.py
node 'C:/ProgramData/cocos/editors/Creator/3.8.8/resources/app.asar.unpacked/node_modules/typescript/bin/tsc' --noEmit -p tools/tsconfig.slot-game.json --pretty false
```

核心測試涵蓋 5,000 手固定命中及 5,000 手自動戰鬥模擬、80% 機率邊界、雙方攻擊與防守免傷、殘血防守後再受擊、平手不抽反應、擊敗保證圖騰轉 Wild 中獎、血量恢復、Wild 替代、Scatter、報獎門檻、重複結算防護及取消退款。演出測試以實際遊戲核心的自動結果驗證雙方防守／受擊動畫選擇、命中時點與血量同步；Spine 驗證檢查四個動作與場景引用。

預覽限定提供 `globalThis.__slotGame.snapshot()`、`spin(board?, battle?)`、`setSpeed(1)`、`autoSpin(20)`／`stopAutoSpin()`／`openAutoMenu()`；盤面格式為三個陣列，每個陣列四格，由上到下。`battle.defending` 可指定當手成功防守的角色（`player`＝左方 Symbol5、`opponent`＝右方 M1），例如 `spin(board, { defending: ['opponent'] })`，明確指定空陣列則固定命中。未指定時自動依 80%／20% 隨機判定，正常 SPIN 按鈕與空白鍵會走此流程。結果 `attacks[].outcome` 記錄 `hit`／`blocked`，演出直接依此播放；`snapshot().defenseProbability` 可確認目前機率。正式建置不會掛出此測試入口。重新整理預覽會重設試玩點數與血量。

`tools/setup_slot_game.py` 可透過本機 Cocos MCP 重做接線，保留現有場景與美術；場景與 `.meta` 由編輯器管理。

實際預覽、動畫節奏及觸控效果由使用者自行測試；本次自動驗證已完成核心規則、遊戲腳本型別及場景保存接線。
