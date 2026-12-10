#!/usr/bin/env node
// 程式特效靜態檢查：抓眼睛看不到、上線才爆的問題（掉幀、記憶體回收、不可重現、清不乾淨）。
//
//   node fx-check.mjs <檔案或資料夾>...      例：node fx-check.mjs assets/Game/Script
//
// 「每幀函式」＝ update / lateUpdate / step* / draw* / render* / tick* 的函式本體。
// 結束碼：有 [錯誤] 時為 1。

import { readFileSync, statSync, readdirSync } from "node:fs";
import { join, extname } from "node:path";

const HOT = /^\s*(?:(?:private|protected|public|static|override|async)\s+)*(update|lateUpdate|step\w*|draw\w*|render\w*|tick\w*)\s*\([^)]*\)\s*(?::\s*[\w<>[\]|, ]+)?\s*\{/;

/** 把註解與字串內容換成空白（保留換行與長度），讓後面的比對不會誤判 */
function strip(src) {
  let out = "", i = 0;
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === "/" && d === "/") { while (i < src.length && src[i] !== "\n") { out += " "; i++; } continue; }
    if (c === "/" && d === "*") { while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) { out += src[i] === "\n" ? "\n" : " "; i++; } out += "  "; i += 2; continue; }
    if (c === '"' || c === "'" || c === "`") {
      const q = c; out += q; i++;
      while (i < src.length && src[i] !== q) { if (src[i] === "\\") { out += "  "; i += 2; continue; } out += src[i] === "\n" ? "\n" : " "; i++; }
      out += q; i++; continue;
    }
    out += c; i++;
  }
  return out;
}

/** 找出每幀函式的 [起行, 迄行]（1 起算） */
function hotRanges(code) {
  const lines = code.split("\n"), ranges = [];
  for (let li = 0; li < lines.length; li++) {
    const m = lines[li].match(HOT);
    if (!m) continue;
    let depth = 0, started = false, end = li;
    outer: for (let lj = li; lj < lines.length; lj++) {
      for (const ch of lines[lj]) {
        if (ch === "{") { depth++; started = true; }
        else if (ch === "}") { depth--; if (started && depth === 0) { end = lj; break outer; } }
      }
    }
    ranges.push({ name: m[1], from: li + 1, to: end + 1 });
  }
  return ranges;
}

const RULES = [
  // [等級, 範圍(all|hot), 正規式, 訊息]
  ["警告", "all", /\bMath\.random\s*\(/, "Math.random 不可重現：特效裡要改用有種子的 FxRng（同種子同畫面，才能比對、重現 bug）；一般遊戲邏輯（隨機震動、假資料）可忽略"],
  ["錯誤", "hot", /\binstantiate\s*\(/, "每幀 instantiate：改成開場預建的物件池（借出／收回）"],
  ["錯誤", "hot", /\bnew\s+Node\s*\(/, "每幀 new Node：改成 sprite 池，開場 prewarm"],
  ["錯誤", "hot", /\bnew\s+(Material|SpriteFrame|Texture2D|ImageAsset)\s*\(/, "每幀建立材質／貼圖：建一次放模組層快取"],
  ["警告", "hot", /(?<!\bthis)\.clear\s*\(\s*\)/,"每幀 .clear()：若是 Graphics 重畫，會每幀丟掉網格造成記憶體回收掉幀（實例：Mayari2000 推輪火花每幀約 1 MB 垃圾）；改用重複使用的 Sprite"],
  ["警告", "hot", /\bnew\s+(Vec2|Vec3|Vec4|Color|Rect|Size|Quat|Mat4)\s*\(/, "每幀 new 向量／顏色：改用成員暫存物件重複使用"],
  ["警告", "hot", /\.clone\s*\(\s*\)/, "每幀 clone()：每次都配置新物件，改用暫存物件 .set()"],
  ["警告", "hot", /\btween\s*\(/, "每幀建立 tween：tween 應在觸發時建立一次；每幀位置自己算"],
  ["警告", "hot", /\baddComponent\s*\(/, "每幀 addComponent：放到初始化"],
  ["警告", "all", /\b(setTimeout|setInterval)\s*\(/, "用 setTimeout 編排：不吃 timeScale／停格，預覽逐格擷取也看不到；改用特效時間（at(t, fn)）"],
  ["警告", "all", /\bscheduleOnce\s*\(/, "用 scheduleOnce 編排特效段落：不吃特效自己的停格；段落時間建議用 at(t, fn)（流程控制器等待可以用）"],
  ["警告", "all", /\bDate\.now\s*\(|\bnew\s+Date\s*\(/, "用真實時間：不可重現、逐格擷取會錯；用特效自己的時間"],
  ["提示", "hot", /\.(map|filter|slice|concat)\s*\(/, "每幀 map／filter／slice 會配置新陣列；粒子多時改成 for 迴圈"],
  ["提示", "hot", /\bgetComponent\s*\(/, "每幀 getComponent：可以快取在成員變數"],
];

function checkFile(file) {
  const src = readFileSync(file, "utf8");
  const code = strip(src);
  const lines = code.split("\n");
  const hot = hotRanges(code);
  const inHot = (ln) => hot.find((r) => ln >= r.from && ln <= r.to);
  const out = [];
  lines.forEach((line, i) => {
    const ln = i + 1;
    for (const [lvl, scope, re, msg] of RULES) {
      if (!re.test(line)) continue;
      const h = inHot(ln);
      if (scope === "hot" && !h) continue;
      out.push({ lvl, ln, msg: h && scope === "hot" ? `${msg}（在 ${h.name}() 裡）` : msg });
    }
  });
  // 整檔規則
  if (/\bnew\s+SpriteFrame\s*\(/.test(code) && !/\.packable\s*=\s*false/.test(code)) {
    out.push({ lvl: "錯誤", ln: 0, msg: "程式產生的 SpriteFrame 沒設 packable = false：DynamicAtlas 會報 copyExternalImageToTexture" });
  }
  if (/extends\s+Component\b/.test(code) && /\bupdate\s*\(/.test(code) && !/\bonDisable\s*\(/.test(code)) {
    out.push({ lvl: "警告", ln: 0, msg: "有 update 但沒有 onDisable：節點被關掉時特效不會清空，重開會看到殘影" });
  }
  if (/\bgfx\.BlendFactor\.ONE\b/.test(code) && !/\bpackable\b/.test(code) && /\bnew\s+Texture2D\b/.test(code)) {
    out.push({ lvl: "提示", ln: 0, msg: "加色材質＋程式貼圖：確認所有加色 sprite 共用同一張貼圖與同一個材質，才能合批" });
  }
  const sortKey = { 錯誤: 0, 警告: 1, 提示: 2 };
  out.sort((a, b) => sortKey[a.lvl] - sortKey[b.lvl] || a.ln - b.ln);
  return { hot, out };
}

function walk(p, acc) {
  const st = statSync(p);
  if (st.isDirectory()) for (const n of readdirSync(p)) { if (n !== "node_modules" && !n.startsWith(".")) walk(join(p, n), acc); }
  else if ([".ts", ".js", ".mjs"].includes(extname(p))) acc.push(p);
  return acc;
}

const targets = process.argv.slice(2);
if (!targets.length) {
  console.error("用法：node fx-check.mjs <檔案或資料夾>...");
  process.exit(2);
}
let errors = 0, warns = 0;
for (const t of targets) {
  for (const file of walk(t, [])) {
    const { hot, out } = checkFile(file);
    const e = out.filter((o) => o.lvl === "錯誤").length, w = out.filter((o) => o.lvl === "警告").length;
    errors += e; warns += w;
    console.log(`\n${file}  每幀函式 ${hot.length} 個（${hot.map((h) => h.name).join("、") || "無"}）  錯誤 ${e}  警告 ${w}`);
    for (const o of out) console.log(`  [${o.lvl}] ${o.ln ? `第 ${o.ln} 行` : "整檔"}：${o.msg}`);
  }
}
console.log(`\n合計：錯誤 ${errors}、警告 ${warns}${errors ? "（有錯誤，先修）" : warns ? "（逐條確認是不是刻意的）" : "（乾淨）"}`);
process.exit(errors ? 1 : 0);
