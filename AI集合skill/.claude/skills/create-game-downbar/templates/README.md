# 巢狀 SlotUI.prefab 樣板

```
SlotUI.nested.prefab        ← 樣板本體（乾淨的巢狀實例，沒有任何一台機的客製痕跡）
SlotUI.nested.source.json   ← 來源資訊：取自哪個 SlotCommon commit、來源 prefab 的 md5
```

## 這是什麼

`GameDownBar/Prefab/SlotUI.prefab` 的內容幾乎完全由 SlotCommon 的來源 prefab 決定，
跟哪一台機無關（原理見 `../references/nested-prefab.md`）。
所以「在編輯器裡手拖」這件事只要做一次，之後都用
`make_nested_prefab.py` 從這份樣板複製。

## 樣板保持「原味」，不要把每台機都要做的調整烤進來

樣板只放「SlotCommon 實例的骨架」，不放任何行為調整
（例如關掉預設底圖那 5 個 `cc.Sprite`）。那些交給 `set_downbar_bg.py` 用腳本寫。

理由：樣板是綁 SlotCommon 版本的，升版就得重拖一份。烤進樣板的調整在那一刻
**會靜悄悄消失**（沒有錯誤、沒有警告，只是預設底圖又出現了），而重拖的人最不可能
記得那 5 個開關。寫成腳本步驟的話，每次執行都會列出「已是正確值」，看得見也驗得到。

## 什麼時候要重做

**SlotCommon 升版、來源 `SlotUI.prefab` 內容變了的時候。**
`fileId` 會變 → 樣板裡的 override 全部對不上 → `make_nested_prefab.py` 會擋下來，
並印出樣板取自哪個 commit、本專案現在是哪個 commit。

重做步驟（照 SKILL.md 步驟 5）：

1. 在**目前這個專案**的編輯器裡手拖一份（空節點 `SlotUI` ← 塞來源 prefab 實例 ← 拖進資料夾）。
2. 關掉編輯器。
3. ```bash
   python ../scripts/make_nested_prefab.py --seed <剛拖出來的.prefab> --apply
   ```
   `--seed` 會清掉：換過的圖（SpriteFrame override）、spin 參數、`localID` 已失效的死 override，
   並把展開的 `SpinButtonLoader` 三個欄位清空。報告會列出「保留的其他 override」——
   乾淨的樣板理想上只剩 `_name`，如果列出一堆 `_lpos` / `_contentSize` / `_active`，
   表示那份是別人調過版面的成品，最好重拖一份沒動過的。
4. 把 `SlotUI.nested.prefab` 與 `SlotUI.nested.source.json` 一起 commit。

## 沒有樣板的專案

第一次在某個專案用這個 skill、又還沒有樣板時，就是上面那三步。
**不要從別的專案直接複製樣板過來** —— SlotCommon 版本不同就會全部失效，
腳本的驗證會擋，但別浪費時間。
