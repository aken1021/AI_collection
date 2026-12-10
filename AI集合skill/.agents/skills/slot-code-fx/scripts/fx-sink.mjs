#!/usr/bin/env node
// 接收 fx-contact.js 送來的聯絡表 PNG，存到本機讓 Claude 用 Read 看圖。
//
//   node fx-sink.mjs [輸出資料夾] [--port 47123]
//
// 只綁 127.0.0.1；檔名只留英數、點、底線、連字號。
// 預設輸出到系統暫存資料夾的 fx-records/。不要指到專案的 assets 底下：Cocos 會把 PNG 當資源匯入。

import { createServer } from "node:http";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
let port = 47123, out = join(tmpdir(), "fx-records");
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--port") port = +args[++i];
  else out = args[i];
}
out = resolve(out);
mkdirSync(out, { recursive: true });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Private-Network": "true",
};

createServer((req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  // 預覽頁一行載入擷取工具：eval(await (await fetch("http://127.0.0.1:47123/fx-contact.js")).text())
  if (req.method === "GET" && url.pathname === "/fx-contact.js") {
    res.writeHead(200, { ...cors, "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(readFileSync(join(HERE, "fx-contact.js")));
  }
  if (req.method !== "POST" || url.pathname !== "/save") { res.writeHead(404, cors); return res.end(); }
  const name = (url.searchParams.get("name") || "fx").replace(/[^\w.-]/g, "_").slice(0, 80);
  const chunks = [];
  let size = 0;
  req.on("data", (c) => {
    size += c.length;
    if (size > 40 * 1024 * 1024) req.destroy();
    else chunks.push(c);
  });
  req.on("end", () => {
    const file = join(out, name.endsWith(".png") ? name : `${name}.png`);
    writeFileSync(file, Buffer.concat(chunks));
    console.log(`存檔 ${file}  ${(size / 1024).toFixed(0)} KB`);
    res.writeHead(200, { ...cors, "Content-Type": "application/json" });
    res.end(JSON.stringify({ path: file }));
  });
}).listen(port, "127.0.0.1", () => console.log(`fx-sink 就緒：http://127.0.0.1:${port}/save → ${out}`));
