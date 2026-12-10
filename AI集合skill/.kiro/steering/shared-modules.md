---
inclusion: always
---

# 共用模組(Submodule)— Layer 1 & 2

> 本檔描述「共用模組」邊界。所有內容皆為 **git submodule,被 50+ 款 Slot 遊戲共享,遊戲端一律禁改**。
> 遊戲端邏輯請看 [[game]];層級總覽看 [[structure]]。

## Submodule 清單

所有 submodule 皆 track `develop` 分支(`.gitmodules`):

| 路徑 | Repo | 層級 | 內容 |
|------|------|------|------|
| `assets/0_Common/` | Slot_Client_External_0_Common | L1 | StateMachine、Signal、下載器、FPS、底層 Scene/Prefab/Texture |
| `assets/Common/` | Slot_Client_External_Common | L1 | 平台共用:BottomBar、BetPopup、WinEffect、SceneLoader、iGamingSetting |
| `assets/CommonModule/` | Slot_Client_External_CommonModule | L1 | Audio、Network、Manager、Utility、Define、UIComponent |
| `assets/SlotCommon/` | Slot_Client_External_SlotCommon | L2 | Slot 共用 Components / Utils |
| `assets/SlotModule/` | Slot_Client_External_SlotModule | L2 | Slot 引擎:Host、Wheel、Award、JP、Feature、SpecialGame、Define、Network、CheatKey |

## SlotModule(Layer 2 核心)子目錄

```
SlotModule/
├── Host/         MainGameHost、MainGameFlowExtension(遊戲 hook 入口)
├── Wheel/        Wheel、WheelBlockController、WheelsBlockManager
├── Award/        AwardController
├── JP/           Jackpot 控制
├── Feature/      特色玩法
├── SpecialGame/  SpecialGameAgent、FGBase(FGBase 設計就是要被繼承)
├── Define/       SlotGDK、SlotGameData、SlotGameMediator
└── Network/      CmdSender、RemoteServerController
```

## CommonModule(Layer 1 常用)子目錄

```
CommonModule/Script/
├── Define/       PlatformData、GlobalSetting
├── ExtraType.ts  Delegate、Queue、waitForSeconds
├── Manager/      EventManager、SoundManager、BundleManager
├── Utility/      NodeProperty、Signal、Singleton、SpawnPool
└── UIComponent/  SpawnPool 等 UI 元件
```

常用 import:
```typescript
import { setOpacity, getWorldSpaceAR, setPosition, setScale } from 'db://assets/CommonModule/Script/Utility/NodeProperty';
import { waitForSeconds, Delegate, Queue } from 'db://assets/CommonModule/Script/ExtraType';
import { SpawnPool } from 'db://assets/CommonModule/Script/UIComponent/SpawnPool';
```

## 禁改規則 + 自動擋牆

**禁止直接修改任何 submodule 內的檔案。** 三道防線:

1. **Pre-commit**(`.husky/pre-commit`):staged 路徑觸碰 submodule → 直接 reject。
2. **CI boundary-check**:PR 觸碰 submodule → fail。
3. **Code review**:把 submodule 檔拷到 Game/ 改 = 重複實作 → reject。

為什麼禁改:① 50+ 遊戲共用,改一處全部受影響;② submodule pointer 鎖定測過的版本;③ Framework team 維護 submodule,遊戲端專注 Game/。

## 我需要改框架行為,怎麼辦?(三選一)

### A. Override(最常見)
在 `assets/Game/Scripts/Override/` 新增 `G1058X.ts`,extend 框架類,只覆寫你要的行為。
> 例:`Override/G1058Wheel.ts extends Wheel`,覆寫 `spinSingle()` 處理 hold symbol 隱藏。

### B. Module augmentation(只擴介面)
```typescript
declare module 'db://assets/SlotModule/Wheel/WheelBlockController' {
  interface WheelBlockController {
    changeSymbol(symbolInfo: SymbolInfomation, reset?: boolean): void;
  }
}
```

### C. Framework PR(確為框架 bug / 全遊戲需求)
開 PR 到對應 submodule repo,過 framework team review。**不在外包工作範圍**。

## 關鍵禁令

```bash
# 以下 grep 結果必須為空 —— 禁止 extends 共用 Component
grep -rn "extends MainGameHost\|extends SpecialGameAgent\|extends WheelsBlockManager\|extends AwardController" assets/Game
```
- ✗ 禁止 `@ts-ignore` 戳 submodule 的 private(改用框架提供的 public API)。
- ✗ 禁止改 submodule 的 `@property` 名稱(破壞 50+ 遊戲 scene 序列化)。
- ✗ 禁止 `import { X } from '../../../SlotModule/...'` 跨層相對路徑(走 `db://`)。

## 例外

- **Submodule 升版**:開單獨 PR 只動 `.gitmodules` 對應 commit hash,需 framework team approval。
- **Cocos 編輯 .scene / .meta**:由編輯器產出,不可手改(UUID 易斷),Inspector 改完直接 commit。
