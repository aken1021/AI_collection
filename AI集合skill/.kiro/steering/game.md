---
inclusion: fileMatch
fileMatchPattern: ['assets/Game/**', 'assets/GameLoadingPage/**', 'assets/BuyBonus/**']
---

# 遊戲端邏輯 — G1058(Layer 3,✅ 可改)

> 本檔描述「遊戲」工作範圍。共用框架邊界看 [[shared-modules]];層級總覽看 [[structure]]。

## Game/Scripts 目錄

```
assets/Game/Scripts/
├── G1058GameManager.ts   入口 Singleton,接收 startGameData
├── G1058JpControl.ts     Jackpot 控制
├── GameData/             全域狀態(G1058GameData、enum、interface)
├── Override/             框架 Hook/Extension(MainGameFlow、Symbol、Wheel)
├── Controller/           場景控制器(MainGameController、WildCtrl、Firecracker)
├── Common/               遊戲工具(Audio、Utils、HoldSymbol、FlyObject)
├── FreeGame/             免費遊戲 / MoneyGong / PrizeBoost / SmallGames(含 States/)
├── MainGame/             主遊戲視覺元件(Firecracker)
└── Test/                 測試
```
其他 Game 資源:`Scene/Scene_G1058_MoneyGong.scene`、`Prefab/`、`Audio/`、`Animation/`、`Spine/`、`Texture/`、`Shader/`。

## 核心設計模式

### 1. Hook/Extension(禁止繼承共用 Component)
新遊戲一律用 Flow Extension,**禁止** `extends MainGameHost / SpecialGameAgent / WheelsBlockManager / AwardController`。

```typescript
// ✓ 正確
@ccclass('G1058MainGameFlow')
export class G1058MainGameFlow extends MainGameFlowExtension {
  protected async onBeforeShowAward(): Promise<void> { /* 金幣/Wild 收集 */ }
  protected async onBeforeAfterShowAward(): Promise<void> { /* 金幣發送/爆破 */ }
}
```

可覆寫 hook 時機:

| Hook | 觸發時機 | 用途 |
|------|----------|------|
| `onBeforeShowAward` | ShowAward 前 | 金幣收集、Wild 收集 |
| `onBeforeAfterShowAward` | AfterShowAward 前 | 金幣發送、鞭炮爆破 |
| `onBeforeSpin` | Spin 前 | UI 收合、鏡頭動畫 |
| `onBeforeReadyToSpin` | ReadyToSpin 前 | idle 條件等待 |

### 2. Controller + Flow 抽離
場景 `@ccclass` Component 當 **orchestrator**(持 `@property` 引用,< 250 行),重邏輯抽到同目錄 `.ts` 的 standalone async functions。

```typescript
@ccclass('G1058MainGameController')
export class G1058MainGameController extends Component {
  @property(...) public flyObjectPool: SpawnPool = null;
  public checkGoldCollect(): Promise<boolean> { return checkGoldCollectImpl(this); }
}
export function checkGoldCollectImpl(ctrl: G1058MainGameController): Promise<boolean> { /* ... */ }
```
已套用:`Controller/G1058MainGameFlow.ts`、`Controller/G1058WildFlight.ts`、`FreeGame/G1058FreeGameLifecycle.ts`、`FreeGame/G1058MoneyGongFlow.ts`、`FreeGame/G1058SmallGamesFlow.ts`。

### 3. Scene-bound Singleton(GameData)
```typescript
@ccclass('G1058GameData')
export default class G1058GameData extends Component {
  private static _instance: G1058GameData = null;
  public static get instance(): G1058GameData { return this._instance; }
  public onLoad(): void { G1058GameData._instance = this; }
}
```
跨 Controller 共享狀態放這裡(jpValue、curGameType、symbolLevelUpMulti);場景切換自動 destroy + reinit;純常數用 `static`(如 `GOLD_SYMBOL_ID = 2`)。

### 4. Delegate 事件系統
```typescript
SlotGDK.instance.receiveSpinData.insert(this.receiveSpinData, this);  // start() 註冊
SlotGDK.instance.receiveSpinData.remove(this.receiveSpinData, this);  // onDestroy() 解除
```
事件流:
```
Server JSON → CmdSender → SlotGDK.receiveStartGame / receiveSpinData
  → G1058MainGameController.receiveSpinData → parse SpinExtraInfoArgs
  → G1058WildCtrl.receiveSpinData → scanWildCollects
  → G1058GameData.instance(共享狀態)
```

## MainGameHost 狀態機

```
ProcessStart → ReadyToSpin → Spin → WaitForSpinRequestCallBack →
WaitForWheelStop → WheelsAllStopped → ShowAward → AfterShowAward → ProcessFinish
```
G1058 注入點:
1. `onBeforeShowAward`:`checkGoldCollect()` → `checkWildCollect()` → `checkWildSend()`
2. `onBeforeAfterShowAward`:`checkGoldSend()` → `firecrackerBoom()` → 進特殊遊戲

暫停狀態機要用嵌套安全的 `runWithProcessPaused`:
```typescript
// ✓
await mainGameHost.runWithProcessPaused(async () => { await this.playCollectAnim(); });
// ✗ 禁止手動成對 setStopProcess(true/false)
```

## 命名規範

| 項目 | 規則 | 範例 |
|------|------|------|
| 遊戲檔案 | `G1058` 前綴 | `G1058MainGameController.ts` |
| Controller | 場景元件,`@ccclass` | `G1058WildCtrl` |
| Flow 模組 | 抽出的純函式檔(Controller/ 下) | `G1058MainGameFlow.ts` |
| Override | 框架擴展(extends *Extension) | `Override/G1058MainGameFlow.ts` |
| Data class | 對應 server JSON | `SpinExtraInfoArgs`、`StartExtraInfoArgs` |
| 音效 enum | `G1058SFX` / `G1058BGM` | `G1058Audio.playSFX(G1058SFX.Mystery1)` |
| 介面/型別 | camelCase,對應 server snake_case | `mysteryCollectData` |

## 檔案行數標準(R-COMP-001)

| 門檻 | 等級 |
|------|------|
| < 700 | ✅ 通過 |
| 700–999 | 🟡 MAJOR,計劃拆 |
| ≥ 1000 | 🔴 BLOCKER,立即拆 |

拆法:抽 helper module(取 instance 為第一參數)→ class 留 1 行委派 wrapper → 欄位視需要升 public(**不改 @property 名稱**)。

## 新增功能步驟

1. 在 `GameData/G1058GameData.ts` 定義 data interface。
2. 在 `Controller/` 建場景 Component(orchestrator,< 250 行)。
3. 重邏輯抽到同目錄 Flow 模組(standalone async functions)。
4. 需 hook 主流程 → `Override/G1058MainGameFlow.ts` 加 hook。
5. 音效定義加到 `Common/G1058Audio.ts`。

## 特殊遊戲(FreeGame)

- 繼承 `FGBase`(允許,FGBase 設計就是被繼承)。
- 狀態機放 `FreeGame/States/`。
- 流程抽到 `G1058FreeGameLifecycle.ts` / `G1058FreeGameSetup.ts` / `G1058FreeGameRequest.ts`。
- 共用 Refs 抽到 `G1058CoreRefs.ts`、`G1058FlyObjectRefs.ts`。

## Server 資料結構

```typescript
// StartGame extra_info
interface StartExtraInfoArgs {
  jackpot_odds: number[];                          // JP 賠付
  fake_mystery: { main: {}, fever: {} };           // 假金幣值(client 隨機)
  firecracker: Record<lineBet, firecrackerData>;   // 各投注段爆竹進度
  wild_feature: Record<lineBet, number[]>;         // Wild 收集值 [左, 右]
  max_firecracker: number;                         // 最大爆竹進度
  wild_collect_level: Record<lineBet, number[]>;   // 聚寶盆視覺階段
}
// Spin extra_info
interface SpinExtraInfoArgs {
  mystery_value: {};                  // 金幣圖騰數值
  mystery_collect: mysteryCollectData[]; // 收集到爆竹的金幣
  wild_collect: wildCollectData;      // Wild 收集(舊版)
  accumulate_wild_collect: number[];  // Wild 累積值 [左, 右](新版)
  wild_feature_info: wildFeatureInfo; // Wild 玩法觸發
  perform_pos: performPosData[];      // 需替換成金幣圖騰的座標
  jackpot_value: {};                  // JP 累積值
}
```

## 關鍵禁令(遊戲端)

- ✗ 不 `extends` 共用 Component(用 Extension hook)。
- ✗ 不 `@ts-ignore` 戳 submodule private。
- ✗ 不改 `@property` 名稱(破壞 scene 序列化)。
- ✗ 不直接改 / 拷貝 submodule 檔(見 [[shared-modules]])。
