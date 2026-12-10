// 預覽頁 requestAnimationFrame 修補——讓「瀏覽器面板隱藏／分頁在背景」時 Cocos 遊戲迴圈仍會跑。
// 用法：開預覽頁（navigate）之後「立刻」執行整份（在引擎啟動前換掉才有效；引擎啟動後才換，會沿用原本被降速的 rAF）。
// 編輯器重新編譯會自動重整預覽頁，重整後要再執行一次。
// 背景：隱藏的分頁 rAF 幾乎不觸發、setTimeout 也會被降速；MessageChannel 的訊息事件不被降速，這裡用它模擬約 60 fps 的 rAF。
// 代價：本身每幀會產生少量垃圾，量效能時先量「閒置」當基準再比。
// 注意：fx-contact.js 擷取時會暫停遊戲迴圈自己逐格推進，擷取本身不需要這個修補；需要它是為了「場景能載入完成」。
(() => {
  if (window.__fxRafPatched) return "已修補過";
  const ch = new MessageChannel();
  const q = [];
  let last = 0;
  ch.port1.onmessage = () => {
    const now = performance.now();
    if (now - last < 16) { ch.port2.postMessage(0); return; }
    last = now;
    const cbs = q.splice(0);
    for (const cb of cbs) cb(now);
  };
  window.requestAnimationFrame = (cb) => { q.push(cb); ch.port2.postMessage(0); return q.length; };
  window.__fxRafPatched = true;
  return "raf 已修補";
})();
