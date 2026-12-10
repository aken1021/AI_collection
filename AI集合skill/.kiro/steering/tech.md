---
inclusion: always
---

# 技術棧與開發指令

## 技術棧

| 項目 | 版本 / 工具 |
|------|-------------|
| 引擎 | Cocos Creator **3.8.8** |
| 語言 | TypeScript **5.4** |
| Runtime | Node.js **≥ 14** |
| 通訊協議 | Protobuf(`protobufjs` 7.2.3) |
| 加密 | JSEncrypt + JsSHA(`jsencrypt` / `jssha`) |
| 其他 lib | `gifuct-js`(GIF 解碼) |
| 程式碼品質 | ESLint 8.57 + Prettier 3 + Husky(pre-commit) |

## 開發指令

```bash
npm run lint           # ESLint (限 assets/Game + assets/GameLoadingPage)
npm run lint:fix       # 自動修
npm run format         # Prettier 寫入
npm run format:check   # Prettier 檢查(不寫入)
npm run typecheck      # tsconfig.game.json 範圍(scripts/typecheck.sh)
npm run spellcheck     # 拼字 audit(非 gate)
npm run check          # lint + format:check + typecheck —— commit 前必跑
```

## 自動化 Gate

- **Pre-commit**(`.husky/pre-commit`):submodule 變更偵測 + lint-staged(`eslint --fix --max-warnings 0` + `prettier --write`)。
- **CI**(`.github/workflows/code-quality.yml`):lint / format / typecheck + **boundary-check**(觸碰 submodule 直接 fail)。
- **ESLint 重點規則**:`no-explicit-any` / `no-console` / `ban-ts-comment` 全部 **error**。
- **Typecheck / lint 範圍**:僅限 `assets/Game` 與 `assets/GameLoadingPage`(submodule 不納入)。

## Commit 規則

```bash
npm run check && git commit -m "<type>: <短描述>"
```

- PR diff 控制在 **≤ 200 行**。
- Commit 前 `npm run check` 必須全綠。
- 觸碰 submodule 的 commit 會被 pre-commit + CI 雙重 reject —— 見 [[shared-modules]]。

## Import 路徑規範

```typescript
// 跨 submodule / 跨層 → 用 db:// 協議(禁止 ../../../ 跨層相對路徑)
import { SlotGDK } from 'db://assets/SlotModule/Define/SlotGDK';
import { waitForSeconds } from 'db://assets/CommonModule/Script/ExtraType';

// 同一目錄 / 同 submodule 內 → 相對路徑
import G1058GameData from '../GameData/G1058GameData';
```
