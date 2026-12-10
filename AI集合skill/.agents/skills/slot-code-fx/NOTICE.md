# 來源與授權

本 skill 的方法、品質標準與症狀對照表改寫自：

- **pixelfx**（https://github.com/patch-gg/pixelfx）——MIT License, Copyright (c) Patch。
  參考了 `skills/pixelfx/SKILL.md`、`docs/AUTHORING.md` 的工作流程（草稿 → 出聯絡表 → 看 → 修）、品質標準、「act」（打擊感）概念與聯絡表的呈現方式。
- **Hugo Duprez**，[How to make (good) pixel art effects with Claude](https://www.spritefusion.com/blog/how-to-make-good-pixel-art-effects-with-claude)
  與 [Sprite Fusion 開源特效](https://www.spritefusion.com/pixel-art-vfx)（MIT）——「程式是黏土、相信眼睛、餵參考」。

本 skill 未複製 pixelfx 的程式碼；Cocos 範本（`templates/CodeFx.template.ts`）、腳本皆為重新撰寫，
程式貼圖與加色材質的做法來自 Slot_Client_Mayari2000 的 `G1111_FeatureFx.ts`。

使用 pixelfx 函式庫匯出的精靈表時，依其 MIT 授權可商用；pixelfx 倉庫內 `gallery/fonts` 的字型不在 MIT 範圍內，不要拿來用。
