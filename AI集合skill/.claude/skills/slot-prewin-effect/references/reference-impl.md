# 參考實作（WildFrontier / G1028）

以下程式碼是 WildFrontier 實際上線的版本。移植到其他專案時：
- 把 `G1028_` 換成目標遊戲的前綴
- 先跑 `scripts/inspect_wheel_setup.js`，確認 Controller 和 GameManager 真的有掛上
- 目標專案的遊戲層類別裡如果已經有 `showPrewin`/`hidePrewin`，是**合併進去**，不是整段覆蓋（那裡通常已經有 Scatter Loop 的邏輯）

原始檔：`assets/Game/Script/G1028_WheelBlockController.ts`、`G1028_GameManager.ts`、`G1028_PrewinController.ts`。

---

## 1. 轉輪變速（`GXXXX_WheelBlockController`）

### import

```ts
import {_decorator, CCFloat} from 'cc';
import {WheelBlockController} from 'db://assets/SlotModule/Wheel/WheelBlockController';
import {GamePlayMode, WheelRotateSetting} from 'db://assets/SlotModule/Define/SlotGameData';
import {Status} from 'db://assets/SlotModule/Wheel/Wheel';
import {TimeManager} from 'db://assets/CommonModule/Script/Define/GlobalSetting';
const {ccclass, property} = _decorator;
```

### 欄位與曲線

```ts
  @property({type: CCFloat, tooltip: '聽牌起始速度（px/幀）。<=0 時沿用進聽牌前的轉速'})
  public prewinStartSpeed = 0;

  @property({type: CCFloat, tooltip: '聽牌峰值速度（px/幀），上限約圖距×0.9。<=0 時 = 起始速度（不加速）'})
  public prewinPeakSpeed = 0;

  @property({type: CCFloat, tooltip: '聽牌最低速度（px/幀），煞完後換結果圖也用它。<=0 時用 Prewin 設定的 wheelRotateSpeed'})
  public prewinEndSpeed = 6;

  @property({type: CCFloat, tooltip: '起始→峰值這段佔聽牌時長的比例（0~0.9），其餘用來煞車'})
  public prewinAccelRatio = 0.15;

  private static readonly MAX_SPEED_RATIO = 0.9;

  private _speedCurves: Map<number, {
    from: number; peak: number; to: number;
    accelSteps: number; totalSteps: number; step: number;
  }> = new Map();

  /** 頭尾都緩。quadOut 會在前段就把速度降掉大半，看不出由快變慢 */
  private static smoothstep(t: number): number {
    return t * t * (3 - 2 * t);
  }

  /** 必須在 super.showPrewin 之後呼叫（super 會蓋掉 rotationSpeed） */
  private startPrewinSpeedCurve(wheelIndex: number, fromSpeed: number): void {
    const wheel = this.wheelAry[wheelIndex];
    if (!wheel) return;

    const prewinInfo = this.getRotateSetting(GamePlayMode.Prewin) as WheelRotateSetting;
    const duration = prewinInfo?.wheelStopGapTime ?? 0;      // 跟底層的停輪延遲共用同一個值
    const totalSteps = Math.round(duration / TimeManager.FixedTimestep);
    const to = this.prewinEndSpeed > 0 ? this.prewinEndSpeed : wheel.rotationSpeed;
    if (totalSteps <= 0 || to <= 0) return;

    const from = this.prewinStartSpeed > 0 ? this.prewinStartSpeed : fromSpeed;
    let peak = this.prewinPeakSpeed > 0 ? Math.max(this.prewinPeakSpeed, from) : from;
    const spacing = Math.max(Math.abs(wheel.rotationDistance.x), Math.abs(wheel.rotationDistance.y));
    if (spacing > 0) {
      const maxSpeed = spacing * GXXXX_WheelBlockController.MAX_SPEED_RATIO;
      if (peak > maxSpeed) {
        console.warn(`[prewinSpeed] 峰值速度 ${peak} 超過圖距 ${spacing} 的 0.9 倍，會跳格，改用 ${maxSpeed}`);
        peak = maxSpeed;
      }
    }

    const ratio = Math.min(Math.max(this.prewinAccelRatio, 0), 0.9);
    this._speedCurves.set(wheelIndex, {
      from: Math.min(from, peak), peak, to,
      accelSteps: Math.round(totalSteps * ratio), totalSteps, step: 0,
    });
    // 第一步要到下一次 fixedUpdate 才會套用，先設成起始速度，避免這一幀掉到 Prewin 速度
    wheel.setRotationSpeed(from > 0 ? from : peak);
  }

  /** 在轉輪移動「之前」更新速度；煞車回彈自帶速度，不受影響 */
  public fixedUpdate(): void {
    if (this._speedCurves.size > 0) this.stepPrewinSpeedCurves();
    super.fixedUpdate();
  }

  private stepPrewinSpeedCurves(): void {
    this._speedCurves.forEach((c, wheelIndex) => {
      const wheel = this.wheelAry[wheelIndex];
      const status = wheel?.wheelStatus;
      if (!wheel || status === Status.Idle || status === Status.Stop || status === Status.BreakToBound) {
        this._speedCurves.delete(wheelIndex);
        return;
      }
      c.step++;
      let speed: number;
      if (c.step <= c.accelSteps) {
        speed = c.from + (c.peak - c.from) * GXXXX_WheelBlockController.smoothstep(c.step / c.accelSteps);
      } else {
        const raw = Math.min((c.step - c.accelSteps) / (c.totalSteps - c.accelSteps), 1);
        speed = c.peak + (c.to - c.peak) * GXXXX_WheelBlockController.smoothstep(raw);
        if (raw >= 1) this._speedCurves.delete(wheelIndex); // rotationSpeed 停在最低速度，給換結果圖用
      }
      wheel.setRotationSpeed(speed);
    });
  }
```

### 接到 `showPrewin`

```ts
  public showPrewin(wheelIndex: number): void {
    const fromSpeed = this.wheelAry[wheelIndex]?.rotationSpeed ?? 0; // super 之前先記
    super.showPrewin(wheelIndex);
    this.startPrewinSpeedCurve(wheelIndex, fromSpeed);
    // ……下接場景縮放（第 2 節）與既有的 Scatter Loop 邏輯
  }
```

---

## 2. 場景縮放

### `GXXXX_GameManager`

```ts
  @property({type: Node, displayName: 'GameRoot'})
  public gameRoot: Node = null;

  @property({type: CCFloat, displayName: '聽牌縮小比例', tooltip: '0.9 = 縮小 10%；>1 則為拉近', min: 0.1})
  public prewinShrinkRatio = 0.9;
  @property({type: CCFloat, displayName: '聽牌縮小時間(秒)', min: 0})
  public prewinShrinkDuration = 2.5;
  @property({type: CCFloat, displayName: '聽牌復原時間(秒)', min: 0})
  public prewinRestoreDuration = 0.3;

  private _baseScale: Vec3 = null;
  private _prewinShrinking = false;

  protected onLoad(): void {
    // ……
    if (this.gameRoot?.isValid) this._baseScale = this.gameRoot.scale.clone(); // 場景上的原始 scale
  }

  /** 縮到 base × ratio 後停住，等 restore */
  public playPrewinShrink(): void {
    const root = this.gameRoot;
    if (!root?.isValid || !this._baseScale) {
      console.error('[GameManager] GameRoot 沒接，跳過聽牌縮放');
      return;
    }
    const b = this._baseScale, r = this.prewinShrinkRatio;
    this._prewinShrinking = true;
    Tween.stopAllByTarget(root);
    tween(root)
      .to(this.prewinShrinkDuration, {scale: new Vec3(b.x * r, b.y * r, b.z)}, {easing: 'sineIn'})
      .start();
  }

  /** 從目前大小（縮到一半也一樣）彈回 base。quartIn = 前段幾乎不動、尾段猛彈，有力道 */
  public restorePrewinShrink(): void {
    if (!this._prewinShrinking) return;
    this._prewinShrinking = false;
    const root = this.gameRoot;
    if (!root?.isValid || !this._baseScale) return;
    Tween.stopAllByTarget(root);
    tween(root)
      .to(this.prewinRestoreDuration, {scale: this._baseScale.clone()}, {easing: 'quartIn'})
      .start();
  }

  /** 保險：起轉時如果還在縮放中，代表 hidePrewin 沒來，直接回原大小並報錯 */
  public forceResetPrewinShrink(): void {
    if (!this._prewinShrinking) return;
    console.error('[GameManager] 起轉時聽牌縮放仍未復原（hidePrewin 沒收到），強制回原大小');
    this._prewinShrinking = false;
    const root = this.gameRoot;
    if (!root?.isValid || !this._baseScale) return;
    Tween.stopAllByTarget(root);
    root.setScale(this._baseScale);
  }
```

### Controller 的觸發點

```ts
  private _prewinPlaying = false; // 「當下正在聽牌」：第一次 showPrewin ~ 最後一個聽牌輪的 hidePrewin

  public spinAll(PlayMode: GamePlayMode): Promise<void> {
    GXXXX_GameManager.instance.forceResetPrewinShrink();
    return super.spinAll(PlayMode);
  }

  public showPrewin(wheelIndex: number): void {
    // ……變速（第 1 節）
    if (!this._prewinPlaying) {
      GXXXX_GameManager.instance.playPrewinShrink();   // 這一手第一次進聽牌
    }
    this._prewinPlaying = true;
    // ……
  }

  public hidePrewin(wheelIndex: number): void {
    super.hidePrewin(wheelIndex);
    if (this.hasPrewinAfter(wheelIndex)) return;       // 後面還有聽牌輪，維持縮小
    this._prewinPlaying = false;
    GXXXX_GameManager.instance.restorePrewinShrink();  // 最後一個聽牌輪停穩
    // ……
  }

  private hasPrewinAfter(wheelIndex: number): boolean {
    const a = this._prewinAry;
    if (!a) return false;
    for (let w = wheelIndex + 1; w < a.length; w++) if (a[w] === 1) return true;
    return false;
  }
```

「只有第 N 輪聽牌才縮」的變體：把開始條件改成 `wheelIndex === this.wheelAry.length - 1`，用一次播完的 tween（縮小 → 復原串在同一條），總長設成等於 Prewin 的 `wheelStopGapTime`。

---

## 3. 每輪聽牌特效（`GXXXX_PrewinController extends PrewinController`）

```ts
  @property({type: CCString, displayName: '聽牌動畫名', tooltip: '留空自動取 spine 的第一支動畫'})
  protected prewinAnimationKey = '';

  public onLoad(): void {
    if (!this.wheelBlockController) {   // 共用層 onLoad 對 null 取值會拋錯，整個元件靜默失效
      this.wheelBlockController = director.getScene()?.getComponentInChildren(WheelBlockController) ?? null;
    }
    if (!this.wheelBlockController) {
      console.warn('[PrewinController] 找不到 WheelBlockController，聽牌演出停用');
      return;
    }
    super.onLoad();
  }

  protected onDestroy(): void {         // 共用層沒有解除訂閱
    this.wheelBlockController?.eventPrewinStart.remove(this.onPrewinStart, this);
    this.wheelBlockController?.eventPrewinFinished.remove(this.onPrewinFinish, this);
  }

  public onPrewinStart(ctrlIndex: number, wheelIndex: number): void {
    super.onPrewinStart(ctrlIndex, wheelIndex);   // 音效 + 開節點
    const sk = this.getSkeleton(wheelIndex);
    const name = this.prewinAnimationKey || sk?.skeletonData?.getRuntimeData()?.animations?.[0]?.name;
    if (!sk || !name) return;
    sk.setCompleteListener(null);                 // 先清 listener，clearTracks 會送出 end 事件
    sk.setEndListener(null);
    sk.clearTracks();
    sk.setAnimation(0, name, true);
  }

  public onPrewinFinish(ctrlIndex: number, wheelIndex: number): void {
    const sk = this.getSkeleton(wheelIndex);
    if (sk) { sk.setCompleteListener(null); sk.setEndListener(null); sk.clearTracks(); }
    super.onPrewinFinish(ctrlIndex, wheelIndex);
  }

  private getSkeleton(i: number): sp.Skeleton | null {
    const n = this.prewinObjectAry?.[i];
    return n?.isValid ? (n.getComponent(sp.Skeleton) ?? n.getComponentInChildren(sp.Skeleton)) : null;
  }
```

`prewinAudioKey` 留空時，共用層會改用 `'prewin'`。要填 AudioMixer 裡實際存在的 key（WildFrontier 用的是 `MG_SFX_Nearwin`）。

---

## WildFrontier 最終數值（給新專案當起點）

| 項目 | 值 | 存放位置 |
|------|----|---------|
| 一般轉速（Normal / SpecialGame） | 30 | 場景 `wheelRotateInfoList[0]`、`[2]` |
| Prewin `wheelStopGapTime` | 1 秒 | prefab `wheelRotateInfoList[1]` |
| 起始／峰值 | 0／0（沿用一般轉速） | 程式預設 |
| 最低速度 | 6 | 程式預設 |
| 加速段比例 | 0.15 | 程式預設 |
| 縮小比例／縮小時間／復原時間 | 0.9／2.5 秒／0.3 秒 | 場景（已序列化） |
| 圖距 | 90px（速度上限約 81） | prefab |
