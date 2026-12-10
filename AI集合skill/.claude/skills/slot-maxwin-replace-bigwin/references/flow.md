# MaxWin 共用層流程與接管原理

## 共用層原本的路徑（只會跳系統文字彈窗）

```
MainGameHostFlow.flowShowAward
  └─ SlotGDK.instance.eventCheckMaxWin.notify(spinData, showAwardFunc)   ← 只帶兩個參數
       └─ InputControllerBase.onCheckMaxWin(data, callback, showCustomMaxwin = false)
            ├─ hit_max_win !== true → callback()（照常報獎）
            └─ hit_max_win === true
                 ├─ showCustomMaxwin true → eventShowCustomMaxWin（沒人傳 true，走不到）
                 └─ PlatformGDK.showPopUpMessage.notify(文字, 'Max', callback)
                      └─ TopViewManager.showMessageBox → 「恭喜！您已经达到最高奖金 N 倍。#Max」
```

- `InputControllerBase` 在 SlotCommon 的 SlotDownBar（`Components/SlotDownBar/Scripts/`），屬於 SlotDownBar bundle。Game bundle 不能靜態 import 它。
- 場景放 SlotModule 的 `MaxWinCtrl` 也不會被叫到（`showCustomMaxwin` 永遠 false）。
- 系統彈窗只有這一個來源。

## 報獎順序（AwardController）

```
flowShowAward → eventCheckMaxWin（上面）→ callback = showAward
  → 線獎／前段演出（各遊戲自訂，例 Mayari 的 WinBoard、JP）
  → AwardController.showWinEffect → showWinEffectImpl
       WinEffectManager.finishEvent.insert(host.winEffectPlayFinish)
       winEffectManager.playEffect(awardData)          ← 這裡被換成 MaxWin 看板
  → stopEffect()：Big 類會排 despawnAllWinEffect（skipBigWinAnimDuration 後）
       spawnPool.despawnAll() ＋ WinEffectManager.finishEvent.notify()（static）
       sendBeforeFinishEvent()
  → 報獎結束 → eventReadyToSpin
```

所以「最後報獎取代 Big Win」＝ 報獎前只記 pending，`playEffect` 看到 pending 就播看板，看板關掉時呼叫 `stopEffect()`，後續收尾跟原本 Big Win 一模一樣。

## Delegate（CommonModule/Script/ExtraType.ts）

- `_callbacks: {func, owner}[]`
- `insert(cb, self)`：重複的會擋下（DEBUG_LOG 時印錯）→ 範本先 `remove` 再 `insert`。
- `remove(cb, self)`：filter 成新陣列。
- `notify(...args)`：對 `_callbacks` 逐一呼叫。

接管＝在 `SlotGDK.instance.eventCheckMaxWin` 這個**物件實例**上把 `notify` 換成包裝函式（原本的存在 `__gameOrigNotify`，元件銷毀時還原）。包裝函式每次先移除系統訂閱再呼叫原 notify。這是執行期改實例欄位，共用檔一行沒動。

## 為什麼接管不放在看板上（Mayari 踩過）

第二版把接管放在 `G1111_MaxWin`（看板）上。PreviewInEditor 實測：`temp/logs/project.log` 完全沒有看板的任何 log，stack 是 `flowShowAward → Delegate.notify → InputControllerBase.onCheckMaxWin → TopViewManager.showMessageBox`。編輯器的場景程序沿用了加看板之前的場景快取，看板節點根本不存在。報獎管理器是場景原本就有的元件，一定會跑，所以接管搬到它身上，看板找不到就自己從 bundle 載。

第一版「start／開轉時 `getComponentInChildren(InputControllerBase)` 找一個下 bar 移除」也無效：下 bar 不一定在找的範圍內、也可能之後才註冊。

## 瀏覽器預覽測試

預覽網址要帶遊戲名（例 `http://localhost:7456/?game=Mayari2000`）才會進到 SlotGame 場景（主場景需要 domain_platform，進不去沒關係）。內建瀏覽器面板隱藏時 requestAnimationFrame 不跑，用 `cc.director.tick(1/60)` 推進。

```js
// 1) 推幀＋收集 log
(() => { window.__logs=[]; const o={log:console.log,warn:console.warn,error:console.error};
  ['log','warn','error'].forEach(k=>{console[k]=(...a)=>{try{window.__logs.push(k+': '+a.map(x=>typeof x==='string'?x:JSON.stringify(x)).join(' ').slice(0,200));}catch(e){} o[k].apply(console,a);};}); })()

// 2) 從 SystemJS 拿共用類別（chunk 檔名是 hash，用 export 名稱找）
(() => { const found={}; for (const [id,m] of System.entries()) { try{ for (const k of Object.keys(m||{})) if (['SlotGDK','InputControllerBase','WinType'].includes(k)) found[k]=id; }catch(e){} }
  window.__mods={}; for (const k in found) window.__mods[k]=System.get(found[k])[k]; return found; })()

// 3) 早註冊假系統訂閱 → 加報獎管理器（場景沒有看板實例時會從 bundle 載）→ 晚註冊假系統訂閱
(async () => { const {SlotGDK, InputControllerBase}=window.__mods; const del=SlotGDK.instance.eventCheckMaxWin; window.__popups=0;
  const mk=()=>{const f=Object.create(InputControllerBase.prototype); f.onCheckMaxWin=function(d,cb){window.__popups++; cb&&cb();}; return f;};
  const early=mk(); del.insert(early.onCheckMaxWin, early);
  const n=new cc.Node('TestWEM'); cc.director.getScene().getChildByName('Canvas').addChild(n);
  window.__wem=n.addComponent(cc.js.getClassByName('<G>_WinEffectManager'));
  window.__wem.spawnPool={despawnAll(){},despawn(){},spawn(){return null;}};   // 測試節點沒有池子
  const late=mk(); del.insert(late.onCheckMaxWin, late);
  for (let i=0;i<60;i++){ cc.director.tick(1/60); if(i%10==0) await new Promise(r=>setTimeout(r,20)); }
  const a=await new Promise((res,rej)=>cc.resources.load('Game/LocalGameData/Protocol/SPIN-MAXWIN',(e,x)=>e?rej(String(e)):res(x)));
  const d=JSON.parse(a.text).data; let cb=false; del.notify(d, ()=>{cb=true;});
  return {popups:window.__popups, cb, pending:window.__wem._maxWinPending, owners:del._callbacks.map(c=>c.owner.constructor.name)}; })()
// 期望：popups 0、cb true、pending true、owners 只剩 <G>_WinEffectManager

// 4) 最後報獎：父類 playEffect 不能被呼叫；看板 In→Loop；點擊後 Out → finishEvent
(async () => { const w=window.__wem, {WinType}=window.__mods, Base=Object.getPrototypeOf(w.constructor);
  window.__fin=0; const t={f(){window.__fin++;}}; Base.finishEvent.insert(t.f,t);
  let sup=0; const o=Base.prototype.playEffect; Base.prototype.playEffect=function(...a){sup++; return o.apply(this,a);};
  w.playEffect({winType:WinType.SuperWin, thisWin:3000000, isSpecialGame:false});
  const board=cc.js.getClassByName('<G>_MaxWin').instance, s=[];
  for (let i=0;i<600;i++){ cc.director.tick(1/60); if(i%30==0){ await new Promise(r=>setTimeout(r,0)); const e=board.spine.getCurrent(0); s.push(e&&e.animation.name);} }
  board.onClick();
  for (let i=0;i<360;i++){ cc.director.tick(1/60); if(i%30==0){ await new Promise(r=>setTimeout(r,0)); const e=board.spine.getCurrent(0); s.push((e&&e.animation.name)+':fin'+window.__fin);} }
  Base.prototype.playEffect=o; return {sup, fin:window.__fin, s}; })()
// 期望：sup 0、s 從 In → Loop → Out → null、最後 fin 1
```

Mayari 2026-12-07 實測結果：兩筆假系統訂閱都移除、彈窗 0 次、pending true；`playEffect(SuperWin)` 父類 0 次、沒有 spawn；In（約 3 秒）→ Loop → 點擊 Out → 隱藏 → `skipBigWinAnimDuration` 後 finishEvent 1 次。
