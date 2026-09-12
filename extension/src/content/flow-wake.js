// BMKODE STORY — content script ในแท็บ Flow: ทำแค่สะกิด service worker ให้ลองต่อ bridge (แท็บ Flow มักเปิดค้างไว้)
(() => {
  if (window.__BMK_FLOW_WAKE) return;
  window.__BMK_FLOW_WAKE = 1;
  setInterval(() => { try { chrome.runtime.sendMessage({ type: "bmk.wake" }).catch(() => {}); } catch { /* extension reload แล้ว */ } }, 15_000);
  // คำขอที่ flow-capture.js (MAIN world) ดักได้ → ส่งต่อ service worker → bridge
  window.addEventListener("message", (ev) => {
    if (ev.source !== window || !ev.data || ev.data.source !== "bmk-capture") return;
    try { chrome.runtime.sendMessage({ type: "bmk.capture", payload: { url: ev.data.url, status: ev.data.status, body: ev.data.body, page: location.href.slice(0, 200) } }).catch(() => {}); } catch { /* ignore */ }
  });
})();
