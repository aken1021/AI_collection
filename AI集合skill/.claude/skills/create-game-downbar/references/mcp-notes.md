# cocos-mcp-server：能做什麼、以及哪一步別再試

現在的流程**不需要 MCP**（腳本自己產生 `.meta`，全程可以在編輯器關閉時跑完）。
這份筆記留著是為了兩件事：一、真的想用 MCP 時知道哪些工具可用；
二、**別再花時間嘗試「用 MCP 把節點存成巢狀 prefab」**。

## 前提

`.mcp.json` 設在 `http://localhost:3000/mcp`，需要 Cocos Editor 開著並啟用該外掛。

⚠️ 一定要先 `project_get_project_info` 確認它連的是「正在做的這個專案」。
一台 Cocos 只開一個專案，而 MCP 連的就是那一台 —— 很容易連到別的 slot 專案
（例如開著參考專案 BrawlRooster），那樣建出來的資產會寫進別人的 repo。

## 實測結果（Cocos 3.8.8）

| 事情 | 工具 | 結果 |
|---|---|---|
| 建資料夾 | `project_create_asset`（`content` 留空＝資料夾） | ✅ 可用 |
| 設 Bundle | `assetAdvanced_save_asset_meta`（整份 meta 字串，`userData.isBundle: true`） | ✅ 可用 |
| 觸發匯入 / 等匯入完成 | `project_refresh_assets`、`project_reimport_asset`、`assetAdvanced_query_asset_db_ready` | ✅ 可用 |
| 放 prefab 實例到場景 | `node_create_node` 帶 `assetPath` | ✅ 可用，`assetUuid` 會正確指向來源 |
| **把節點存成巢狀 prefab** | `prefab_create_prefab`／`scene:create-prefab` | ❌ **辦不到，別再試**（見下） |
| 刪資產 / 刪節點 | `project_delete_asset`、`node_delete_node` | ✅ 可用 |
| **把場景上實例的修改套回 prefab（Apply）** | `prefab_update_prefab` | ❌ **回傳 success 但 prefab 檔完全沒寫**（2026-10-02 實測 MultBoard.prefab，mtime 不變）。請使用者在 Inspector 按「套用到 prefab」 |

## 「把節點存成巢狀 prefab」三種嘗試都失敗

1. **`prefab_create_prefab`（MCP 預設路徑）**：產出**打平且有損**的複製品 ——
   `cc.PrefabInstance` 是 0、沒有來源 uuid（`61c72017-…`）、連 `SpinButtonLoader`
   都沒被複製進去（452 節點 vs 來源 2908 物件）。回傳值帶
   `convertedToPrefabInstance: false` ＋ `节点转换为预制体实例需要更深入的引擎集成支持`。
   它的實作是自己查節點資料再手拼 prefab JSON（`createPrefabWithAssetDB`），不是走編輯器。
2. **編輯器內部 `scene` / `create-prefab` 訊息**：這個 API **存在**（外掛作者說「官方沒有」是錯的），
   簽名在 `app.asar` 的 `PrefabSceneFacade` 裡：`createPrefab(uuid: string, url: string)`。
   但它**不是拖曳那個操作** —— 它是「從節點樹產生一顆全新 prefab」，會把整棵樹重新序列化、
   重新配 `fileId`，外層的巢狀實例連結一律斷掉。實測兩次（子節點分別用
   `node_create_node` 帶 `assetPath` 與 `prefab_instantiate_prefab` 建立）結果**完全一樣**：
   `cc.PrefabInstance` = 5（那是 SlotCommon 內部本來就有的子 prefab）、無來源 uuid、
   `SpinButtonLoader` 的 `fileId` 每次都是新的隨機值。
3. **`debug_execute_script` 不是 eval**：它是去呼叫外掛註冊的 scene script 方法
   （清單見外掛 `package.json` 的 `contributions.scene.methods`），而其中的
   `createPrefabFromNode` 是空殼（原始碼註明「只是一个模拟实现」）。
   MCP 也沒有任何「送任意編輯器訊息」的工具。

所以 MCP 只能幫到「把實例放進場景」那一半，**最後一哩（存成 prefab）必須人在編輯器裡拖**。
誤建了就用 `project_delete_asset` 刪掉重來。

**這也是為什麼改用樣板法**：拖的動作每個 SlotCommon 版本只要做一次，
之後 `make_nested_prefab.py` 從樣板複製，完全不碰編輯器。
