---
inclusion: always
---

# 專案結構與三層架構

本專案的最高原則:**共用模組(submodule)與遊戲(Game)嚴格分離**。
- 共用模組細節 → [[shared-modules]]
- 遊戲端邏輯與模式 → [[game]]

## 三層架構

```
┌─────────────────────────────────────────────────────────────┐
│ Layer 3 — 遊戲邏輯區 (✅ 可改)         ← 本專案工作範圍       │
│   assets/Game/            G1058* 程式 + Scene/Prefab/Audio…   │
│   assets/GameLoadingPage/ Loading 頁                          │
│   assets/BuyBonus/        BuyBonus 面板                       │
├─────────────────────────────────────────────────────────────┤
│ Layer 2 — Slot 框架 (❌ submodule,禁改)                      │
│   assets/SlotModule/  狀態機/轉輪/報獎/JP/SpecialGame/Host    │
│   assets/SlotCommon/  Slot 共用元件                           │
├─────────────────────────────────────────────────────────────┤
│ Layer 1 — 基礎設施 (❌ submodule,禁改)                       │
│   assets/CommonModule/ Audio/Network/Manager/Utility/GDK     │
│   assets/Common/       平台共用 (BottomBar/BetPopup/WinEffect)│
│   assets/0_Common/     底層框架 (StateMachine/Signal/下載器)  │
└─────────────────────────────────────────────────────────────┘
```

## 頂層目錄

```
assets/
├── 0_Common/        submodule — 共用資源/底層框架(勿改)
├── Common/          submodule — 平台共用程式(勿改)
├── CommonModule/    submodule — 共用工具/Manager(勿改)
├── SlotCommon/      submodule — Slot 共用元件(勿改)
├── SlotModule/      submodule — Slot 引擎框架(勿改)
├── Game/            ★ 本專案遊戲程式 + 場景資源
├── GameLoadingPage/ Loading 頁
├── BuyBonus/        BuyBonus 面板
└── resources/       動態載入資源
extensions/          Cocos editor 擴充
gameInfo/            遊戲設定 / 配置
profiles/            Cocos profile
scripts/             build / typecheck 腳本
docs/                完整開發文件(INDEX.md 為入口)
.kiro/steering/      本知識庫
```

## 分離原則(務必遵守)

1. **方向單一**:Game → 依賴 submodule;submodule **永不**反向依賴 Game。
2. **禁改 submodule**:需求落點先判斷層級,屬 Layer 1/2 的改動一律走 Override / Module augmentation / Framework PR(見 [[shared-modules]])。
3. **路徑用 db://**:跨層 import 一律 `db://assets/...`,不用 `../../../` 穿層。
4. **行數紀律**:單檔 < 700 行(綠);700–999(MAJOR,計劃拆);≥ 1000(BLOCKER,立即拆)。
5. **不改 @property 名稱**:改名會破壞 50+ 款遊戲共享的 scene 序列化,只允許放寬可見度。

## 新需求決策樹(摘要)

```
新需求 →
  純 G1058 視覺 / 流程?         → assets/Game/Scripts/(見 [[game]])
  要 hook 框架流程?            → Game/Scripts/Override/(extends *Extension)
  要改框架既有行為?            → Override / Module augmentation(見 [[shared-modules]])
  全遊戲都需要 / framework bug? → Framework PR(不在外包範圍)
```
完整版見 `docs/WHERE_TO_PUT_CODE.md`。
