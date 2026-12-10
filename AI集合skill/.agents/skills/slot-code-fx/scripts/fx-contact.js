// 特效聯絡表（contact sheet）——在 Cocos Creator 3.8 預覽頁執行
// 用法：用 javascript_tool 把整份貼進預覽頁執行一次（定義 window.fxContact），再呼叫：
//
//   await fxContact({
//     name: "burst-v1",                         // 存檔名（fx-sink 存成 <outDir>/burst-v1.png）
//     node: "Canvas/Root/WheelBlockRoot",       // 擷取中心：節點路徑（cc.find）或節點；也可給 center: {x, y}（世界座標）
//     size: [420, 420],                         // 擷取範圍（設計解析度像素）
//     play: () => fx.burst(target, { power: 1 }),// 觸發特效（第 0 格之前呼叫，可回傳 Promise）
//     duration: 1.6, fps: 30, frames: 18,       // 取樣：總秒數、步進 fps、聯絡表張數
//     probe: () => fx.particles.length,         // 選配：每格記一個數字（粒子數等）
//     idle: () => !fx.alive(),                  // 選配：最後一格時應該已清空
//   });
//
// 逐格模式（看動態，不是看取樣）：every: 2.5 → 30 fps 步進下每 2.5 步取一張＝12 fps 連續格。
// 原理：先 cc.game.pause() 停掉遊戲迴圈，再自己 cc.director.tick(1/fps) 一步一步推，
// 每步渲染完立刻把畫布裁切畫進聯絡表，所以預覽面板隱藏、手機很慢都不影響結果，而且每次結果相同。
// 結果：頁面上蓋一層聯絡表（點一下關掉）；sink 有開時 POST 到 fx-sink.mjs 存成 PNG，回傳路徑。

(function () {
  const CC = window.cc;
  if (!CC) throw new Error("找不到全域 cc：請在 Cocos 預覽頁執行");

  function resolveNode(n) {
    if (!n) return null;
    if (typeof n === "string") return CC.find(n) || findByName(CC.director.getScene(), n);
    return n;
  }
  function findByName(root, name) {
    if (!root) return null;
    if (root.name === name) return root;
    for (const c of root.children) {
      const f = findByName(c, name);
      if (f) return f;
    }
    return null;
  }
  function cameraFor(node) {
    const scene = CC.director.getScene();
    const cams = scene.getComponentsInChildren(CC.Camera);
    const layer = node ? node.layer : CC.Layers.Enum.UI_2D;
    return cams.find((c) => c.enabledInHierarchy && (c.visibility & layer)) || cams[0];
  }

  window.fxContact = async function fxContact(opt = {}) {
    const {
      play, duration = 1.5, fps = 30, frames = 16, every = 0,
      node = null, center = null, size = [360, 360], zoom = 1, cols = 6,
      probe = null, idle = null, name = "fx", title = "",
      sink = "http://127.0.0.1:47123/save", show = true, settle = 0,
    } = opt;
    const canvas = CC.game.canvas;
    const target = resolveNode(node);
    const cam = cameraFor(target);
    if (!cam) throw new Error("找不到 Camera");

    // 擷取範圍：世界座標 → 螢幕像素（左下原點）→ 畫布像素（左上原點）
    const world = center ? new CC.Vec3(center.x, center.y, 0) : target ? target.worldPosition.clone() : null;
    if (!world) throw new Error("請給 node 或 center");
    const scr = cam.worldToScreen(world, new CC.Vec3());
    const k = canvas.height / (cam.orthoHeight * 2); // 每個設計像素＝幾個畫布像素
    const sw = Math.round(size[0] * k), sh = Math.round(size[1] * k);
    const sx = Math.round(scr.x - sw / 2), sy = Math.round(canvas.height - scr.y - sh / 2);

    const N = Math.max(2, Math.ceil(duration * fps) + 1);
    const picks = new Set();
    if (every > 0) for (let f = 0; f < N; f += every) picks.add(Math.round(f));
    else for (let j = 0; j < frames; j++) picks.add(Math.round((j * (N - 1)) / Math.max(1, frames - 1)));
    const order = [...picks].sort((a, b) => a - b);

    const cw = Math.round(size[0] * zoom), ch = Math.round(size[1] * zoom);
    const pad = 6, head = 34, lab = 16;
    const nc = Math.min(cols, order.length), nr = Math.ceil(order.length / nc);
    const sheet = document.createElement("canvas");
    sheet.width = pad + nc * (cw + pad);
    sheet.height = head + nr * (ch + lab + pad) + pad;
    const g = sheet.getContext("2d");
    g.fillStyle = "#0c0c10";
    g.fillRect(0, 0, sheet.width, sheet.height);
    g.imageSmoothingEnabled = true;

    const wasPaused = CC.game.isPaused();
    CC.game.pause();
    const base = document.createElement("canvas");
    base.width = sw; base.height = sh;
    const bg2 = base.getContext("2d", { willReadFrequently: true });
    const ms = [];
    const notes = [];
    let probeMax = null;
    try {
      // 播放前的畫面（用來比對最後一格有沒有清乾淨）
      CC.director.tick(1e-4);
      bg2.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
      for (let i = 0; i < settle; i++) CC.director.tick(1 / fps);

      const r = play && play();
      if (r && typeof r.then === "function") await r;

      let cell = 0;
      for (let i = 0; i < N; i++) {
        const t0 = performance.now();
        CC.director.tick(i === 0 ? 1e-4 : 1 / fps);
        ms.push(performance.now() - t0);
        const pv = probe ? probe() : null;
        if (typeof pv === "number") probeMax = Math.max(probeMax ?? pv, pv);
        if (!picks.has(i)) continue;
        const col = cell % nc, row = Math.floor(cell / nc);
        const x = pad + col * (cw + pad), y = head + row * (ch + lab + pad);
        g.fillStyle = "#16161c";
        g.fillRect(x, y + lab, cw, ch);
        g.drawImage(canvas, sx, sy, sw, sh, x, y + lab, cw, ch);
        g.fillStyle = "#9aa0b4";
        g.font = "12px monospace";
        g.fillText(`${i}  ${(i / fps).toFixed(2)}s${pv != null ? "  " + pv : ""}`, x + 2, y + 12);
        cell++;
      }

      // 結尾檢查：idle() 與「最後一格 vs 播放前」的像素差
      const last = document.createElement("canvas");
      last.width = sw; last.height = sh;
      const lg = last.getContext("2d", { willReadFrequently: true });
      lg.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
      const A = bg2.getImageData(0, 0, sw, sh).data, B = lg.getImageData(0, 0, sw, sh).data;
      let diff = 0;
      for (let p = 0; p < A.length; p += 4) {
        if (Math.abs(A[p] - B[p]) > 24 || Math.abs(A[p + 1] - B[p + 1]) > 24 || Math.abs(A[p + 2] - B[p + 2]) > 24) diff++;
      }
      const diffPct = (100 * diff) / (sw * sh);
      if (idle) notes.push(idle() ? "結束已清空" : "結束時特效還在（一次性特效要在 duration 內清空，或把 duration 拉長）");
      notes.push(`最後一格與播放前差 ${diffPct.toFixed(1)}% 像素${diffPct > 2 ? "（背景若有動態可忽略，否則代表沒清乾淨）" : ""}`);
    } finally {
      if (!wasPaused) CC.game.resume();
    }

    const avg = ms.slice(1).reduce((a, b) => a + b, 0) / Math.max(1, ms.length - 1);
    const max = Math.max(...ms.slice(1));
    const header = `${title || name}  ${size[0]}x${size[1]}  ${duration}s  ${N}f@${fps}  ${every > 0 ? "逐格" : "取樣"}  tick 平均 ${avg.toFixed(1)}ms 最大 ${max.toFixed(1)}ms${probeMax != null ? "  probe 最大 " + probeMax : ""}`;
    g.fillStyle = "#e8e8f0";
    g.font = "14px monospace";
    g.fillText(header, pad, 16);
    g.fillStyle = "#c0a060";
    g.font = "12px monospace";
    g.fillText(notes.join("   "), pad, 30);

    const result = { name, frames: N, sampled: order.length, tickAvgMs: +avg.toFixed(2), tickMaxMs: +max.toFixed(2), probeMax, notes, crop: [sx, sy, sw, sh], saved: null };
    if (sink) {
      try {
        const blob = await new Promise((r) => sheet.toBlob(r, "image/png"));
        const res = await fetch(`${sink}?name=${encodeURIComponent(name)}`, { method: "POST", body: blob, headers: { "Content-Type": "image/png" } });
        result.saved = (await res.json()).path;
      } catch (e) {
        result.saved = null;
        result.sinkError = String(e && e.message ? e.message : e);
      }
    }
    if (show) {
      const old = document.getElementById("__fxContact");
      if (old) old.remove();
      const img = document.createElement("img");
      img.id = "__fxContact";
      img.src = sheet.toDataURL("image/png");
      img.style.cssText = "position:fixed;left:0;top:0;max-width:100vw;max-height:100vh;z-index:99999;background:#0c0c10;cursor:pointer;image-rendering:auto";
      img.onclick = () => img.remove();
      document.body.appendChild(img);
    }
    return result;
  };
  // ── 小工具 ──

  /** 取類別：預覽頁全域 cc 不一定有（例如 cc.UITransform 是 undefined），自訂元件也要用名稱取 */
  window.fxClass = function fxClass(name) {
    const short = name.startsWith("cc.") ? name.slice(3) : null;
    return (short && CC[short]) || CC.js.getClassByName(name);
  };

  /** 關掉名稱含 Loading 的節點（Loading 頁常蓋住盤面）；回傳關掉的名稱 */
  window.fxHideLoading = function fxHideLoading(pattern = /loading/i) {
    const off = [];
    const walk = (n, d) => {
      if (pattern.test(n.name) && n.active) off.push(n);
      if (d < 8) n.children.forEach((c) => walk(c, d + 1));
    };
    walk(CC.director.getScene(), 0);
    off.forEach((n) => (n.active = false));
    return off.map((n) => n.name);
  };

  /** 等到 test() 成立（例：場景名稱、元件類別已註冊），最多 ms 毫秒；javascript 工具有逾時限制時分次呼叫 */
  window.fxWait = function fxWait(test, ms = 40000) {
    return new Promise((r) => {
      const t0 = Date.now();
      const h = setInterval(() => {
        let ok = false;
        try { ok = !!test(); } catch (e) { ok = false; }
        if (ok || Date.now() - t0 > ms) { clearInterval(h); r(ok); }
      }, 300);
    });
  };

  return "fxContact、fxClass、fxHideLoading、fxWait 已就緒";
})();
