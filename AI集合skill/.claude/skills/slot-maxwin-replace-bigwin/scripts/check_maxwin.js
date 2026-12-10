#!/usr/bin/env node
/**
 * MaxWin（最後報獎取代 Big／Mega／Super Win）體檢
 *
 * 用法：node check_maxwin.js <專案根目錄>
 *   例：node check_maxwin.js E:/Igaming/Slot_Client_Mayari2000
 *
 * 只讀不寫。逐項列出 ✅／⚠️／❌，有 ❌ 時結束碼 1。
 * 檢查：共用層前提、報獎管理器子類（接管程式）、場景掛的是不是子類、看板腳本、
 *       看板 prefab（bundle 路徑、元件、欄位）、場景實例（選配）、衝突的 MaxWin 程式、假資料。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || '.');
const assets = path.join(root, 'assets');
if (!fs.existsSync(assets)) {
  console.error('找不到 assets 資料夾：' + assets);
  process.exit(2);
}

let fails = 0;
let warns = 0;
const ok = m => console.log('✅ ' + m);
const warn = m => (warns++, console.log('⚠️  ' + m));
const fail = m => (fails++, console.log('❌ ' + m));
const info = m => console.log('   ' + m);
const rel = p => path.relative(root, p).replace(/\\/g, '/');

const SHARED = ['SlotModule', 'SlotCommon', 'CommonModule', 'Common', '0_Common'];

function walk(dir, filter, out = []) {
  let list;
  try {
    list = fs.readdirSync(dir, {withFileTypes: true});
  } catch {
    return out;
  }
  for (const e of list) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, filter, out);
    else if (filter(p)) out.push(p);
  }
  return out;
}
const read = p => fs.readFileSync(p, 'utf8');
const metaUuid = p => {
  try {
    return JSON.parse(read(p + '.meta')).uuid;
  } catch {
    return null;
  }
};

/** Cocos 3.x 腳本 uuid 壓縮（scene／prefab 的 __type__ 用這個） */
function compressUuid(uuid) {
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const hex = uuid.replace(/-/g, '');
  let out = hex.slice(0, 5);
  for (let i = 5; i < 32; i += 3) {
    const v = parseInt(hex.slice(i, i + 3), 16);
    out += B64[v >> 6] + B64[v & 63];
  }
  return out;
}

// ───────── 1. 共用層前提 ─────────
console.log('\n== 共用層前提（做法依賴這些，不改共用檔）==');
const flowFile = walk(path.join(assets, 'SlotModule'), p => /MainGameHostFlow\.ts$/.test(p))[0];
if (flowFile && /eventCheckMaxWin\.notify\(/.test(read(flowFile))) ok('MainGameHostFlow 報獎前送 eventCheckMaxWin：' + rel(flowFile));
else fail('找不到 MainGameHostFlow 送 eventCheckMaxWin（共用模組版本不同？做法要重新評估）');

const delegateFile = walk(path.join(assets, 'CommonModule'), p => /ExtraType\.ts$/.test(p))[0];
if (delegateFile) {
  const s = read(delegateFile);
  if (/_callbacks/.test(s) && /owner/.test(s)) ok('Delegate 有 _callbacks／owner（可辨識系統訂閱）');
  else fail('Delegate 結構不同（沒有 _callbacks／owner），stripSystemMaxWin 會失效：' + rel(delegateFile));
} else warn('找不到 CommonModule ExtraType.ts，無法確認 Delegate 結構');

const inputFile = ['SlotCommon', 'SlotModule'].map(m => walk(path.join(assets, m), p => /InputControllerBase\.ts$/.test(p))[0]).find(Boolean);
if (inputFile && /onCheckMaxWin/.test(read(inputFile))) ok('下 bar InputControllerBase.onCheckMaxWin 就是系統彈窗來源');
else warn('找不到 InputControllerBase.onCheckMaxWin，系統彈窗來源可能不同');

const baseWemFile = walk(path.join(assets, 'SlotModule'), p => /[\\/]WinEffectManager\.ts$/.test(p))[0];
const baseWemType = baseWemFile && metaUuid(baseWemFile) ? compressUuid(metaUuid(baseWemFile)) : null;

// ───────── 2. 遊戲層腳本 ─────────
console.log('\n== 遊戲層腳本 ==');
const gameTs = walk(path.join(assets, 'Game'), p => p.endsWith('.ts'));
const wemFiles = gameTs.filter(p => /extends\s+WinEffectManager\b/.test(read(p)));
let wemFile = null;
let bundleName = 'Game';
let prefabPath = 'Prefab/WinEffect/MaxWin';
let boardClass = null;
if (wemFiles.length === 0) fail('assets/Game 裡沒有繼承 WinEffectManager 的子類（範本 templates/G____WinEffectManager.ts）');
else {
  wemFile = wemFiles.find(p => /installCheckMaxWinGuard/.test(read(p))) || wemFiles[0];
  const s = read(wemFile);
  const need = ['installCheckMaxWinGuard', 'stripSystemMaxWin', 'onCheckMaxWin', 'playMaxWinInsteadOfEffect', 'getMaxWinBoard'];
  const miss = need.filter(k => !s.includes(k));
  if (miss.length) fail(rel(wemFile) + ' 缺 MaxWin 接管程式：' + miss.join('、'));
  else ok('報獎管理器子類有 MaxWin 接管：' + rel(wemFile));
  if (!/eventSpin\.insert\(this\.onSpinForMaxWin/.test(s)) warn('沒有在 eventSpin 清 pending／重新接管');
  const b = s.match(/MAX_WIN_BUNDLE\s*=\s*'([^']+)'/);
  const pp = s.match(/MAX_WIN_PREFAB_PATH\s*=\s*'([^']+)'/);
  if (b) bundleName = b[1];
  if (pp) prefabPath = pp[1];
  const imp = s.match(/import\s*\{\s*(\w+_MaxWin)\s*\}/);
  if (imp) boardClass = imp[1];
  if (wemFiles.length > 1) warn('有多個 WinEffectManager 子類：' + wemFiles.map(rel).join('、'));
}

let boardFile = null;
if (boardClass) boardFile = gameTs.find(p => new RegExp('class\\s+' + boardClass + '\\b').test(read(p)));
if (!boardFile) boardFile = gameTs.find(p => /class\s+\w+_MaxWin\s+extends\s+Component/.test(read(p)));
if (!boardFile) fail('找不到看板腳本 <G>_MaxWin（範本 templates/G____MaxWin.ts）');
else {
  const s = read(boardFile);
  if (/public\s+async\s+play\(/.test(s) && /static\s+instance/.test(s)) ok('看板腳本：' + rel(boardFile));
  else fail(rel(boardFile) + ' 缺 play()／static instance');
  if (/eventCheckMaxWin/.test(s)) fail(rel(boardFile) + ' 還在接 eventCheckMaxWin：接管只能放報獎管理器，兩邊都接會重複播');
}
const boardType = boardFile && metaUuid(boardFile) ? compressUuid(metaUuid(boardFile)) : null;
if (boardFile && !boardType) fail(rel(boardFile) + ' 沒有 .meta（讓編輯器匯入一次）');

// ───────── 3. 場景 ─────────
console.log('\n== 場景 ==');
const wemType = wemFile && metaUuid(wemFile) ? compressUuid(metaUuid(wemFile)) : null;
const scenes = walk(assets, p => p.endsWith('.scene') && !SHARED.some(x => p.includes(path.sep + x + path.sep)));
let prefabUuid = null;
const bundleDir = (() => {
  const metas = walk(assets, p => p.endsWith('.meta') && !SHARED.some(x => p.includes(path.sep + x + path.sep)));
  for (const m of metas) {
    try {
      const j = JSON.parse(read(m));
      if (j.importer !== 'directory' || !j.userData || !j.userData.isBundle) continue;
      const dir = m.slice(0, -5);
      if ((j.userData.bundleName || path.basename(dir)) === bundleName) return dir;
    } catch {}
  }
  return null;
})();
const prefabFile = bundleDir ? path.join(bundleDir, prefabPath + '.prefab') : null;
if (prefabFile && fs.existsSync(prefabFile)) prefabUuid = metaUuid(prefabFile);

for (const sc of scenes) {
  const text = read(sc);
  if (!(wemType && text.includes(wemType)) && !(baseWemType && text.includes(baseWemType))) continue;
  let d;
  try {
    d = JSON.parse(text);
  } catch {
    continue;
  }
  const hasSub = wemType && d.some(o => o.__type__ === wemType);
  const hasBase = baseWemType && d.some(o => o.__type__ === baseWemType);
  if (!hasSub && !hasBase) continue;
  info(rel(sc));
  if (hasSub) ok('場景的 WinEffectManager 元件是子類（覆寫會生效）');
  else fail('場景的 WinEffectManager 還是共用類別，子類沒掛上去 → 覆寫完全不會生效（用 win-effect skill 換腳本、欄位對欄位搬值）');
  if (prefabUuid) {
    const inst = d.filter(o => o.__type__ === 'cc.PrefabInfo' && o.asset && o.asset.__uuid__ === prefabUuid);
    if (inst.length === 0) info('場景沒有 MaxWin 看板實例 → 執行期從 ' + bundleName + ' bundle 載入（可以；要放場景用 scripts/add_scene_instance.js）');
    else {
      const wemNodeIdx = d.findIndex(o => o.__type__ === 'cc.Node' && (o._components || []).some(c => d[c.__id__] && d[c.__id__].__type__ === wemType));
      const instNodeIdx = inst[0].root ? inst[0].root.__id__ : -1;
      const wemNode = d[wemNodeIdx];
      const instNode = d[instNodeIdx];
      if (wemNode && instNode && wemNode._parent && instNode._parent && wemNode._parent.__id__ === instNode._parent.__id__) {
        const ch = d[wemNode._parent.__id__]._children.map(c => c.__id__);
        if (ch.indexOf(instNodeIdx) > ch.indexOf(wemNodeIdx)) ok('場景有看板實例，排在 WinEffectManager 後面（蓋得過報獎）');
        else warn('場景看板實例排在 WinEffectManager 前面，會被報獎特效蓋住');
      } else ok('場景有看板實例（' + inst.length + ' 個）');
      if (inst.length > 1) warn('場景有多個看板實例，static instance 只會指到最後一個');
    }
  }
}

// ───────── 4. 看板 prefab ─────────
console.log('\n== 看板 prefab ==');
if (!bundleDir) fail('找不到名為 ' + bundleName + ' 的 bundle 資料夾（.meta userData.isBundle）');
else if (!fs.existsSync(prefabFile)) fail('找不到看板 prefab：' + rel(prefabFile) + '（MAX_WIN_PREFAB_PATH 要和 bundle 內路徑一致）');
else {
  ok('看板 prefab：' + rel(prefabFile));
  const d = JSON.parse(read(prefabFile));
  const comp = boardType && d.find(o => o.__type__ === boardType);
  if (!comp) fail('prefab 上沒有看板元件 ' + (boardClass || '<G>_MaxWin') + '（從 BigWin 複製來的要把報獎元件換掉）');
  else {
    const rootNode = d[comp.node.__id__];
    if (!rootNode || rootNode._parent) warn('看板元件不在 prefab 根節點');
    for (const k of ['spine', 'winLabel', 'touchBtn']) {
      if (comp[k] && comp[k].__id__ !== undefined) ok('欄位 ' + k + ' 已綁');
      else fail('欄位 ' + k + ' 沒綁');
    }
    for (const k of ['numberRoot', 'blackNode']) if (!comp[k]) warn('欄位 ' + k + ' 沒綁（' + (k === 'blackNode' ? '不壓暗' : '退場淡出作用在數字本身') + '）');
    const nodeHas = (ref, type) => {
      const n = ref && d[ref.__id__];
      const node = n && n.__type__ === 'cc.Node' ? n : n && n.node ? d[n.node.__id__] : null;
      return node && (node._components || []).some(c => d[c.__id__] && d[c.__id__].__type__ === type);
    };
    if (comp.numberRoot && !nodeHas(comp.numberRoot, 'cc.UIOpacity')) warn('數字容器沒有 UIOpacity，退場不會淡出');
    if (comp.blackNode && !nodeHas(comp.blackNode, 'cc.UIOpacity')) warn('黑幕沒有 UIOpacity，不會淡入淡出');
    if (comp.touchBtn) {
      const tn = d[comp.touchBtn.__id__];
      const ut = tn && (tn._components || []).map(c => d[c.__id__]).find(c => c.__type__ === 'cc.UITransform');
      if (ut && ut._contentSize) info('觸控範圍大小 ' + ut._contentSize.width + '×' + ut._contentSize.height + '（要蓋滿畫面含下 bar）');
    }
    const leftover = d.filter(o => /WinEffectCtrl|SpineData/.test(String(o.__type__)));
    if (leftover.length) warn('prefab 還留著舊報獎元件：' + leftover.map(o => o.__type__).join('、'));
    info('動畫 ' + comp.animIn + '／' + comp.animLoop + '／' + comp.animOut + '，音效 ' + (comp.audioIn || '-') + '／' + (comp.audioLoop || '-') + '／' + (comp.audioOut || '-') + '，自動關閉 ' + comp.autoCloseTime + ' 秒');
  }
}

// ───────── 5. 衝突 ─────────
console.log('\n== 衝突的 MaxWin 程式 ==');
let conflict = 0;
for (const p of gameTs) {
  if (p === wemFile || p === boardFile) continue;
  const s = read(p);
  const hits = [];
  if (/onCheckMaxWin/.test(s)) hits.push('onCheckMaxWin');
  if (/eventCheckMaxWin/.test(s)) hits.push('eventCheckMaxWin');
  if (/eventShowCustomMaxWin\.notify/.test(s)) hits.push('送 eventShowCustomMaxWin');
  if (/\bGame_MaxWin\b/.test(s)) hits.push('團隊 max-win skill 的 Game_MaxWin');
  if (/\bMaxWinCtrl\b/.test(s)) hits.push('MaxWinCtrl');
  if (hits.length) {
    conflict++;
    warn(rel(p) + '：' + hits.join('、') + '（同一手可能跳兩次或順序打架，逐筆確認）');
  }
}
if (!conflict) ok('assets/Game 沒有其他 MaxWin 程式');

// ───────── 6. 假資料 ─────────
console.log('\n== 測試假資料 ==');
const fakes = walk(path.join(assets, 'resources'), p => /MAXWIN|MAX_WIN|MAX-WIN/i.test(path.basename(p)) && !p.endsWith('.meta'));
if (fakes.length) fakes.forEach(f => info(rel(f)));
else warn('resources 裡沒有 MaxWin 假資料（hit_max_win: true），只能等 server 打到上限才測得到');

console.log('\n結果：❌ ' + fails + '　⚠️ ' + warns);
process.exit(fails ? 1 : 0);
