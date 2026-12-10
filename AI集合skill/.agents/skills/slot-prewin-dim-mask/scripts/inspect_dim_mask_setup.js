#!/usr/bin/env node
/**
 * 聽牌壓暗＋黑張底：動手前的現況檢查（只讀，不改任何檔案）。
 *
 * 列出六件「看程式看不出來、但決定做法對不對」的事：
 *   1. 場景上的 WheelMaskController：有沒有、mask prefab / maskPool 有沒有接、節點排在 WheelBlock 前還是後
 *      （排在前面 = 黑張畫在圖騰底下；排在後面 = 蓋在圖騰上面，那就不是「底」了）
 *   2. bingo.useWheelMask 的值（各 HostSetting json）——它是報獎用的全域開關，聽牌功能不要靠打開它
 *   3. 黑張 prefab 的尺寸、顏色、透明度、用的圖（default_sprite 是圓角佔位圖，拉伸後四角透明）
 *   4. 每輪的實際格距（左右：相鄰輪中心距；上下：同輪相鄰符號距）與各尺寸下的接縫（重疊／縫隙）
 *   5. 哪些符號有 offClipping 上層複本、哪些有停輪動畫（決定壓暗要不要處理複本與動畫）
 *   6. 遊戲層 Controller / SymbolShowPrefabController 是否已經有壓暗相關程式
 *
 * 用法（在專案根目錄）：
 *   node .claude/skills/slot-prewin-dim-mask/scripts/inspect_dim_mask_setup.js \
 *     [--scene assets/Game/Scene/Scene_GXXXX_Name.scene] \
 *     [--prefab assets/Game/Prefab/WheelBlock.prefab] \
 *     [--sizes "120x90,124x91"]      # 額外想試算接縫的黑張尺寸
 */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const arg = (k, d = null) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const ROOT = process.cwd();

// ── uuid 壓縮／解壓縮（Cocos 3.x：前 5 碼 hex 保留，其餘每 3 個 hex = 2 個 base64 字元） ──
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function compressUuid(uuid) {
  const hex = uuid.replace(/-/g, '');
  let out = hex.slice(0, 5);
  for (let i = 5; i < 32; i += 3) {
    const v = parseInt(hex.substr(i, 3), 16);
    out += B64[v >> 6] + B64[v & 63];
  }
  return out;
}

function walk(dir, test, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, {withFileTypes: true})) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, test, out);
    else if (test(e.name, p)) out.push(p);
  }
  return out;
}
const rel = p => path.relative(ROOT, p).replace(/\\/g, '/');
const load = p => (p && fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null);

// 腳本 uuid（壓縮後）→ 類別檔名；資源 uuid → 路徑
const scriptByType = {};
const assetByUuid = {};
for (const m of walk(path.join(ROOT, 'assets'), n => n.endsWith('.meta'))) {
  try {
    const u = JSON.parse(fs.readFileSync(m, 'utf8')).uuid;
    if (!u) continue;
    const file = rel(m).replace(/\.meta$/, '');
    assetByUuid[u] = file;
    if (file.endsWith('.ts')) scriptByType[compressUuid(u)] = path.basename(file, '.ts');
  } catch (_) { /* ignore */ }
}
const typeOf = t => scriptByType[t] || t;

const scenePath =
  arg('--scene') ||
  walk(path.join(ROOT, 'assets/Game'), n => n.endsWith('.scene'))[0];
const prefabPath =
  arg('--prefab') ||
  walk(path.join(ROOT, 'assets/Game'), n => /^WheelBlock.*\.prefab$/.test(n))[0];
const scene = load(scenePath);
const wheelPrefab = load(prefabPath);
console.log(`scene : ${scenePath ? rel(scenePath) : '(找不到)'}`);
console.log(`prefab: ${prefabPath ? rel(prefabPath) : '(找不到)'}\n`);
if (!scene) process.exit(1);

const nodePath = id => {
  const parts = [];
  while (id !== undefined && id !== null && scene[id]) {
    parts.unshift(scene[id]._name || '(prefab)');
    id = scene[id]._parent ? scene[id]._parent.__id__ : null;
  }
  return parts.join('/');
};
const prefabInstanceName = n => {
  if (n._name || !n._prefab) return n._name;
  const pi = scene[n._prefab.__id__];
  const asset = pi && pi.asset && pi.asset.__uuid__;
  return `(prefab ${asset && assetByUuid[asset] ? path.basename(assetByUuid[asset]) : asset})`;
};

// ── 1. WheelMaskController ──
console.log('== 1. 場景上的 WheelMaskController ==');
const maskCtrls = scene
  .map((o, i) => ({o, i}))
  .filter(({o}) => o && typeof o.__type__ === 'string' && typeOf(o.__type__) === 'WheelMaskController');
let maskPrefabPath = null;
if (maskCtrls.length === 0) {
  console.log('  （沒有）→ 要先在 GameRoot 下、WheelBlock 之前建一個節點，掛 WheelMaskController + SpawnPool，');
  console.log('    並接到 AwardController.showFrameObj[0].wheelMaskControllerEx（用 Cocos MCP）');
}
for (const {o, i} of maskCtrls) {
  const nodeId = o.node.__id__;
  const maskUuid = o.mask && o.mask.__uuid__;
  maskPrefabPath = maskUuid ? assetByUuid[maskUuid] || maskUuid : null;
  const pool = o.maskPool && o.maskPool.__id__ !== undefined ? scene[o.maskPool.__id__] : null;
  console.log(`  #${i} 節點 ${nodePath(nodeId)}`);
  console.log(`     mask     = ${maskPrefabPath || '（沒接）'}`);
  console.log(`     maskPool = ${pool ? typeOf(pool.__type__) + '（已接）' : '（沒接）'}`);
  const refBy = scene
    .map((x, j) => ({x, j}))
    .filter(({x}) => x && x.wheelMaskControllerEx && x.wheelMaskControllerEx.__id__ === i);
  console.log(`     被 ${refBy.length ? refBy.map(({x, j}) => `#${j} ${typeOf(x.__type__)}.wheelMaskControllerEx`).join('、') : '（沒有任何 ShowFrameObj 參照 → 程式從 awardController.showFrameObj[0] 拿不到它）'}`);
  const parent = scene[scene[nodeId]._parent.__id__];
  const sibs = parent._children.map(c => ({id: c.__id__, name: prefabInstanceName(scene[c.__id__])}));
  const me = sibs.findIndex(s => s.id === nodeId);
  const wb = sibs.findIndex(s => /WheelBlock(?!BG)/i.test(s.name));
  console.log(`     同層順序：${sibs.map((s, k) => (k === me ? `[${s.name}]` : s.name)).join(', ')}`);
  if (wb >= 0) {
    console.log(me < wb
      ? '     → 排在 WheelBlock 之前：黑張畫在圖騰「底下」✔'
      : '     → 排在 WheelBlock 之後：黑張會「蓋住」圖騰，若要當底版要調整節點順序');
  } else {
    console.log('     → 同層找不到名稱含 WheelBlock 的節點（可能是沒改名的 prefab 實例），請在 Editor 確認它在轉輪之前');
  }
}
console.log();

// ── 2. useWheelMask ──
console.log('== 2. bingo.useWheelMask（報獎用的全域開關，聽牌功能不要靠它）==');
for (const f of walk(path.join(ROOT, 'assets/Game'), n => /HostSetting.*\.json$/i.test(n))) {
  const m = fs.readFileSync(f, 'utf8').match(/"useWheelMask"\s*:\s*(true|false)/);
  console.log(`  ${rel(f)}: ${m ? m[1] : '（沒有這個欄位）'}`);
}
console.log('  ※ true 時 AwardSet.init 會為每格 spawnMask、報獎時 showWheelMask 會用同一批黑張；聽牌自己生的黑張與它分開管理\n');

// ── 3. 黑張 prefab ──
const DEFAULT_SPRITE = '57520716-48c8-4a19-8acf-41c9f8777fb0';
const SPLASH = '7d8f9b89-4fd1-4c9f-a3ab-38ec7cded7ca';
let maskSize = null;
console.log('== 3. 黑張 prefab ==');
const mp = maskPrefabPath && fs.existsSync(path.join(ROOT, maskPrefabPath)) ? load(path.join(ROOT, maskPrefabPath)) : null;
if (!mp) console.log('  （找不到 prefab 檔）');
else {
  for (const o of mp) {
    if (!o) continue;
    if (o.__type__ === 'cc.UITransform') {
      maskSize = o._contentSize;
      console.log(`  尺寸 ${o._contentSize.width}×${o._contentSize.height}，錨點 (${o._anchorPoint.x}, ${o._anchorPoint.y})`);
    }
    if (o.__type__ === 'cc.Sprite') {
      const f = o._spriteFrame && o._spriteFrame.__uuid__ ? o._spriteFrame.__uuid__.split('@')[0] : null;
      const name = f === DEFAULT_SPRITE ? 'default_sprite（Cocos 內建圓角佔位圖：四角透明，拉伸後圓角跟著放大）✘ 建議換 default_sprite_splash'
        : f === SPLASH ? 'default_sprite_splash（2×2 純白，直角）✔'
        : f ? assetByUuid[f] || f : '（沒有圖）';
      console.log(`  圖 ${name}`);
      console.log(`  顏色 rgba(${o._color.r},${o._color.g},${o._color.b},${o._color.a})，sizeMode ${o._sizeMode}${o._sizeMode === 0 ? '（Custom，換圖不會改尺寸）' : '（不是 Custom：換圖會把尺寸改成圖的大小）'}，type ${o._type}`);
    }
    if (o.__type__ === 'cc.UIOpacity') console.log(`  UIOpacity ${o._opacity}（半透明時重疊處會比較深）`);
  }
}
console.log();

// ── 4. 格距與接縫 ──
console.log('== 4. 每輪實際格距與接縫 ==');
if (!wheelPrefab) console.log('  （找不到 WheelBlock prefab）');
else {
  const comp = (n, t) => (n._components || []).map(c => wheelPrefab[c.__id__]).find(c => c && c.__type__ === t);
  // 有 symbolAry 的元件 = 轉輪
  const wheels = wheelPrefab
    .filter(o => o && Array.isArray(o.symbolAry) && o.symbolAry.length > 1 && o.node)
    .map(o => {
      const n = wheelPrefab[o.node.__id__];
      const parent = n._parent ? wheelPrefab[n._parent.__id__] : null;
      const symNodes = o.symbolAry.map(r => wheelPrefab[wheelPrefab[r.__id__].node.__id__]);
      const ys = symNodes.map(s => s._lpos.y);
      const pitchY = Math.abs(ys[0] - ys[1]);
      const ut = comp(symNodes[0], 'cc.UITransform');
      return {
        name: n._name,
        x: n._lpos.x + (parent && parent._lpos ? parent._lpos.x : 0),
        pitchY,
        count: symNodes.length,
        symbolSize: ut ? `${ut._contentSize.width}×${ut._contentSize.height}` : '?',
      };
    })
    .sort((a, b) => a.x - b.x);
  wheels.forEach((w, k) => {
    const dx = k > 0 ? (w.x - wheels[k - 1].x).toFixed(0) : '-';
    console.log(`  ${w.name.padEnd(8)} x=${String(w.x).padStart(5)}  與左輪距 ${String(dx).padStart(4)}  上下格距 ${w.pitchY}  符號節點 ${w.symbolSize}（${w.count} 張）`);
  });
  const pitchesX = wheels.slice(1).map((w, k) => Math.round(w.x - wheels[k].x));
  const pitchesY = [...new Set(wheels.map(w => w.pitchY))];
  const sizes = [];
  if (maskSize) sizes.push([maskSize.width, maskSize.height, '目前']);
  sizes.push([Math.min(...pitchesX), Math.min(...pitchesY), '最小格距（不重疊，但寬間距處留縫）']);
  sizes.push([Math.max(...pitchesX), Math.max(...pitchesY), '最大格距（不留縫，但窄間距處重疊）']);
  for (const s of (arg('--sizes') || '').split(',').filter(Boolean)) {
    const [w, h] = s.split('x').map(Number);
    if (w && h) sizes.push([w, h, '試算']);
  }
  console.log('  ── 各尺寸的接縫（正數 = 重疊 px、負數 = 縫隙 px）──');
  for (const [w, h, label] of sizes) {
    const xs = pitchesX.map(p => w - p);
    const ys = pitchesY.map(p => h - p);
    console.log(`  ${w}×${h}（${label}）：左右 [${xs.join(', ')}]  上下 [${ys.join(', ')}]`);
  }
  if (new Set(pitchesX).size > 1) {
    console.log('  ※ 各輪左右間距不一致 → 單一 prefab 尺寸無法每個接縫都剛好；要完全貼齊需依每輪間距在程式裡設黑張寬度');
  }
}
console.log();

// ── 5. 符號的 offClipping 與停輪動畫 ──
console.log('== 5. 符號顯示設定（決定壓暗要處理哪些層）==');
const ref = r => (r && r.__id__ !== undefined ? scene[r.__id__] : r);
const shows = scene.filter(o => o && 'offClipping' in o && 'symbolID' in o);
const drops = scene.filter(o => o && 'isOffClipping' in o && 'symbolID' in o);
const showOff = shows.filter(o => o.offClipping).map(o => o.symbolID);
const dropOff = drops.filter(o => o.isOffClipping).map(o => o.symbolID);
const stopAnim = shows.filter(o => {
  const a = ref(o.wheelStopAnimaPrefabArgs);
  return a && a.animaPrefabTform;
}).map(o => o.symbolID);
console.log(`  Show 套 offClipping 上層複本：${showOff.join(', ') || '無'}`);
console.log(`  Drop 套 offClipping 上層複本：${dropOff.join(', ') || '無'}`);
console.log(`  有停輪動畫（Show 套 wheelStopAnimaPrefabArgs）：${stopAnim.join(', ') || '無'}`);
console.log('  ※ 只有上面「沒有上層複本」的符號，壓下層真身 Sprite 就等於壓到畫面上那張；有複本的（通常是 Scatter）要另外處理或排除\n');

// ── 6. 遊戲層既有程式 ──
console.log('== 6. 遊戲層既有程式 ==');
const gameScripts = walk(path.join(ROOT, 'assets/Game/Script'), n => n.endsWith('.ts'));
const find = re => gameScripts.filter(f => re.test(fs.readFileSync(f, 'utf8'))).map(rel);
console.log(`  覆寫 showPrewin：${find(/(public|protected)\s+showPrewin\s*\(/).join(', ') || '無'}`);
console.log(`  已有壓暗程式（prewinDimColor / applyPrewinDim）：${find(/prewinDimColor|applyPrewinDim/).join(', ') || '無'}`);
console.log(`  已有聽牌黑張（_prewinMasks）：${find(/_prewinMasks/).join(', ') || '無'}`);
console.log(`  SymbolShowPrefabController 子類：${find(/extends\s+SymbolShowPrefabController/).join(', ') || '無（停輪動畫壓暗需要它提供 getStopAnimNode / undim 掛勾）'}`);
