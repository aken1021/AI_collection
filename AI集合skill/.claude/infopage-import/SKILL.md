---
name: infopage-import
description: 把 GameInfo 工具網頁（https://cautious-disco-ee3yko3.pages.github.io/）匯出的 info 頁 zip 寫進遊戲專案的 gameInfo 資料夾，接著（可選）yarn、yarn dev 預覽、yarn build 檢查，最後只 commit gameInfo/。取代工具網頁上的【寫入遊戲專案】，不需要開網頁、不需要 GitHub 權限；寫入那段只用 Windows 內建的 PowerShell，沒有 Node.js 也能做。模式有新專案／更新（同名覆蓋、其他保留）／砍掉重練（只清 gameInfo 裡面、先備份）。使用者說「把 info zip 寫入遊戲專案」「寫入遊戲專案」「工具匯出的 zip 放進專案」「info 頁 zip 匯入專案」「同事給的 info zip 幫我放進去」「寫入遊戲專案完成了，幫我跑後續」時用這個。只想疊加複製舊的 info 資料夾用 slot-info-folder-import；要轉檔、build 並部署到 gameInfo 根目錄用 update-info-page。回覆一律使用繁體中文。
---

# 寫入遊戲專案（info 頁 zip → gameInfo → 預覽 → commit）

給「負責把 zip 放進專案」的人用。編輯 info 頁的人用 GameInfo 工具匯出 zip，交給你；你用這個 skill 把 zip 放進遊戲專案並 commit。

全程用繁體中文回報，每一步做完簡短說結果再往下。

## 鐵則

- **刪除只會發生在【砍掉重練】，而且只刪 gameInfo 資料夾「裡面」的東西。** gameInfo 外面（assets、共用模組、Plugin、settings…）一律不動，也不准用其他指令去刪。
- 寫入與刪除只透過本 skill 附的腳本 `scripts/info-write.ps1` 做，不要自己用 Copy-Item / Remove-Item / rm 另外搬檔或刪檔。腳本已有防呆：資料夾名稱必須是 gameInfo、裡面不能有遊戲專案根目錄的特徵，刪之前會再檢查一次。
- **任何要使用者回答或選擇的地方，一律跳選項卡（AskUserQuestion）**，不要只在訊息裡寫「請輸入…」「要不要…？」然後等使用者打字——使用者看不出現在在等他。要使用者輸入文字（路徑、commit 訊息）時，也用選項卡，請他在選項卡最後的「其他」欄位輸入。
- 【砍掉重練】一定要**使用者在第 4 步最後的確認選項卡親自按下「🔴 確定砍掉重練（會刪檔）」**才能執行。前面選模式時選了砍掉重練不算確認；不能由你代選，也不能因為使用者在對話裡說過「砍掉重練」就跳過確認卡。腳本的 `-ConfirmWord 砍掉重練` 由你在使用者按下確認後帶入。
- 不 push。commit 前先問，而且只 commit `gameInfo/`。
- 每一步發現異常（腳本報錯、檔案寫入失敗、dev server 起不來、build 有 error）就停下來回報，不要跳過或硬做下去。

## 腳本怎麼跑

腳本在本 skill 資料夾的 `scripts/info-write.ps1`。skill 載入時會給 base directory，路徑用它組。一律這樣呼叫（Bash 或 PowerShell 工具都可以；`-ExecutionPolicy Bypass` 只對這一次有效，避開公司電腦預設禁止執行 .ps1 的設定）：

```
powershell -NoProfile -ExecutionPolicy Bypass -File "<skill 資料夾>/scripts/info-write.ps1" -Zip "<zip>" -Target "<專案根目錄或 gameInfo>" -Out "<暫存資料夾>/info-write-analyze.json"
```

- 加 `-Action apply -Mode update|replace|new` 就是寫入。其他選項見腳本開頭的說明。
- 結果寫在 `-Out` 指定的 JSON（UTF-8），用 Read 讀，不要從終端機輸出解析中文。
- `-Out` 放在暫存資料夾（有 scratchpad 就放那裡），**不要放進遊戲專案裡**。
- 腳本跑的時候會印進度，資料夾很大時要等幾秒到幾十秒。

## 步驟

### 0. 先確認手上有工具匯出的 zip（一定要使用者按確認才開始）

在做任何事之前（不跑腳本、不讀專案、不問路徑），先告訴使用者：

> 這個流程要先拿到從 GameInfo 工具網頁 **https://cautious-disco-ee3yko3.pages.github.io/** 匯出的 zip 檔（工具上方按鈕【匯出專案 zip】產生的那個檔），才可以開始。
> 這個 zip 通常是**編導或 client 同事**用工具編輯 info 頁後匯出給你的；你自己沒有這個網頁的權限也沒關係，拿到 zip 就好。

接著用選項問：
- **已經拿到 zip，開始**：繼續第 1 步。
- **還沒有**：停下來，提示使用者：這個檔案通常從**編導或 client 同事**那裡取得，請先跟他們拿工具匯出的 zip，拿到後再叫這個 skill。不要往下做。

使用者按下「已經拿到 zip，開始」之前，一律不往下做。

### 1. 選 zip 和專案位置（選項卡：點候選、按鈕開選檔視窗、或輸入路徑）

**一律先跳選項卡**，選檔視窗只在使用者按了「📂 開選檔視窗，用滑鼠點選」才開，不要自己先開。

使用者在對話裡已經給了路徑，就直接用，跳過這一步。沒給的話，**先選 zip、再選專案**，兩個都照下面做。

**會記住上一次選的路徑**（存在這台電腦的 `%LOCALAPPDATA%\infopage-import\last.json`，每個 Windows 使用者各一份）：候選清單第一個放上次用的；選檔視窗也會停在上次的位置。用選檔視窗選的會自動記住；點候選或輸入路徑的，檢查沒問題後要自己記一次：
```
powershell -NoProfile -ExecutionPolicy Bypass -File "<skill 資料夾>/scripts/pick.ps1" -Kind zip -Remember "<zip 路徑>" -Out "<暫存資料夾>/remember.json"
powershell -NoProfile -ExecutionPolicy Bypass -File "<skill 資料夾>/scripts/pick.ps1" -Kind folder -Remember "<專案路徑>" -Out "<暫存資料夾>/remember.json"
```

**A. 列候選**

```
powershell -NoProfile -ExecutionPolicy Bypass -File "<skill 資料夾>/scripts/pick.ps1" -Kind zip -Candidates -Out "<暫存資料夾>/cand-zip.json"
powershell -NoProfile -ExecutionPolicy Bypass -File "<skill 資料夾>/scripts/pick.ps1" -Kind folder -Candidates -Out "<暫存資料夾>/cand-folder.json"
```
- zip 的候選：上次用的 zip 排第一，再來是上次那個資料夾、「下載」、桌面裡 60 天內確實是工具匯出（裡面有 `tool-backup/spec.json`）的 zip，最新的在前。
- 專案的候選：上次用的專案排第一，再來是 `G:\AceWin2` 底下的遊戲專案，gameInfo 最近改過的在前。
- 上次用的那一項 `last` 是 true。label 後面加「（上次用的）」。
- 預設每種最多 3 個；要更多加 `-Max 10`。

**B. 用選項卡問**

- 題目寫清楚可以自己輸入，例如：「要用哪個 zip？清單裡沒有的話，請在下方「其他」欄位貼上完整路徑。」
- 選項依序放（選項卡最多 4 個選項）：
  1. **📂 開選檔視窗，用滑鼠點選**：description 寫「直接跳出 Windows 選檔視窗，固定在最上層不會被蓋住、不會自動關閉；不選了就按取消或右上角 X」。選了就照 C 做。
  2. 候選項目，最多 2 個。label 用檔名或資料夾名，上次用的加「（上次用的）」，description 放完整路徑和修改時間。
  3. **看更多候選**：用 `-Max 10` 重列，在訊息裡用編號列出全部（每項一行：編號、名稱、完整路徑、修改時間），再跳一次選項卡：「📂 開選檔視窗」＋前 3 個候選，題目寫「其他候選請在「其他」欄位輸入編號，或貼上完整路徑」。
- 選項卡最後會自動有「其他」，使用者可以直接貼路徑。
- 沒有任何候選時，選項放「📂 開選檔視窗，用滑鼠點選」/「先停下來」，題目寫也可以在「其他」欄位貼上路徑。
- 使用者沒選任何一項就關掉選項卡（回答是 No preference 之類）：停下來，用一句話說明停在選 zip／選專案，請他回覆候選編號、貼路徑或說「開視窗」，不要自己猜。
- 怎麼取得路徑（題目或訊息裡簡短提示）：在檔案總管選取 zip 或資料夾 → 按右鍵選「複製路徑」（或 Ctrl+Shift+C）→ 貼到「其他」欄位。
- 使用者貼的路徑頭尾有引號（`"..."`）或空白，先去掉再用。

**C. 使用者按了「📂 開選檔視窗」**

- 開之前先說一句：「大約 3 秒後會直接跳出 Windows 選檔視窗，會固定在最上層、不會自動關閉。選好就會回到這裡；不選了就按視窗的『取消』或右上角 X。」
- **直接跳選檔視窗**（`-Direct`），不先跳小視窗。選檔視窗固定在最上層，不會被 Claude 或其他視窗蓋住，也**不會自動關閉**。
- 不加 `-Direct` 會先跳一個只有一顆「📂 選擇 zip 檔」按鈕的小視窗、按了才開選檔視窗（舊做法）。使用者明確要求時才用。
- 指令一定要加 `-STA -Direct`，而且**用背景執行（run_in_background）**：視窗不會自動關閉，使用者可能開很久，前景執行會被工具的時間上限中斷、視窗被強制關掉。背景執行後等它結束的通知再讀結果，不要輪詢、不要 sleep 等：
  ```
  powershell -NoProfile -STA -ExecutionPolicy Bypass -File "<skill 資料夾>/scripts/pick.ps1" -Kind zip -Direct -Out "<暫存資料夾>/pick-zip.json"
  powershell -NoProfile -STA -ExecutionPolicy Bypass -File "<skill 資料夾>/scripts/pick.ps1" -Kind folder -Direct -Out "<暫存資料夾>/pick-folder.json"
  ```
  - `-Kind zip`：只顯示 .zip，停在上次那個 zip 的資料夾（第一次用時停在「下載」）。
  - `-Kind folder`：選資料夾，停在上次專案的上一層並預先選好（第一次用時停在 `G:\AceWin2`）。
  - 視窗開著時每 0.15 秒會被釘回最上層，使用者點到別的視窗也不會被蓋住（剛跳出來那一瞬間可能被正在點的視窗蓋住，馬上會拉回來）。
  - 工作列會有一顆「選擇 zip 檔(寫入遊戲專案)」（選專案時是「選擇遊戲專案資料夾(寫入遊戲專案)」）的按鈕，萬一找不到視窗，點它就會叫出來。使用者說找不到視窗時這樣告訴他。
  - `-TimeoutSec <秒>` 可以讓它幾秒沒選完就自動關閉，預設 0 = 不自動關閉。平常不要加。
- 讀結果 JSON 的 `status`：
  - `ok`：用 `path`，回報一句「選到：…」就往下（已自動記住）。
  - 其他情況都是**視窗關了、但沒選到東西**，照下面的「視窗關了沒選到」處理：
    - `cancel`：使用者在選檔視窗按了取消或右上角 X。
    - `timeout`：有加 `-TimeoutSec` 而且時間到，視窗自動關閉了。
    - `error`：開視窗時出錯，原因在 `message`。
    - 背景執行結束了，但結果 JSON 不存在或讀不到（例如程式被中斷）。

**視窗關了沒選到：一定要明確告訴使用者，再讓他自己重新打開**

- 先用一句話講清楚視窗已經關了、為什麼關，例如：
  - `cancel`：「選檔視窗已經關閉（按了取消或右上角 X），還沒選到 zip。」
  - `timeout`：「選檔視窗開了 N 分鐘沒選完，已經自動關閉了，還沒選到 zip。」
  - `error` 或讀不到結果：「選檔視窗沒有正常開啟／中途被關掉了（原因：…），還沒選到 zip。」
- 接著**馬上跳選項卡**（不要只在訊息裡寫「要的話再跟我說」），讓使用者自己決定要不要重新打開：
  1. **📂 再開一次選檔視窗**：description 寫「重新直接跳出選檔視窗，固定在最上層、不會自動關閉」。選了就照 C 再做一次。`error` 時不放這個選項（同樣的問題很可能再發生）。
  2. 候選項目（最多 2 個，同 B）。
  3. **先停下來**：結束流程，說明停在選 zip／選專案。
  - 選項卡最後會自動有「其他」，可以直接貼路徑。
- 不要自己再開一次視窗：一定要等使用者在選項卡按了「📂 再開一次選檔視窗」才開。
- 這台電腦沒有桌面可以跳視窗（例如雲端、遠端執行）時，選項卡不放「📂 開選檔視窗」。

**檢查選到的東西**

- zip 要存在、副檔名是 `.zip`。
- 專案位置要是存在的資料夾，專案根目錄或 gameInfo 都可以，例如 `G:\AceWin2\Slot_Client_XXX`。
- 不對就說明原因，回到 B 重問一次。
- 只接受工具匯出的 `.zip` 原檔。
  - **解壓縮後的資料夾不收**：請使用者拿原本那個 zip（或請編輯的同事重新匯出一次）。不要幫他把資料夾壓回 zip，選錯資料夾（例如某個專案自己的 gameInfo）時會被當成匯出包整包複製。
  - `.rar` 也不收，同樣請他拿原本的 zip。
- 如果使用者說**已經用網頁寫入完成、只要跑後續**：跳到第 6 步（yarn）。先用 `git status` 確認 gameInfo 真的有這次的改動。

### 2. 看 git 狀態

先確認 git 能用（`git --version`），並找出專案根目錄（`git -C <位置> rev-parse --show-toplevel`）。

- 列出目前分支，以及 `git status --short -- gameInfo`。
- **gameInfo 裡有還沒 commit 的改動**：先用白話說數量（刪除 / 修改 / 新增各幾個，`git status --short -- gameInfo` 的 `D` / `M` / `??`），猜得出來源就說（例如之前用網頁寫入過、還沒 commit）。再用選項卡問，選項照這個順序：
  1. **繼續，用【更新】覆蓋**：新 zip 的同名檔蓋過去，專案多出來的檔案保留；這些沒 commit 的改動中，同名的會被蓋掉、其他留著。
  2. **🔴 繼續，用【砍掉重練】（會刪檔）**：🔴 先刪掉 gameInfo 裡面的舊檔（node_modules、.next 保留）再整份換成新 zip；跟【更新】不同的是專案多出來的檔案不會保留。清之前會把現在的內容備份成 zip，已 commit 的版本也還在 git 裡。這裡選了之後，第 4 步還會再跳一次確認卡。
  3. **先列出這些改動再決定**：列出清單（太長先列前 30 個），然後再問一次這題。
  4. **先停下來**：中斷 skill，請使用者自己 commit 或還原後再來。
  - 使用者在這裡選了模式，第 4 步就不用再問模式，直接給清單確認；但模式不在 `target.modesAllowed`（例如資料夾是空的只能新專案）或 `replaceBlocked` 有值時，要說明原因並重新問。
- 電腦沒有 git、或這個資料夾不是 git 倉庫：說明最後不能 commit，用選項卡問「照樣寫入（不 commit）」/「先停下來」。

### 3. 分析（不動任何檔案）

跑腳本（不加 `-Action`，預設就是 analyze），讀 `-Out` 的 JSON，用白話回報下面這些。

**zip 本身（`zip`）**
- `gameName`：遊戲名稱與代號。`fileCount`：要放進專案的檔案數。
- `fingerprint` 是匯出指紋：
  - `ok`：匯出後沒被改過。
  - `changed`：匯出後有檔案被改過，列出 `fpChanged` 和 `fpMissing`（不見了的檔案），請使用者確認這是要的內容。
  - `none`：舊版工具匯出的，無法檢查。
  - `nospec`：沒有工具的設定備份，可能不是工具匯出的，請使用者確認來源。
- `book1Rel` 是 null：這包沒有 Book1，只會放程式和多國 json。
- `extraRows` / `extraSummary`：Book1 裡帶了幾列遊戲端文字（Loading、BuyBonus…）。
- `convertRel` 是 null：這包是舊版工具匯出的，沒附 convert.py，專案原本的 convert.py 不會動。

**目的資料夾（`target`）**
- `resolve` 是 `repo-sub`：選到的是遊戲專案根目錄，會寫進裡面的 gameInfo（`gameInfo` 欄位），在回報裡講清楚。
- `resolve` 是 `repo-create`：這個專案還沒有 gameInfo。用選項卡問「建立 gameInfo，當新專案放進去」/「取消」，要建立的話寫入時加 `-CreateGameInfo`。
- `resolve` 是 `unknown`：資料夾裡沒有 `pages/`，不像 gameInfo。用選項卡問「確定是這個資料夾（只能更新）」/「重新選資料夾」，確定才加 `-AllowUnknown`。
- `resolve` 是 `gameinfo` 或 `empty`：直接用。
- `replaceBlocked` 有值：不能砍掉重練，把原因告訴使用者。
- `book1Candidates` 有兩個以上：更新模式要用選項卡問新的 Book1 蓋到哪一個（每個候選一個選項，description 寫旁邊有沒有 convert.py）。說明 `__MACOSX/` 雖然是 Mac 解壓縮留下的名稱，但很多專案真的把 Book1 放那裡，要看 convert.py 在哪。用 `-Book1Dst` 指定後重跑分析。

### 4. 選模式、看清單、確認

用選項卡問模式（第 2 步使用者已經選了模式就不再問，直接用）。只列 `target.modesAllowed` 裡有的；`replaceBlocked` 有值就不列砍掉重練，並說明原因。

- **新專案**（`new`）：資料夾是空的，整份放進去。
- **更新**（`update`）：同名檔覆蓋，專案多出來的檔案保留。Book1 蓋到專案原本放 Book1 的位置。
- **🔴 砍掉重練（會刪檔）**（`replace`）：只清掉這個 gameInfo 資料夾**裡面**的舊內容（node_modules、.next 保留），整份換成這包，Book1 放 `convertTranslate/convertTranslate/Book1.xlsx`。選項卡的 label 和 description 開頭都要加 🔴，description 要寫出跟【更新】的差異：【更新】不刪任何檔、專案多出來的保留；砍掉重練會刪掉 zip 裡沒有的檔（含舊的建置產物）。

**🔴 的用法**：選項卡只能顯示純文字，沒辦法把字變成紅色，所以一律用 🔴 符號標出會刪檔的選項，讓它在選項卡裡一眼看得出來。

選好後，照 `modes.<模式>` 給使用者看清單：
- 新增 `add`、覆蓋 `overwrite`、內容相同略過 `same`、刪除 `del` 各幾個。清單長的話先列前 15 個，要看全部可以在確認的選項卡裡選「列出完整清單」。
- Book1 → `book1To`，convert.py → `convertTo`。
- **`lost` 或 `headLost` 有內容**：這包的 Book1 少了一些遊戲端文字列（Loading、BuyBonus…），要醒目警告。兩個都要看：
  - `lost`：跟磁碟上**現在的** Book1 比，少掉的列（摘要 `lostSummary`）。
  - `headLost`：跟 git **最後一次 commit（HEAD）** 的 Book1 比，少掉的列（摘要 `headLostSummary`），`book` 是那份 Book1 在 gameInfo 裡的路徑。常見原因是之前寫入過、還沒 commit，磁碟上的 Book1 已經被換掉，那些列其實早就不見了，只跟磁碟比對會抓不到。說明時要講「git 裡最後一次 commit 的 Book1 有、這包沒有」。
  - 兩邊不會重複列同一列。`target.git.ok` 是 false 時（沒有 git、不是 git 倉庫、還沒有任何 commit）沒有 `headLost`，`target.git.note` 是原因，不用特別提。
  - 列出每一列的 type / key，再說影響：繼續的話這些列會從 Book1 消失；已經轉好的 assets/resources 不會動，但之後改 Book1 再轉檔就沒有了。
  - 建議先停下來：請編輯的人在工具「匯入 Book1 語系表 → 更新目前草稿的文字」匯入舊的 Book1，重新匯出 zip 再來。`headLost` 的舊 Book1 要從 git 取出來給編輯的人：
    ```
    git -C <專案根目錄> show HEAD:<target.git.prefix><book> > <暫存資料夾或使用者指定的位置>/Book1_舊.xlsx
    ```
    取出的檔案不要放進遊戲專案裡。
  - 用選項卡問「先停下來（建議）」/「從 git 取出舊 Book1 給我，然後停下來」（只有 `headLost` 有內容時才放）/「我知道，照樣繼續」，選繼續才往下。
- **`convertAdvice`**（只有更新模式）：說明 `note`。
  - `offer` 是 true：用選項卡問要不要在 Book1 旁邊放工具附的第二代 convert.py（「放」/「不放」，`def` 那個排第一並標「建議」）。使用者選的跟預設不同時，寫入加 `-WriteConvert yes` 或 `-WriteConvert no`。
  - `offer` 是 false：只說明就好。

**砍掉重練另外要說清楚：**
- 會刪掉 gameInfo 裡面的 `del` 個舊檔案，最上層會清掉的是 `delTop`。gameInfo 外面一律不動。
- 刪之前會把舊內容打包成備份 zip，預設放在 zip 檔旁邊（`-BackupDir` 可改）。刪除不進資源回收筒：已 commit 的可以用 git 還原，沒 commit 的只能靠備份 zip。
- 舊的建置產物（`index.html`、`_next/`、`404.html`…）也會一起刪掉。這個 skill 不做部署，所以 commit 之前要先跑 **update-info-page** 重新 build 並部署，不然線上的 info 頁會沒有建置檔。
- 最後用選項卡確認。題目開頭加 🔴，寫清楚會刪幾個檔、備份放哪，例如：「🔴 確定要【砍掉重練】嗎？會先刪掉 gameInfo 裡面 N 個舊檔（備份到 …），再整份換成這包。」選項照這個順序（安全的放前面）：
  1. **取消，結束流程**：description 寫「不寫入、不刪任何檔，整個流程到這裡結束」。
  2. **改用【更新】**（`modesAllowed` 有 update 才放）：description 寫「不刪任何檔，同名覆蓋、專案多出來的保留」。選了就改照 `modes.update` 給清單，再走更新的確認。
  3. **🔴 確定砍掉重練（會刪檔）**：description 開頭 🔴，寫「先刪 gameInfo 裡面 N 個舊檔再整份換成這包。跟【更新】的差異：更新不刪檔、專案多出來的保留；砍掉重練會刪掉 zip 裡沒有的檔，含舊的建置產物 index.html、_next/，之後要跑 update-info-page 重新部署」。
  4. **列出完整清單**：看完再問一次這題。
  - 只有按下第 3 個選項才執行。使用者在「其他」欄位打字不算確認：照他的話回答或處理，然後再跳一次同一題。

**新專案／更新的確認**：給完清單後用選項卡問：
  1. **確定寫入**
  2. **取消，結束流程**：description 寫「不寫入任何檔，整個流程到這裡結束」。
  3. **列出完整清單**：看完再問一次這題。

**「取消」一律是結束整個流程**：本 skill 所有選項卡裡的「取消」，都是什麼都不寫、不刪，直接跳到「完成時回報」說明停在哪一步，不會回到前面的步驟。要換模式就選「改用【更新】」，要換 zip 或專案就重新叫這個 skill。

### 5. 寫入

```
powershell -NoProfile -ExecutionPolicy Bypass -File "<skill 資料夾>/scripts/info-write.ps1" -Zip "<zip>" -Target "<同第 3 步>" -Action apply -Mode <模式> [-Book1Dst ...] [-WriteConvert yes|no] [-CreateGameInfo] [-AllowUnknown] [-ConfirmWord 砍掉重練] -Out "<暫存資料夾>/info-write-apply.json"
```

讀結果 JSON 回報：
- 寫入 `written` 個、內容相同略過 `skippedSame` 個、刪除 `deleted` 個，備份 zip 在 `backup`。
- `ok` 是 true：表示已逐檔讀回來比對，跟 zip 一致。
- `failed` / `bad` 有內容：列出來。通常是檔案被別的程式開著（例如 yarn dev 還在跑）。用選項卡問「我關掉了，用【更新】再寫一次」/「先停下來」，不要進到下一步。

### 6. yarn（可以跳過）

先檢查 `node -v` 和 `yarn -v`。

- **沒有 Node.js 或 yarn**：告訴使用者第 6～8 步（yarn、預覽、build 檢查）都需要 Node.js，這台電腦不能跑，直接到第 9 步（不用另外問）。提醒使用者畫面沒有預覽過、也沒有 build 檢查，可以請有 Node.js 的同事之後補跑。
- **有的話**，用選項問：**執行 yarn** / **跳過**。
  - 建議執行的情況：gameInfo 沒有 `node_modules`，或這次 `package.json`、`yarn.lock` 有變（`git status --short -- gameInfo/package.json gameInfo/yarn.lock`）。
  - 其他情況建議跳過。
  - 在 gameInfo 裡跑 `yarn`，失敗就停下來回報。

### 7. yarn dev 預覽（可以跳過）

用選項問：**預覽** / **跳過**。

- 預覽的做法：在 gameInfo 裡用背景執行 `yarn dev`，輪詢等 `http://localhost:3000` 回 200（不要用固定 sleep）。
  - 3000 被占用時看輸出用的是哪個 port。
  - 不要用模擬鍵盤去操作 cmd 視窗。
- **先在訊息裡列出這個專案每個語言的預覽網址**，讓使用者直接點：
  - 語言照專案實際有的列：讀 `gameInfo/i18n/index.js` 裡 `translations` 的 key（沒有就看 `gameInfo/i18n/` 底下有哪些語言資料夾）。`ma` 是指向 en 的別名，不用列。
  - 中文名稱：`cht` 繁中、`chs` 簡中、`en` 英文、`th` 泰文、`vi` 越南文、`ms` 馬來文、`es` 西班牙文、`socialAPI_en` 社交版英文、`socialAPI_es` 社交版西班牙文。其他照 key 原樣寫。
  - 一個語言一行，**網址放在那一行的最後**，例如：
    ```
    - 繁中：http://localhost:3000/?lang=cht
    - 簡中：http://localhost:3000/?lang=chs
    - 英文：http://localhost:3000/?lang=en
    ```
  - port 不是 3000 時照實際的 port 寫。
- **網址後面不能緊接著任何文字**：網址會被自動變成連結，後面緊接的中文、全形標點（，。「」（）等）都會被一起吃進連結，點下去會開錯網址。所以網址一律放在行尾；真的要在網址後面寫字，中間至少空一格半形空白，而且不要用全形括號把網址包起來。選項卡的題目也一樣。
- 用選項卡問畫面對不對：「畫面正確」/「畫面有問題」，**使用者選「畫面正確」前不要往下走**。題目寫成例如：
  ```
  預覽畫面對嗎？請點上面的網址檢查（看標題「祭壇祕寶 Nudge 1000」、Scatter 段落已拿掉、rule4-3）
  ```
  題目裡要檢查的重點放在文字裡就好，不要再把網址塞進題目的括號裡。
  **選項卡跳出來時會擋住上面的訊息，使用者看不到訊息裡的網址**，所以題目最後一定要附上主要語言的網址（通常是繁中），前面空一格，例如「…看 Multiplier Stack 段落的倍數球示意圖。繁中網址 http://localhost:3000/?lang=cht」。其他語言的網址留在訊息裡。
- 確認後關掉 dev server。**先關掉預覽頁**（你開的瀏覽器分頁，或提醒使用者關掉他開的頁面）：頁面開著時關掉 dev server，console 會一直跳 `WebSocket connection to 'ws://localhost:3000/_next/webpack-hmr' failed`，使用者會以為 info 頁有錯；那是熱更新連不上，不是 info 頁的錯誤，使用者問起要這樣說明。關法：用 PowerShell 找出監聽該 port 的 process 並 Stop-Process，例如：
  ```
  Get-NetTCPConnection -LocalPort 3000 -State Listen | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force }
  ```
- 畫面有問題：停下來，請編輯的人用工具修好後重新匯出 zip，再用【更新】模式寫一次。

### 8. yarn build 檢查（可以跳過）

用選項問：**執行 build 檢查** / **跳過**。

有些格式錯誤 dev 預覽看不出來，build 才會抓到，所以預設建議執行。

- 先記下 gameInfo 裡原本有沒有 `out/`。
- 在 gameInfo 裡跑 `yarn build`。
  - **有 error**（exit code 不是 0，或輸出有 `Failed to compile`、`Type error`、`Error:`）：停下來，把完整 error 給使用者看，不要 commit。用選項卡問「先停下來（請編輯的人修好重新匯出）」/「略過，照樣 commit（不建議）」。
  - **沒有 error**：warning 也算通過，回報「build 成功，無 error」。
- 這一步**只做檢查，不部署**：不把 `out/` 複製到 gameInfo 根目錄。要部署用 update-info-page。
- 收尾：如果 `out/` 是這次 build 才產生的，而且 `git check-ignore -q gameInfo/out` 判定**沒被** git 忽略，就刪掉 gameInfo 裡的 `out/`，免得被 commit。只刪 `gameInfo/out`。

### 9. commit（先問）

- 給使用者看 `git status --short -- gameInfo` 和 `git diff --stat -- gameInfo`。
- 提醒：
  - 這個 skill 沒有部署建置產物。更新模式下，根目錄的 `index.html`、`_next/` 還是舊的 build。砍掉重練的話，它們已經被刪掉了（見第 4 步）。
  - 需要讓線上 info 頁跟著更新，就先跑 update-info-page 再 commit。
- **預設的 commit 訊息**格式：`[GameName] info頁更新：<這次改了什麼>`
  - `GameName`：先看這個專案最近的 commit 訊息開頭用什麼標籤（`git -C <專案根目錄> log --format=%s -30`，找 `[…]` 開頭的，例如 `[祭壇祕寶2]`），照用；找不到才用 zip 的遊戲中文名稱（`zip.gameName` 去掉括號裡的代號）。
  - `<這次改了什麼>`：用第 3、4 步分析出來的實際差異，簡短寫成一句白話，例如「倍數疊加區塊圖檔更新」「LOGO 更新」「修正遊戲名稱、移除分散奪寶圖騰區塊」「新增第 7 段第 3、4 條規則」。不要寫成「寫入工具匯出 zip」這種看不出內容的字。
  - 完整例子：`[祭壇祕寶2] info頁更新：倍數疊加區塊圖檔更新`
- 用選項卡問，題目裡附上預設的 commit 訊息：
  1. **用這個訊息 commit**
  2. **先不要 commit，列出要 commit 的檔案給我**
  - 要改訊息的話，請使用者在「其他」欄位輸入新的訊息，用他輸入的那段 commit。
- **使用者選「先不要 commit」**：不 commit，改列出之後要 commit 的檔案，讓他自己 commit 時知道哪些一定要帶。照 `git status --short -- gameInfo` 分兩組，每組再分新增／修改／刪除：
  1. **這次寫入造成的改動（一定要 commit）**：第 5 步寫入結果 `detail` 的 `add`、`overwrite`、`del` 裡，git 也顯示有改動的檔案。說明：這些是 zip 帶進來的程式、語系、圖片、Book1，少帶任何一個，別人拉下來的 info 頁會跟你看到的不一樣，甚至 build 不過。
  2. **原本就沒 commit 的改動（不是這次寫入的，自己判斷）**：git 有顯示、但不在上面那組的。猜得出來源就說（例如跑 convert.py 產生的、之前手改的）。
  - 每組列完整的 gameInfo 內路徑。太長先列前 30 個，然後問要不要看全部。
  - 最後附上之後只 commit 這次寫入檔案的指令範例（路徑限定在 gameInfo），並提醒 commit 只存在本機，要 push 才會上傳到遠端。
- commit 只碰 gameInfo，用路徑限定，就算使用者暫存區有別的檔案也不會被帶進去：
  ```
  git -C <專案根目錄> add -A -- gameInfo
  git -C <專案根目錄> commit -m "[GameName] info頁更新：<這次改了什麼>" -- gameInfo
  ```
- **不 push**。回報 commit hash 和分支，提醒要推上去請使用者自己決定。

## 完成時回報

一段話總結：
- 寫進哪個 gameInfo、用了什麼模式。
- 寫入、略過、刪除各幾個，備份 zip 在哪。
- yarn、預覽、build 各是做了還是跳過。
- 有沒有 commit、commit 在哪個分支。
- 還沒做的事（例如還沒部署建置產物、還沒 push）。
