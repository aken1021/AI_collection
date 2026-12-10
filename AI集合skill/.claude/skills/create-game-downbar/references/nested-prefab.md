# 巢狀 SlotUI.prefab 裡面到底裝了什麼

（Cocos Creator 3.8.8 實測，樣本：`Slot_Client_BrawlRooster/assets/Bundle/GameDownBar/Prefab/SlotUI.prefab`，
733 KB、1941 個物件。）

## 它不是「整棵樹的副本」

常見的誤解是「Cocos 把整棵實例樹序列化進去了，所以檔案很大、不能手動處理」。實際拆開來看：

- 從外層節點 `#1`（`SlotUI`）**可達的節點只有 2 個**：外層 `SlotUI`，
  以及它底下那個實例 stub `#2`（`{"__type__": "cc.Node", "_parent": {"__id__": 1}, "_prefab": …}`，
  連 `_children` / `_components` 都沒有）。整棵下 bar 的樹是**載入時**從來源 prefab 展開的。
- 檔案裡那 1900 多個物件是：
  | 類別 | 數量 | 作用 |
  |---|---|---|
  | `CCPropertyOverrideInfo` | 41 | 「這台機把某個屬性改成 X」——換過的圖、位置微調、spin 參數 |
  | `cc.TargetOverrideInfo` | 58 | 「實例裡某個元件的節點引用要指到誰」 |
  | `cc.TargetInfo` | 138 | 上面兩者的目標位址（`localID` = 來源 prefab 內的 `fileId`） |
  | 空的 `cc.Node`（只有 `__type__`） | ~140 | `TargetOverrideInfo` 的佔位目標 |
  | 被 mount 進來的子樹 | 其餘 | 例如 `AutoSpinPicker`（`_objFlags: 512`），含它自己的元件 |
- 唯一連到 SlotCommon 的線索是 `cc.PrefabInfo.asset.__uuid__`
  = `61c72017-a5d3-4bde-a380-c29b060df84c`（來源 `SlotUI.prefab` 的 uuid，**跨專案穩定**）。

**結論**：這個檔案的內容幾乎完全由「SlotCommon 的來源 prefab」決定，跟哪一台機無關。
所以它可以做成樣板，複製給任何專案用 —— 這就是 `make_nested_prefab.py` 的做法。
`--seed` 會把跟「某一台機」有關的部分（換過的圖、spin 參數、失效的 override）清掉，
留下通用的骨架。

## 但樣板綁 SlotCommon 版本

`localID` 是來源 prefab 裡的 `fileId`，而 **`fileId` 會隨 SlotCommon 升版而變**。實測：

| | SpinButtonLoader 的 `CompPrefabInfo.fileId` |
|---|---|
| `Slot_Client_XBombFiesta`（SlotCommon `5b720e2`） | `eb8J63xOpAI57oThUXEq/d` |
| `Slot_Client_BrawlRooster`（SlotCommon `9c71f1f`） | `b9A1m/tvNPm5kXw4oKI/iS` |

拿 BrawlRooster 的成品當 XBombFiesta 的樣板，會有 8 個 `localID` 對不上，包含
`SpinButtonLoader` 的 `fallbackArtNodes` / `autoCountTemplate` / `stopArtNode` / `startArtNode`
這幾個 targetOverride。**這些欄位在兩個版本都存在，只是 fileId 不同**——
如果無腦把對不上的 override 丟掉，spine 載入失敗時要降級回舊美術的節點引用就沒了
（`SpinButtonLoader.ts` 的 `enableFallbackArt`）。

所以 `make_nested_prefab.py` 的驗證是**硬性擋門**：對不上就不產生檔案，
請人重拖一份、重收樣板。這比產一顆看起來正常、實際上 override 全空的 prefab 安全。

同一個道理，**SlotCommon 升版之後要回頭驗既有的 prefab**：

```bash
python .claude/skills/create-game-downbar/scripts/make_nested_prefab.py --verify
```

override 失效不會報錯、不會當掉，只會「畫面靜悄悄跑回舊圖」。
BrawlRooster 的成品裡就留著一個已經失效的 `eb8J63xOpAI57oThUXEq/d`（升版前的舊 id）。

## 為什麼不從來源 prefab 現算一份

理論上可以讀本專案的來源 prefab，自己算出 stub + PrefabInstance + 所有 targetOverrides
+ mount 子樹。但那等於重寫 Cocos 的實例化序列化邏輯（mount 判斷、`fileId` 配置、
targetOverride 的產生規則），錯了不會當場報錯，只會在遊戲裡少一個引用。
樣板法用「一個版本手拖一次」換掉這個風險，划算得多。
