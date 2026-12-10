---
inclusion: always
---

# 產品概覽 — G1058 MoneyGong

## 這是什麼

**Slot_Client_MoneyGong** 是 Cocos Creator 3.8.8 開發的線上老虎機(Slot)遊戲,遊戲代號 **G1058 MoneyGong**(招財money锣 / 鞭炮主題)。

## 定位

- 是 **Slot 系列的範例 / 樣板專案**,示範如何在共用 submodule 框架之上,只寫遊戲端邏輯。
- 共用框架(submodule)被 **50+ 款 Slot 遊戲**共享;本專案是其中一款,也是新人 / 外包入職的參考實作。

## 核心玩法元素

| 元素 | 說明 |
|------|------|
| MainGame | 主遊戲轉輪 + 報獎 |
| Mystery / 金幣圖騰 | 收集金幣值,集滿鞭炮觸發爆破 |
| Wild 收集 | 左右聚寶盆累積 Wild,觸發 Wild 玩法 |
| Firecracker(鞭炮) | 各投注段累積進度,爆破進入特殊遊戲 |
| FreeGame | 免費遊戲 / MoneyGong / PrizeBoost / SmallGames |
| Jackpot | JP 賠付與累積 |
| BuyBonus | 購買 Bonus 面板 |

## 邊界一句話

**遊戲端只改 `assets/Game/` 與 `assets/GameLoadingPage/`;所有 submodule(共用模組)一律禁改。** 細節見 [[shared-modules]] 與 [[structure]]。

## 文件入口

完整開發文件集中在 `docs/INDEX.md`。本 steering 知識庫是其精煉版,供 AI 與日常開發快速取用。
