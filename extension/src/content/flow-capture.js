// BMKODE STORY — รันใน MAIN world ของ flow.google.com: ดักคำขอที่หน้า Flow ยิงไป aisandbox (video:/flowMedia:/batchexecute)
// แล้วส่งต่อให้ content script (flow-wake.js) → extension → bridge เก็บไว้ที่ data/flow-captures.json
// ใช้เพื่อดู "รูปแบบคำขอจริง" ของ Flow (เช่น model key / ฟิลด์ความยาวคลิป 4-6 วิ ของ Veo) — token/at ถูกลบออกก่อนส่ง
(() => {
  if (window.__BMK_CAPTURE) return;
  window.__BMK_CAPTURE = 1;
  // batchexecute: MZZa6b = R2V · eb1hJf = I2V (หน้า Flow รุ่น 2026-09-12 ใช้เส้นนี้แทน aisandbox-pa — ดู flow.js)
  const WATCH = /aisandbox-pa\.googleapis\.com\/v1\/(video:|projects\/[^/]+\/flowMedia:)|\/batchexecute\?[^ ]*rpcids=(fZytfe|Cs9hYc|MZZa6b|eb1hJf)/;
  const scrub = (s) => String(s || "")
    .replace(/"recaptchaToken":"[^"]+"/g, '"recaptchaToken":"…"')
    .replace(/"sessionId":"[^"]+"/g, '"sessionId":"…"')
    .replace(/(^|&)at=[^&]+/g, "$1at=…")
    .replace(/0cAFcWe[A-Za-z0-9_-]{40,}/g, "0cAFcWe…"); // reCAPTCHA token ใน f.req
  const post = (url, status, body) => {
    try { window.postMessage({ source: "bmk-capture", url: String(url).slice(0, 300), status, body: scrub(body).slice(0, 30000) }, "*"); } catch { /* ignore */ }
  };
  // ดักชื่อ action ที่หน้า Flow ใช้ตอนขอ reCAPTCHA token (เช่น IMAGE_GENERATION / VIDEO_GENERATION) — ถ้า Flow เปลี่ยนชื่อ action ของวิดีโอ token ของเราจะถูกปฏิเสธเป็น "evaluation failed"
  const hookRecaptcha = () => {
    try {
      const g = window.grecaptcha && window.grecaptcha.enterprise;
      if (!g || typeof g.execute !== "function" || g.__bmkHooked) return;
      const orig = g.execute;
      g.execute = function (key, opts) {
        try { post("grecaptcha.execute", 0, JSON.stringify({ key: String(key || "").slice(0, 60), action: opts && opts.action, page: location.pathname })); } catch { /* ignore */ }
        return orig.apply(this, arguments);
      };
      g.__bmkHooked = true;
    } catch { /* ignore */ }
  };
  hookRecaptcha();
  const hookTimer = setInterval(() => { hookRecaptcha(); if (window.grecaptcha && window.grecaptcha.enterprise && window.grecaptcha.enterprise.__bmkHooked) clearInterval(hookTimer); }, 1000);
  setTimeout(() => clearInterval(hookTimer), 120_000);
  const origFetch = window.fetch;
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
    const res = await origFetch.apply(this, arguments);
    try {
      if (method === "POST" && WATCH.test(url)) {
        let body = init && init.body;
        if (body && typeof body !== "string") { try { body = body instanceof URLSearchParams ? body.toString() : "[non-string body]"; } catch { body = "[non-string body]"; } }
        post(url, res.status, body);
      }
    } catch { /* ignore */ }
    return res;
  };
  const xOpen = XMLHttpRequest.prototype.open;
  const xSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) { this.__bmk = { m: String(m || "GET").toUpperCase(), u: String(u || "") }; return xOpen.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function (body) {
    try {
      const i = this.__bmk;
      if (i && i.m === "POST" && WATCH.test(i.u)) this.addEventListener("loadend", () => post(i.u, this.status, typeof body === "string" ? body : "[non-string body]"));
    } catch { /* ignore */ }
    return xSend.apply(this, arguments);
  };
})();
