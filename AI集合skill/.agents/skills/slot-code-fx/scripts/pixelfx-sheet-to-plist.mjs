#!/usr/bin/env node
// pixelfx 精靈表（Aseprite 格式 JSON）→ Cocos Creator 可直接匯入的 plist 圖集（TexturePacker cocos2d format 3）。
//
//   node pixelfx-sheet-to-plist.mjs <pixelfx 的 .json> [輸出資料夾] [--prefix 名稱]
//
// 產出：<名稱>.plist ＋ 複製一份 <名稱>.png（plist 的 textureFileName 指向它，兩個檔要放在一起匯入）。
// 同時印出 fps、是否循環、錨點（由 pixelfx 的 pivot 換算）與建立 AnimationClip 的程式片段。

import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from "node:fs";
import { dirname, join, basename, resolve } from "node:path";

const args = process.argv.slice(2);
let prefix = null;
const pos = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--prefix") prefix = args[++i];
  else pos.push(args[i]);
}
if (!pos.length) {
  console.error("用法：node pixelfx-sheet-to-plist.mjs <sheet.json> [輸出資料夾] [--prefix 名稱]");
  process.exit(2);
}
const jsonPath = resolve(pos[0]);
const outDir = resolve(pos[1] ?? dirname(jsonPath));
const j = JSON.parse(readFileSync(jsonPath, "utf8"));
const meta = j.meta ?? {};
const px = meta.pixelfx ?? {};
const frames = Array.isArray(j.frames) ? j.frames : Object.entries(j.frames).map(([filename, f]) => ({ filename, ...f }));
if (!frames.length) throw new Error("JSON 裡沒有 frames");

const name = (prefix ?? (px.id ? px.id.replace(/\//g, "_") : basename(jsonPath, ".json"))).replace(/[^\w-]/g, "_");
const pngSrc = join(dirname(jsonPath), meta.image ?? `${basename(jsonPath, ".json")}.png`);
const pngName = `${name}.png`;
const pad = String(frames.length - 1).length;

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const items = frames.map((f, i) => {
  const r = f.frame, src = f.spriteSourceSize ?? { x: 0, y: 0, w: r.w, h: r.h }, full = f.sourceSize ?? { w: r.w, h: r.h };
  // TexturePacker 的 offset：裁切後中心相對原尺寸中心的位移（y 向上）
  const ox = src.x + src.w / 2 - full.w / 2, oy = full.h / 2 - (src.y + src.h / 2);
  const key = `${name}_${String(i).padStart(pad, "0")}.png`;
  return `\t\t<key>${esc(key)}</key>
\t\t<dict>
\t\t\t<key>aliases</key><array/>
\t\t\t<key>spriteOffset</key><string>{${ox},${oy}}</string>
\t\t\t<key>spriteSize</key><string>{${r.w},${r.h}}</string>
\t\t\t<key>spriteSourceSize</key><string>{${full.w},${full.h}}</string>
\t\t\t<key>textureRect</key><string>{{${r.x},${r.y}},{${r.w},${r.h}}}</string>
\t\t\t<key>textureRotated</key>${f.rotated ? "<true/>" : "<false/>"}
\t\t</dict>`;
});
const W = meta.size?.w, H = meta.size?.h;
const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>frames</key>
\t<dict>
${items.join("\n")}
\t</dict>
\t<key>metadata</key>
\t<dict>
\t\t<key>format</key><integer>3</integer>
\t\t<key>pixelFormat</key><string>RGBA8888</string>
\t\t<key>premultiplyAlpha</key><false/>
\t\t<key>realTextureFileName</key><string>${esc(pngName)}</string>
\t\t<key>size</key><string>{${W},${H}}</string>
\t\t<key>textureFileName</key><string>${esc(pngName)}</string>
\t</dict>
</dict>
</plist>
`;
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `${name}.plist`), plist);
copyFileSync(pngSrc, join(outDir, pngName));

const fs = px.frameSize ?? [frames[0].sourceSize?.w ?? frames[0].frame.w, frames[0].sourceSize?.h ?? frames[0].frame.h];
const pivot = px.pivot ?? [fs[0] / 2, fs[1] / 2];
const anchor = [+(pivot[0] / fs[0]).toFixed(4), +(1 - pivot[1] / fs[1]).toFixed(4)];
const fps = px.fps ?? Math.round(1000 / (frames[0].duration || 33));
console.log(`輸出：${join(outDir, name + ".plist")}  ＋  ${join(outDir, pngName)}`);
console.log(`格數 ${frames.length}、每格 ${fs[0]}x${fs[1]}、fps ${fps}、${px.loop ? "循環" : "一次性"}`);
console.log(`錨點（pivot ${pivot.join(",")} 換算）：anchor = (${anchor[0]}, ${anchor[1]})`);
console.log(`
匯入 Cocos 後：
- png 的貼圖過濾改 nearest（像素風才不糊），壓縮選不壓縮或無損。
- 播放（SpriteAtlas → AnimationClip）：
    const sfs = atlas.getSpriteFrames().sort((a, b) => a.name.localeCompare(b.name));
    const clip = AnimationClip.createWithSpriteFrames(sfs, ${fps});
    clip.name = "${name}";
    clip.wrapMode = AnimationClip.WrapMode.${px.loop ? "Loop" : "Normal"};
    anim.addClip(clip); anim.play("${name}");
- Sprite 節點的 UITransform anchor 設成 (${anchor[0]}, ${anchor[1]})，特效原點才會對準。`);
