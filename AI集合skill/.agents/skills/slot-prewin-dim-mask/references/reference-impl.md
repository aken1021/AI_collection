# 參考實作（WildFrontier G1028，2026-10-08 使用者驗收版本）

把 `GXXXX` 換成目標遊戲前綴。現役程式在 `assets/Game/Script/G1028_WheelBlockController.ts`、`G1028_SymbolShowPrefabController.ts`，有出入時以現役程式為準。

目錄：
1. Controller 端：欄位與 import
2. Controller 端：壓暗／還原／黑張
3. Controller 端：接進 showPrewin / hidePrewin / spinAll
4. SymbolShowPrefabController 端：三個掛勾
5. 黑張 prefab 設定

---

## 1. Controller 端：欄位與 import

`GXXXX_WheelBlockController extends WheelBlockController`（WheelBlock 上一定有掛的那個元件；轉輪本身常常掛的是底層 `Wheel`，覆寫 `GXXXX_Wheel` 不會跑）。

```ts
import {_decorator, CCFloat, Color, Node, tween, UIRenderer, Vec2, Vec3} from 'cc';
import {getNodeSpaceFromOtherNode} from 'db://assets/CommonModule/Script/Utility/NodeProperty';
import type {WheelMaskController} from 'db://assets/SlotModule/Wheel/WheelMaskController';
// 只用於型別轉換：用 import type 斷開循環相依（Show 套那支也會 import 本類別）
import type GXXXX_SymbolShowPrefabController from './GXXXX_SymbolShowPrefabController';
import {SlotGameMediator} from 'db://assets/SlotModule/Define/SlotGameMediator';
```

`SCATTER_ID`、`_prewinPlaying`（showPrewin～hidePrewin 之間為 true）、`_prewinAry`、`hasPrewinAfter()` 是聽牌既有邏輯，沒有的話見 `slot-prewin-effect` skill 的參考實作。

## 2. Controller 端：壓暗／還原／黑張

```ts
  @property({
    tooltip:
      '聽牌時「聽的那一輪」以外的壓暗顏色（乘在原圖上；白色 = 不壓暗；已停輪的 Scatter 不壓）。最後一個聽牌輪停穩時還原',
  })
  public prewinDimColor: Color = new Color(100, 100, 100, 255);

  /**
   * 被壓暗的 renderer → 壓暗前的顏色（還原用；已記過的不重記，避免把暗色當原色）。
   * 壓暗對象只改顏色、不動 active：
   * - 下層真身 Symbol.node 上的 Sprite（非 Scatter 沒有上層複本，真身就是畫面上那張）
   * - Show 套在該格的停輪動畫節點，整棵子樹的 renderer（spine 常掛在子節點）
   * 停輪動畫節點是物件池重用的：收掉時由 Show 套呼叫 undimNode 先還原。
   */
  private _dimmedRenderers: Map<UIRenderer, Color> = new Map();

  /** 已壓暗的格子，key = `${輪}_${可視列}`（給「停輪動畫比 showPrewin 晚生」的補壓用） */
  private _dimmedCells: Set<string> = new Set<string>();

  private get showPrefabCtrl(): GXXXX_SymbolShowPrefabController {
    return SlotGameMediator.instance.awardController?.showFrameObj?.[0]
      ?.symbolShowPrefabController as GXXXX_SymbolShowPrefabController;
  }

  /**
   * 墊在圖騰底下的黑張，key = `${輪}_${可視列}`；壓暗的格子才開。
   * 借用場景 WheelMaskController 的 mask prefab／物件池／節點（它排在 WheelBlock 之前 = 畫在圖騰底下），
   * 但不走它的 init/spawnMask/showMask：那套歸 bingo.useWheelMask（報獎用），而且 spawnMask 取的是
   * 「當下」位置，還在轉的輪會偏。節點生了就留著重用（只切 active），每次開都重新定位。
   */
  private _prewinMasks: Map<string, Node> = new Map();
  private _prewinMaskWarned = false;

  private get wheelMaskCtrl(): WheelMaskController {
    return SlotGameMediator.instance.awardController?.showFrameObj?.[0]
      ?.wheelMaskControllerEx;
  }

  private showPrewinMask(wheelIndex: number, visibleRow: number): void {
    const ctrl = this.wheelMaskCtrl;
    const wheel = this.wheelAry[wheelIndex];
    const symbolNode =
      wheel?.symbolAry?.[visibleRow + wheel.outOfTopSymbolAmount]?.node;
    if (!ctrl?.mask || !ctrl.maskPool || !symbolNode || !wheel.node.parent) {
      if (!this._prewinMaskWarned) {
        this._prewinMaskWarned = true;
        console.warn(
          '[prewinDim] WheelMaskController 的 mask／maskPool 沒接（或找不到 awardController.showFrameObj[0].wheelMaskControllerEx），聽牌只壓暗、不墊黑張'
        );
      }
      return;
    }

    const key = `${wheelIndex}_${visibleRow}`;
    let node = this._prewinMasks.get(key);
    if (!node?.isValid) {
      node = ctrl.maskPool.spawn(ctrl.mask.data);
      if (!node) return;
      node.parent = ctrl.node;
      this._prewinMasks.set(key, node);
    }

    // 取這一格「靜止時」的位置：轉動時移動的是轉輪節點（符號在轉輪內的位置不變），
    // 所以用 originWheelPos 代替轉輪當下的位置，還在轉的輪也能對準格子。
    const p = symbolNode.position;
    const sc = wheel.node.scale;
    const restLocal = new Vec3(
      wheel.originWheelPos.x + p.x * sc.x,
      wheel.originWheelPos.y + p.y * sc.y,
      0
    );
    node.setPosition(
      getNodeSpaceFromOtherNode(ctrl.node, wheel.node.parent, restLocal)
    );
    node.active = true;
  }

  private hidePrewinMask(wheelIndex: number, visibleRow: number): void {
    const node = this._prewinMasks.get(`${wheelIndex}_${visibleRow}`);
    if (node?.isValid) node.active = false;
  }

  private dimRenderer(r: UIRenderer): void {
    if (!r?.isValid) return;
    if (!this._dimmedRenderers.has(r)) this._dimmedRenderers.set(r, r.color.clone());
    r.color = this.prewinDimColor;
  }

  /** 把一個動畫節點（整棵子樹）壓暗 */
  private dimNode(node: Node | null): void {
    if (!node?.isValid) return;
    for (const r of node.getComponentsInChildren(UIRenderer)) this.dimRenderer(r);
  }

  /** 還原一個節點（整棵子樹）的壓暗。給 Show 套在停輪動畫節點還給物件池前呼叫 */
  public undimNode(node: Node | null): void {
    if (!node?.isValid || this._dimmedRenderers.size === 0) return;
    for (const r of node.getComponentsInChildren(UIRenderer)) {
      const color = this._dimmedRenderers.get(r);
      if (!color) continue;
      r.color = color;
      this._dimmedRenderers.delete(r);
    }
  }

  /**
   * 只有正在聽的那一輪（listeningWheel）是亮的，其他輪壓暗。
   * - 已停好的輪（索引較小）：可視範圍內的非 Scatter 壓暗（真身＋停輪動畫＋黑張）；Scatter 維持亮。
   * - 還在轉的輪（索引較大）：整輪所有圖騰壓暗（含上方緩衝格，轉進畫面時才不會亮一張）＋可視格黑張。
   * - 聽的那一輪：還原（它上一次 showPrewin 時還是「還在轉的輪」、被整輪壓暗過）。
   * 每次 showPrewin 都呼叫：聽牌移到下一輪時，上一個聽牌輪變成已停輪而壓暗，新的聽牌輪變亮。
   */
  private applyPrewinDim(listeningWheel: number): void {
    const C = GXXXX_WheelBlockController;
    for (let w = 0; w < this.wheelAry.length; w++) {
      const wheel = this.wheelAry[w];
      if (!wheel) continue;

      if (w === listeningWheel) {
        this.undimWheel(w);
        continue;
      }

      const visibleCount = wheel.visibleSymbolAmount ?? 0;

      if (w > listeningWheel) {
        for (const symbol of wheel.symbolAry ?? []) this.dimRenderer(symbol?.sprite);
        for (let s = 0; s < visibleCount; s++) this.showPrewinMask(w, s);
        continue;
      }

      for (let s = 0; s < visibleCount; s++) {
        const symbol = wheel.symbolAry?.[s + wheel.outOfTopSymbolAmount];
        if (!symbol?.sprite || symbol.symbolInfo?.symbolID === C.SCATTER_ID) {
          this.hidePrewinMask(w, s);
          continue;
        }
        this._dimmedCells.add(`${w}_${s}`);
        this.dimRenderer(symbol.sprite);
        this.dimNode(this.showPrefabCtrl?.getStopAnimNode?.(w, s));
        this.showPrewinMask(w, s);
      }
    }
  }

  /** 還原一整輪（圖騰真身＋可視格停輪動畫＋黑張） */
  private undimWheel(wheelIndex: number): void {
    const wheel = this.wheelAry[wheelIndex];
    if (!wheel) return;
    for (let s = 0; s < (wheel.visibleSymbolAmount ?? 0); s++) {
      this.hidePrewinMask(wheelIndex, s);
    }
    if (this._dimmedRenderers.size === 0) return;
    for (const symbol of wheel.symbolAry ?? []) {
      const r = symbol?.sprite;
      const color = r ? this._dimmedRenderers.get(r) : null;
      if (!color) continue;
      r.color = color;
      this._dimmedRenderers.delete(r);
    }
    const visibleCount = wheel.visibleSymbolAmount ?? 0;
    for (let s = 0; s < visibleCount; s++) {
      this._dimmedCells.delete(`${wheelIndex}_${s}`);
      this.undimNode(this.showPrefabCtrl?.getStopAnimNode?.(wheelIndex, s));
    }
  }

  /**
   * Show 套剛對 wheelIndex 生完停輪動畫時呼叫：已壓暗的格子把新生的動畫也壓暗。
   * 補「showPrewin(下一輪) 比這一輪的停輪動畫先到」的順序 —— 那時 applyPrewinDim 還拿不到動畫節點。
   */
  public onStopAnimSpawned(wheelIndex: number): void {
    if (!this._prewinPlaying || this._dimmedCells.size === 0) return;
    const visibleCount = this.wheelAry[wheelIndex]?.visibleSymbolAmount ?? 0;
    for (let s = 0; s < visibleCount; s++) {
      if (!this._dimmedCells.has(`${wheelIndex}_${s}`)) continue;
      this.dimNode(this.showPrefabCtrl?.getStopAnimNode?.(wheelIndex, s));
    }
  }

  /** 全部還原（包含已還給物件池的節點）並收掉黑張 */
  private restoreDimmedSymbols(): void {
    this._dimmedRenderers.forEach((color, r) => {
      if (r?.isValid) r.color = color;
    });
    this._dimmedRenderers.clear();
    this._dimmedCells.clear();
    this._prewinMasks.forEach(node => {
      if (node?.isValid) node.active = false;
    });
  }
```

## 3. Controller 端：接進 showPrewin / hidePrewin / spinAll

```ts
  public spinAll(PlayMode: GamePlayMode): Promise<void> {
    // 保險：上一手的 hidePrewin 沒來，起轉前強制還原
    if (this._dimmedRenderers.size > 0) {
      console.error(
        `[prewinDim] 起轉時仍有 ${this._dimmedRenderers.size} 個壓暗未還原（hidePrewin 沒收到），強制還原`
      );
      this.restoreDimmedSymbols();
    }
    return super.spinAll(PlayMode);
  }

  public showPrewin(wheelIndex: number): void {
    super.showPrewin(wheelIndex);
    // …既有的變速、縮放…
    if (!this._prewinPlaying) this._loopingCells.clear();
    this._prewinPlaying = true;

    // 只有聽的這一輪是亮的。要放在下面任何 `if (!hasNew) return;` 之類的提早 return 之前
    this.applyPrewinDim(wheelIndex);

    // …既有的 Scatter Loop 邏輯…
  }

  public hidePrewin(wheelIndex: number): void {
    super.hidePrewin(wheelIndex);
    if (this.hasPrewinAfter(wheelIndex)) return; // 後面還有聽牌輪 → 不收
    this._prewinPlaying = false;
    // …既有的縮放復原…
    this.restoreDimmedSymbols();
    // …既有的收 Scatter Loop…
  }
```

## 3b. 延伸：cascade 消牌時壓暗

Controller 端加一支 public 方法，`restoreDimmedSymbols` 改成 public：

```ts
  /**
   * cascade 消牌時壓暗：這一輪「不消除、也不在 keepBright 裡」的可視格，非 Scatter 壓暗＋墊黑張。
   * 與聽牌壓暗共用同一套顏色、記錄與黑張；兩者不會同時發生。
   */
  public dimForClear(removePos: number[][], keepBright: Array<[number, number]>): void {
    const C = GXXXX_WheelBlockController;
    const keep = new Set(keepBright.map(([w, s]) => `${w}_${s}`));
    for (let w = 0; w < this.wheelAry.length; w++) {
      const wheel = this.wheelAry[w];
      const visibleCount = wheel?.visibleSymbolAmount ?? 0;
      for (let s = 0; s < visibleCount; s++) {
        if (removePos?.[w]?.[s] === 1 || keep.has(`${w}_${s}`)) continue;
        const symbol = wheel.symbolAry?.[s + wheel.outOfTopSymbolAmount];
        if (!symbol?.sprite || symbol.symbolInfo?.symbolID === C.SCATTER_ID) continue;
        this.dimRenderer(symbol.sprite);
        this.dimNode(this.showPrefabCtrl?.getStopAnimNode?.(w, s));
        this.showPrewinMask(w, s);
      }
    }
  }
```

cascade 流程端（WildFrontier 是 `Feature/GXXXX_Combo.ts` 的 `playCombo`）：

```ts
import type {GXXXX_WheelBlockController} from '../GXXXX_WheelBlockController';

  // startClear 之前
  const wheelCtrl = this.dropModule?.wheelBlockController as GXXXX_WheelBlockController;
  wheelCtrl?.dimForClear?.(
    bingoSymbol,                                                   // RemovePos，[輪][可視列]
    this.postWinChanges.map(c => [c.Pos[0], c.Pos[1]] as [number, number]) // 中獎不消除的格子
  );
  // 消除的 Bingo 播到 CLEAR_DIM_RESTORE_RATIO（檔頭常數，WildFrontier = 2/3）時還原
  // （getBingoAnimDuration 內含 runtime data 未載入時的 fallback）
  const dimRestoreDelay =
    (this.dropSymbolPrefabCtrl?.getBingoAnimDuration(bingoSymbol) ?? 0) * CLEAR_DIM_RESTORE_RATIO;
  waitForSeconds(dimRestoreDelay).then(() => {
    // 被新的一手接手就不動：新的一手可能已經在聽牌壓暗，還原會把它清掉
    if (!this.isStaleEpoch(epoch)) wheelCtrl?.restoreDimmedSymbols?.();
  });
  const clearDone = this.startClear(bingoSymbol);
  // …金框 Bingo → Wild 鏈…
  await Promise.all([clearDone, postWinChainDone]);
  if (this.isStaleEpoch(epoch)) return;
  wheelCtrl?.restoreDimmedSymbols?.(); // 保險：正常已在 Bingo 播到該比例時還原
  // …掉落…
```

其他專案的 cascade 流程名稱不同時，找「呼叫 `DropModule.setClearEffect`（消除演出）」與「呼叫 `dropSingleWheel`／`drop`（掉落）」的位置：前者之前壓暗、後者之前還原。「中獎但不消除」的格子依該遊戲協定決定（沒有就傳空陣列）。

## 4. SymbolShowPrefabController 端：三個掛勾

`GXXXX_SymbolShowPrefabController extends SymbolShowPrefabController`。沒有這個子類的話要新建，並確認場景上 SymbolShowPrefab 節點掛的是它（用 MCP 換腳本，或請使用者在 Inspector 換）。

```ts
import {GXXXX_WheelBlockController} from './GXXXX_WheelBlockController';

  /** 這一格目前掛著的一般停輪動畫節點（沒有或已關閉回 null）。給聽牌壓暗用 */
  public getStopAnimNode(wheelIndex: number, visibleRowIdx: number): Node | null {
    const wheel = this.wheelBlockControllerEx?.wheelAry?.[wheelIndex];
    const node =
      this.symbolShowInfoAry?.[wheelIndex]?.[
        visibleRowIdx + (wheel?.outOfTopSymbolAmount ?? 0)
      ]?.wheelStopAnimaPrefabTform;
    return node?.isValid && node.active ? node : null;
  }

  // ① 生完停輪動畫：通知 Controller 補壓（已有 override 的話，加在 super 之後最後面）
  protected spawnWheelStopAnimaPrefab(wheelCtrlIndex: number, wheelIndex: number, sortedSymbolAry: Symbol[]): void {
    super.spawnWheelStopAnimaPrefab(wheelCtrlIndex, wheelIndex, sortedSymbolAry);
    (this.wheelBlockControllerEx as GXXXX_WheelBlockController)?.onStopAnimSpawned?.(wheelIndex);
  }

  // ② 停輪動畫還給物件池之前：先還原顏色（加在 override 最前面）
  protected hideStopAnimaPrefab(wheelIndex: number, sortedIndex: number, showSymbol = false): void {
    const info = this.symbolShowInfoAry?.[wheelIndex]?.[sortedIndex];
    if (!info) return;
    this._undim(info.wheelStopAnimaPrefabTform);
    super.hideStopAnimaPrefab(wheelIndex, sortedIndex, showSymbol);
  }

  // ③ 若有自己直接 despawn 的路徑（例如 _forceDespawn），一樣先 _undim(node)

  private _undim(node: Node | null): void {
    (this.wheelBlockControllerEx as GXXXX_WheelBlockController)?.undimNode?.(node);
  }
```

`wheelBlockControllerEx` 在場景檔裡可能是 null、但透過 `cc.TargetOverrideInfo` 接上（WildFrontier 就是），要用 MCP `component_get_component_info` 看 live 值，不要只看 `.scene`。

## 5. 黑張 prefab 設定

| 項目 | 建議值 | 為什麼 |
|------|--------|--------|
| 圖 | `default_sprite_splash`（`7d8f9b89-4fd1-4c9f-a3ab-38ec7cded7ca@f9941`） | 2×2 純白、直角。`default_sprite`（新建 Sprite 預設圖）是 40×36 圓角佔位圖，四角透明，拉伸後圓角跟著放大 |
| Sprite sizeMode | Custom（0） | 換圖不會把尺寸改成圖的大小 |
| 顏色 | 黑 (0,0,0,255) | 白圖 × 黑 = 黑 |
| UIOpacity | 依美術（WildFrontier 180） | 半透明時兩張重疊處會更深，接縫會出現深色細線 |
| 尺寸 | ≈ 一格的格距（左右 = 相鄰輪中心距、上下 = 同輪符號距） | 用 `inspect_dim_mask_setup.js` 第 4 段試算接縫。WildFrontier 使用者最後選 125×91 |
| 節點位置 | WheelMaskController 節點要排在 WheelBlock **之前** | 之前 = 畫在圖騰底下；之後 = 蓋在圖騰上面 |

改 prefab 的 MCP 步驟見 `pitfalls.md` 第 6 點。
