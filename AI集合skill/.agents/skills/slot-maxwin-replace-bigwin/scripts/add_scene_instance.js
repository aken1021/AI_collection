#!/usr/bin/env node
/**
 * 把 MaxWin 看板 prefab 以「prefab 實例」放進場景，排在報獎管理器（WinEffectManager）節點的下一個位置。
 * 選配：場景沒有實例時，報獎管理器執行期也會從 bundle 載入看板。
 *
 * 用法：node add_scene_instance.js <場景.scene> <看板.prefab> [--after WinEffectManager] [--name MaxWin] [--write]
 *   預設只乾跑（印出會做什麼）；加 --write 才寫檔。寫檔前原檔備份到系統暫存資料夾。
 *
 * 注意：
 * - 編輯器開著這個場景時，寫檔後要 reimport 場景＋重新開場景（cocos MCP project_reimport_asset、scene_open_scene），
 *   不要讓編輯器用舊內容存回去蓋掉；最保險是編輯器關著或先切到別的場景再寫。
 * - 用 Node 的 JSON.stringify(d, null, 2) 寫回（和編輯器格式一致；Python 的浮點數格式不同會造成大量 diff）。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const opt = (k, def) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : def;
};
const scenePath = args[0];
const prefabPath = args[1];
const afterName = opt('--after', 'WinEffectManager');
const instName = opt('--name', 'MaxWin');
const doWrite = args.includes('--write');
if (!scenePath || !prefabPath || scenePath.startsWith('--') || prefabPath.startsWith('--')) {
  console.error('用法：node add_scene_instance.js <場景.scene> <看板.prefab> [--after WinEffectManager] [--name MaxWin] [--write]');
  process.exit(2);
}

const raw = fs.readFileSync(scenePath, 'utf8');
const d = JSON.parse(raw);
if (JSON.stringify(d, null, 2) !== raw) {
  console.warn('⚠️  場景重新序列化後和原檔不完全相同（格式差異），寫回時 diff 可能較大');
}

const prefabUuid = JSON.parse(fs.readFileSync(prefabPath + '.meta', 'utf8')).uuid;
const pf = JSON.parse(fs.readFileSync(prefabPath, 'utf8'));
const pfRoot = pf.find(o => o.__type__ === 'cc.Node' && !o._parent);
const pfRootInfo = pfRoot && pfRoot._prefab ? pf[pfRoot._prefab.__id__] : null;
if (!pfRootInfo || !pfRootInfo.fileId) throw new Error('讀不到 prefab 根節點的 fileId');
const rootFileId = pfRootInfo.fileId;

// 已經有實例就不再加
const existing = d.filter(o => o.__type__ === 'cc.PrefabInfo' && o.asset && o.asset.__uuid__ === prefabUuid);
if (existing.length) {
  console.log('場景已經有這個 prefab 的實例（' + existing.length + ' 個），不處理');
  process.exit(0);
}

// 找報獎管理器節點（名稱相同的取第一個）
const afterIdx = d.findIndex(o => o.__type__ === 'cc.Node' && o._name === afterName);
if (afterIdx < 0) throw new Error('場景找不到節點：' + afterName);
const parentRef = d[afterIdx]._parent;
if (!parentRef) throw new Error(afterName + ' 沒有父節點');
const parent = d[parentRef.__id__];
const pos = parent._children.findIndex(c => c.__id__ === afterIdx);

// 同名的非 prefab 節點（手動拖進來又被拆開的）只提醒，不自動刪
const loose = d.filter(o => o.__type__ === 'cc.Node' && o._name === instName && o._parent && o._parent.__id__ === parentRef.__id__);
if (loose.length) console.warn('⚠️  ' + parent._name + ' 底下已有同名節點 ' + instName + '（不是這個 prefab 的實例），請確認要不要先刪掉');

const B = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const fid = () => Array.from({length: 22}, () => B[Math.floor(Math.random() * 64)]).join('');

const n = d.length;
const [NODE, PI, INS, O1, T, O2, O3, O4] = [0, 1, 2, 3, 4, 5, 6, 7].map(k => n + k);
d.push(
  {__type__: 'cc.Node', _objFlags: 512, _parent: {__id__: parentRef.__id__}, _prefab: {__id__: PI}, __editorExtras__: {}},
  {
    __type__: 'cc.PrefabInfo',
    root: {__id__: NODE},
    asset: {__uuid__: prefabUuid, __expectedType__: 'cc.Prefab'},
    fileId: fid(),
    instance: {__id__: INS},
    targetOverrides: null,
    nestedPrefabInstanceRoots: null,
  },
  {
    __type__: 'cc.PrefabInstance',
    fileId: fid(),
    prefabRootNode: null,
    mountedChildren: [],
    mountedComponents: [],
    propertyOverrides: [{__id__: O1}, {__id__: O2}, {__id__: O3}, {__id__: O4}],
    removedComponents: [],
  },
  {__type__: 'CCPropertyOverrideInfo', targetInfo: {__id__: T}, propertyPath: ['_name'], value: instName},
  {__type__: 'cc.TargetInfo', localID: [rootFileId]},
  {__type__: 'CCPropertyOverrideInfo', targetInfo: {__id__: T}, propertyPath: ['_lpos'], value: {__type__: 'cc.Vec3', x: 0, y: 0, z: 0}},
  {__type__: 'CCPropertyOverrideInfo', targetInfo: {__id__: T}, propertyPath: ['_lrot'], value: {__type__: 'cc.Quat', x: 0, y: 0, z: 0, w: 1}},
  {__type__: 'CCPropertyOverrideInfo', targetInfo: {__id__: T}, propertyPath: ['_euler'], value: {__type__: 'cc.Vec3', x: 0, y: 0, z: 0}},
);
parent._children.splice(pos + 1, 0, {__id__: NODE});

// 場景根的 PrefabInfo 要登記巢狀 prefab 實例
const sceneObj = d.find(o => o.__type__ === 'cc.Scene');
if (!sceneObj || !sceneObj._prefab) throw new Error('找不到 cc.Scene 的 PrefabInfo');
const sceneInfo = d[sceneObj._prefab.__id__];
if (!Array.isArray(sceneInfo.nestedPrefabInstanceRoots)) sceneInfo.nestedPrefabInstanceRoots = [];
sceneInfo.nestedPrefabInstanceRoots.push({__id__: NODE});

console.log('prefab uuid ' + prefabUuid + '，根 fileId ' + rootFileId);
console.log('放在 ' + parent._name + ' 底下第 ' + (pos + 1) + ' 個位置（' + afterName + ' 的下一個），節點名 ' + instName + '，新物件 #' + NODE + '～#' + O4);

if (!doWrite) {
  console.log('乾跑完成；加 --write 才會寫檔');
  process.exit(0);
}
const bak = path.join(os.tmpdir(), path.basename(scenePath) + '.' + Date.now() + '.bak');
fs.copyFileSync(scenePath, bak);
fs.writeFileSync(scenePath, JSON.stringify(d, null, 2));
console.log('已寫入；原檔備份：' + bak);
